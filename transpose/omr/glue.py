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
        bridge.tick(self.model)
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

_parse = H.parse_staffs
def parse_staffs(debug, multi, *a, **k):
    bridge.staffs(sum(len(m.staffs) for m in multi))
    return _parse(debug, multi, *a, **k)
H.parse_staffs = parse_staffs

# 오선을 찾을 때 그림을 몇 묶음으로 나눠 보는지 알려 진행률을 계산하게 한다
import homr.segmentation.inference_segnet as _seg
_inference = _seg.inference
def inference(image, *a, **k):
    try: # 진행률 계산이 잘못되어도 인식은 계속한다
        win = k['win_size']
        step = k['step_size'] if k['step_size'] > 0 else win // 2
        h, w = image.shape[:2]
        n = len(range(0, max(h, win), step)) * len(range(0, max(w, win), step))
        bridge.segs(-(-n // k['batch_size']))
    except Exception:
        pass
    return _inference(image, *a, **k)
_seg.inference = inference

def read(n):
    cfg = H.ProcessingConfig(False, False, False, False, -1, False, False, False, False)
    args = H.XmlGeneratorArguments(False, None, None)
    files, times = [], None
    for i in range(n):
        bridge.page(i)
        try:
            x = H.process_image(f'/w/p{i}.png', cfg, args, times)
        except H.NoStaffDetectedError:
            continue
        files.append(x)
        times = H.last_time_signatures(H.ET.parse(x).getroot())
    if not files:
        return ''
    notes = lambda r: sum(1 for _ in r.iter('pitch'))
    before = sum(notes(H.ET.parse(f).getroot()) for f in files)
    root = H.ET.parse(files[0]).getroot() if len(files) == 1 else H.process_concat(files)[0]
    # 쪽마다 파트 수가 다르면 합칠 때 음이 빠질 수 있어 개수를 견준다
    return json.dumps(dict(xml=H.ET.tostring(root, encoding='unicode'), lost=before - notes(root), skipped=n - len(files)))
