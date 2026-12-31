# homr(https://github.com/liebharc/homr, AGPL-3.0)를 고치지 않고 브라우저에서 부르기 위한 연결 코드
import json, sys, types, os
import numpy as np
from pyodide.ffi import to_js
import bridge

_free = []

def _call(**m):
    r = bridge.call(to_js(m, dict_converter=bridge.Obj.fromEntries)).to_py()
    n = int.from_bytes(bytes(r[:4]), 'little')
    head = json.loads(bytes(r[8:8 + n]))
    if isinstance(head, dict) and 'error' in head:
        raise RuntimeError(head['error'])
    return head, np.frombuffer(r, dtype=np.uint8)[8 + n:]

def _array(h, buf, p):
    t = np.dtype(h['type'])
    n = int(np.prod(h['dims'], dtype=np.int64)) * t.itemsize
    return np.frombuffer(buf[p:p + n].tobytes(), dtype=t).reshape(h['dims']).copy(), p + n

class OrtValue:
    def __init__(self, arr=None, id=0):
        self.arr, self.id = arr, id
    @staticmethod
    def ortvalue_from_numpy(a, device='cpu', device_id=0):
        return OrtValue(np.asarray(a))
    def numpy(self):
        if self.arr is None:
            h, b = _call(op='get', id=self.id)
            self.arr = _array(h[0], b, 0)[0]
        return self.arr
    def __del__(self):
        if self.id:
            _free.append(self.id)

class _Binding:
    def __init__(self):
        self.inp, self.out, self.res = {}, [], []
    def bind_cpu_input(self, name, a):
        self.inp[name] = OrtValue(np.asarray(a))
    def bind_ortvalue_input(self, name, v):
        self.inp[name] = v
    def bind_output(self, name, *a, **k):
        if name not in self.out:
            self.out.append(name)
    def get_outputs(self):
        return self.res

class InferenceSession:
    def __init__(self, path, *a, **k):
        self.model = os.path.basename(str(path))
        self.names = _call(op='load', model=self.model)[0]
    def get_providers(self):
        return ['CPUExecutionProvider']
    def io_binding(self):
        return _Binding()
    def _run(self, feeds, out):
        fs = []
        for n, v in feeds.items():
            if v.id:
                fs.append(dict(name=n, id=v.id))
            else:
                a = np.ascontiguousarray(v.arr)
                fs.append(dict(name=n, type=a.dtype.name, dims=list(v.arr.shape), data=a.reshape(-1).view(np.uint8) if a.size else np.zeros(0, np.uint8)))
        free = _free[:]
        head, buf = _call(op='run', model=self.model, feeds=fs, out=list(out or []), free=free)
        del _free[:len(free)]
        res, p = [], 0
        for h in head:
            if 'id' in h:
                res.append(OrtValue(id=h['id']))
            else:
                a, p = _array(h, buf, p)
                res.append(OrtValue(a))
        return res
    def run(self, out, feeds, *a):
        return [v.numpy() for v in self._run({k: OrtValue(np.asarray(v)) for k, v in feeds.items()}, out)]
    def run_with_iobinding(self, iobinding):
        iobinding.res = self._run(iobinding.inp, iobinding.out)

def _module(name, **k):
    m = types.ModuleType(name)
    m.__dict__.update(k)
    sys.modules[name] = m
    return m

_module('onnxruntime', InferenceSession=InferenceSession, OrtValue=OrtValue, preload_dlls=lambda *a, **k: None,
        get_available_providers=lambda: ['CPUExecutionProvider'], set_default_logger_severity=lambda n: None)
# 브라우저에서 쓰지 않는 부품은 빈 껍데기로 둔다 (제목 글자 읽기, PDF 열기, 내려받기)
_module('rapidocr', RapidOCR=object).__path__ = []
_module('rapidocr.utils').__path__ = []
_module('rapidocr.utils.output', RapidOCROutput=object)
_module('pypdfium2')
_module('requests')

import homr.main as H

# homr는 모델 파일이 디스크에 있는지 보고, 없으면 그 단계를 조용히 건너뛴다.
# 여기서는 모델이 다른 작업자(ort-worker.js)에 있으므로 빈 파일로 자리를 만들어 둔다.
from homr import number_recognition, staff_relations
for _p in (number_recognition.model_path, staff_relations.model_path, staff_relations.horizontal_model_path):
    os.makedirs(os.path.dirname(_p), exist_ok=True)
    open(_p, 'a').close()

# 오래 걸리는 두 계산(사진 조각 가려내기, 오선 한 줄 읽기)은 자바스크립트 쪽 여러 작업자가 나눠서 한다.
# homr는 그 자리에서 답을 기다리므로, 필요한 그림을 모은 뒤 멈추고(Need) 답을 받아 처음부터 다시 부른다.
# 앞에서 한 일은 쪽마다 적어 두어 두 번 하지 않는다.
import homr.segmentation.inference_segnet as _seg
import homr.staff_parsing as _sp
import homr.staff_parsing_tromr as _tr
from homr.transformer import decoder_inference as _dec
from homr.transformer.configs import Config
from homr.transformer.staff2score import _transform

class Need(Exception):
    pass

_conf = Config()
_inv = [{v: k for k, v in d.items()} for d in (_conf.rhythm_vocab, _conf.pitch_vocab, _conf.lift_vocab,
        _conf.articulation_vocab, _conf.slur_vocab, _conf.position_vocab)]
_page = None
_pages = []

class Page:
    def __init__(self, i):
        self.i, self.masks, self.detected, self.repaired = i, None, None, None
        self.prepared, self.images, self.answers, self.k, self.file = {}, [], None, 0, None

def inference(image_org, use_gpu_inference, batch_size, step_size, win_size):
    p = _page
    h, w = image_org.shape[:2]
    if step_size < 0:
        step_size = win_size // 2
    if p.masks is None:
        gray = image_org[np.newaxis]
        wins, keep = [], []
        for y0 in range(0, max(h, win_size), step_size):
            for x0 in range(0, max(w, win_size), step_size):
                a = _seg.extract_patch(gray, min(y0, h - win_size), min(x0, w - win_size), win_size)[0]
                keep.append(_ink(a))
                if keep[-1]:
                    wins.append(a)
        p.keep, p.win = keep, win_size
        p.windows = np.stack(wins) if wins else np.zeros((0, win_size, win_size), np.uint8)
        raise Need()
    blank, it = np.zeros((win_size, win_size), np.int64), iter(p.masks)
    data = [next(it).astype(np.int64) if k else blank for k in p.keep]
    m = _seg.merge_patches(data, (h, w), win_size, step_size)
    p.masks = p.windows = None
    pick = lambda n: (m == n).astype(np.uint8)
    return pick(4), pick(5), pick(1), pick(2), pick(3)

def _ink(a): # 종이 바탕보다 어두운 점이 거의 없는 조각은 볼 필요가 없다. 사진의 여백 얼룩은 10점 이하, 악보가 걸치면 40점 이상이었다
    return int((a < np.median(a) - 35).sum()) >= 25

_seg.inference = inference

# homr는 점마다 삼각형을 하나씩 대조해 준비 시간의 절반을 여기서 쓴다. 같은 식을 한꺼번에 계산해 첫 번째로 맞는 것을 고른다.
from homr.staff_dewarping import DelaunayTriangulation as _Del
def find_simplex(self, points):
    points = np.atleast_2d(points)
    out = np.full(len(points), -1, dtype=np.int32)
    if self.simplices is None or not len(self.simplices):
        return out
    if not hasattr(self, 'edges'):
        t = self.points[self.simplices]
        x0, y0, x1, y1, x2, y2 = (t[:, i, j] for i in range(3) for j in range(2))
        d = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        ok = np.abs(d) >= 1e-10
        self.edges = y1 - y2, x2 - x1, y2 - y0, x0 - x2, x2, y2, np.where(ok, d, 1), ok
    p, q, r, s, x2, y2, d, ok = self.edges
    for i, (x, y) in enumerate(points):
        u, v = x - x2, y - y2
        a, b = (p * u + q * v) / d, (r * u + s * v) / d
        hit = ok & (a >= -1e-10) & (b >= -1e-10) & (1 - a - b >= -1e-10)
        j = int(hit.argmax())
        if hit[j]:
            out[i] = j
    return out
_Del.find_simplex = find_simplex

_detect = H.detect_staffs_in_image
def detect(path, config):
    if _page.detected is None:
        _page.detected = _detect(path, config)
    return _page.detected
H.detect_staffs_in_image = detect

_repair = H.repair_systems
def repair(debug, staffs):
    if _page.repaired is None:
        _page.repaired = _repair(debug, staffs)
    return _page.repaired
H.repair_systems = repair

_prepare = _sp.prepare_staff_image
def prepare(debug, index, staff, image, regions):
    if index not in _page.prepared:
        _page.prepared[index] = _prepare(debug, index, staff, image, regions=regions)
    return _page.prepared[index]
_sp.prepare_staff_image = prepare

_one = _sp.parse_staff_image
def one(debug, index, staff, image, regions, config, *a, **k):
    if _page.answers is None:
        _page.images.append(_transform(image=prepare(debug, index, staff, image, regions)[0]))
        return []
    return _one(debug, index, staff, image, regions, config, *a, **k)
_sp.parse_staff_image = one

_parse = H.parse_staffs
def parse_staffs(*a, **k):
    r = _parse(*a, **k)
    if _page.answers is None:
        raise Need()
    return r
H.parse_staffs = parse_staffs

class Reader: # homr의 Staff2Score 자리. 작업자들이 읽어 둔 답을 차례로 내준다
    def predict(self, image):
        sym, att, dims = _page.answers[_page.k]
        _page.k += 1
        att = np.frombuffer(bytes(att), np.float32).reshape([len(sym), *dims]) if len(sym) else []
        word = lambda i, t: _dec.detokenize(np.array([[t]]), _inv[i])[0]
        return [_dec.EncodedSymbol(rhythm=word(0, r), pitch=word(1, p), lift=word(2, l), articulation=word(3, a),
                                   slur=word(4, s), position=word(5, q), coordinates=c)
                for (r, p, l, a, s, q), c in zip(sym, att)]
_tr.inference = Reader()

_cfg = H.ProcessingConfig(False, False, False, False, -1, False, False, False, False)
_args = H.XmlGeneratorArguments(False, None, None)

def _go(i, times=None):
    """끝까지 갔으면 True, 답이 더 필요하면 False, 악보가 없으면 None"""
    global _page
    _page = _pages[i]
    try:
        _page.file = H.process_image(f'/w/p{i}.png', _cfg, _args, times)
        return True
    except Need:
        return False
    except H.NoStaffDetectedError:
        return None

def begin(n):
    _pages[:] = [Page(i) for i in range(n)]

def windows(i): # 가려낼 사진 조각들
    _go(i)
    return _pages[i].windows.reshape(-1)

def staves(i, masks): # 조각의 답을 받아 오선을 찾고, 읽을 줄들을 돌려준다
    p = _pages[i]
    p.masks = np.frombuffer(bytes(masks), np.uint8).reshape(-1, p.win, p.win)
    if _go(i) is None:
        return np.zeros(0, np.float32)
    r = np.concatenate([x.reshape(-1) for x in p.images]) if p.images else np.zeros(0, np.float32)
    p.images = []
    return r

def finish(i, answers): # 줄마다 읽은 답을 받아 그 쪽의 악보를 만든다
    p = _pages[i]
    p.answers, p.k = [(a['sym'], a['r'], a['ad']) for a in answers], 0
    before = next((q.file for q in reversed(_pages[:i]) if q.file), None)
    _go(i, H.last_time_signatures(H.ET.parse(before).getroot()) if before else None)
    f, _pages[i] = p.file, Page(i)
    _pages[i].file = f

def read():
    files = [p.file for p in _pages if p.file]
    if not files:
        return ''
    notes = lambda r: sum(1 for _ in r.iter('pitch'))
    before = sum(notes(H.ET.parse(f).getroot()) for f in files)
    root = H.ET.parse(files[0]).getroot() if len(files) == 1 else H.process_concat(files)[0]
    # 쪽마다 파트 수가 다르면 합칠 때 음이 빠질 수 있어 개수를 견준다
    return json.dumps(dict(xml=H.ET.tostring(root, encoding='unicode'), lost=before - notes(root), skipped=len(_pages) - len(files)))
