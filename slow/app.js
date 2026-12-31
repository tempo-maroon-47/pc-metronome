{
const $ = id => document.getElementById(id), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), phone = matchMedia('(any-pointer:coarse)').matches && !matchMedia('(any-pointer:fine)').matches, still = matchMedia('(prefers-reduced-motion:reduce)');
const FRESH = { rate: 80, semi: 0, cent: 0, a: 0, b: 0, loop: true, gap: 0, ramp: false, every: 2, step: 5, top: 100, loops: [] };
let ac, node, gain, delay = 0, song = null, S = { ...FRESH }, pos = 0, at = 0, live = 80, on = false, rest = 0, count = 0, busy = 0;
const mem = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const mmss = (t, d) => { t = Math.max(0, t); const x = d ? Math.round(t * 10) / 10 : Math.floor(t); return Math.floor(x / 60) + ':' + (d ? (x % 60).toFixed(1).padStart(4, '0') : String(x % 60).padStart(2, '0')); };
let tt; const toast = (m, ms = 3500) => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, ms); };

/* ── 곡 보관함 (IndexedDB) ── */
let dbp; const db = () => dbp ||= new Promise((f, r) => { const q = indexedDB.open('slow', 1); q.onupgradeneeded = () => q.result.createObjectStore('songs', { keyPath: 'id' }); q.onsuccess = () => f(q.result); q.onerror = () => r(q.error); });
const tx = async (mode, fn) => { const d = await db(); return new Promise((f, r) => { const t = d.transaction('songs', mode), q = fn(t.objectStore('songs')); t.oncomplete = () => f(q.result); t.onerror = t.onabort = () => r(t.error); }); };
let st; const store = () => { clearTimeout(st); st = setTimeout(flush, 400); };
function flush() { clearTimeout(st); if (song) mem.set('slow.set.' + song.id, S); }

/* ── 소리 ── */
async function engine() {
  if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' }); if (navigator.audioSession) try { navigator.audioSession.type = 'playback'; } catch {} }
  if (node) return;
  if (!ac.audioWorklet) throw Error('old');
  await ac.audioWorklet.addModule('worklet.js?v=1');
  const n = new AudioWorkletNode(ac, 'player', { numberOfInputs: 0, outputChannelCount: [2] }); gain = ac.createGain(); n.connect(gain).connect(ac.destination); setVol();
  // 아이폰은 누르기 전까지 소리 장치가 잠들어 있으므로 준비를 기다리지 않는다. 보낸 것은 준비되면 차례로 처리된다
  n.port.onmessage = e => { if (e.data.ready) delay = e.data.delay; else heard(e.data); }; node = n;
}
const send = d => node && node.port.postMessage(d);
const ends = () => S.b > S.a ? { a: S.a, b: S.b } : { a: 0, b: song ? song.dur : 0 };
const tune = () => S.semi + S.cent / 100;
function sync(x) { send({ rate: S.rate / 100, semi: tune(), loop: S.loop, gap: S.gap, ramp: S.ramp ? { every: S.every, step: S.step / 100, top: Math.max(S.top, S.rate) / 100 } : null, ...ends(), ...x }); }
function heard(d) {
  pos = d.pos; at = d.at; rest = d.rest; count = d.count; if (on) live = Math.round(d.rate * 100);
  if (d.end) { face(false); pos = S.b > S.a && S.loop ? S.a : 0; send({ pos }); }
  if (d.turn || d.end) stat(); if (on && S.ramp && live !== +$('rate').value) showRate(live);
}
// 지금 귀에 들리는 자리
const where = () => { if (!on || rest > 0) return pos; const t = pos + (ac.currentTime - at - delay - (ac.outputLatency || 0)) * live / 100, e = ends(); return S.loop && count && t < e.a && pos >= e.a ? Math.max(e.a, t + (S.gap ? 0 : e.b - e.a)) : clamp(t, 0, song.dur); };
let lock; async function awake() { try { if (on && !lock && !document.hidden) { const l = await navigator.wakeLock.request('screen'); if (!on) return l.release(); lock = l; l.onrelease = () => { if (lock === l) lock = null; }; } } catch {} }
function face(v) { on = v; document.body.classList.toggle('on', v); $('play').setAttribute('aria-label', v ? '멈춤' : '듣기'); if (!v) { rest = 0; live = S.rate; if (lock) lock.release(); lock = null; showRate(); } else { count = 0; awake(); } stat(); go(); }
async function play() {
  if (busy || !song) return; if (on) return stop();
  try { ac.resume(); } catch {} // 누른 순간에 바로 깨워야 아이폰에서 소리가 난다
  const e = ends(); if (S.loop && S.b > S.a && (pos < e.a - 0.05 || pos >= e.b - 0.05) || pos >= song.dur - 0.05) pos = e.a;
  sync({ pos, on: true }); live = S.rate; at = ac.currentTime; face(true); others && others.postMessage(0);
  if (phone && !(history.state && history.state.on)) try { history.pushState({ on: 1 }, ''); } catch {}
}
function stop() { if (!on) return; const p = where(); send({ on: false }); pos = p; send({ pos: p }); face(false); }
function seek(t) { if (!song) return; pos = clamp(t, 0, song.dur); at = ac ? ac.currentTime : 0; rest = 0; send({ pos }); draw(); }

/* ── 화면을 떠나면 멈춘다 (휴대폰) ── */
let others; try { others = new BroadcastChannel('slow'); others.onmessage = stop; } catch {}
document.addEventListener('visibilitychange', () => { if (document.hidden) { flush(); if (phone) stop(); } else awake(); });
addEventListener('pagehide', () => { flush(); stop(); }); document.addEventListener('freeze', stop);
addEventListener('popstate', () => { if (phone && !(history.state && history.state.on)) { stop(); history.back(); } });
let drawn = performance.now(); setInterval(() => { if (phone && on && performance.now() - drawn > 1500) stop(); }, 500);

/* ── 곡 열기 ── */
async function open(blob, info, settings) {
  const my = ++busy; if (on) stop(); flush(); $('stat').textContent = '곡을 여는 중'; $('play').disabled = true;
  try {
    await engine(); if (my !== busy) return;
    const max = phone ? 20 : 60, len = await new Promise(f => { const a = new Audio(), u = URL.createObjectURL(blob), z = v => { URL.revokeObjectURL(u); f(v); }; a.preload = 'metadata'; a.onloadedmetadata = () => z(a.duration); a.onerror = () => z(0); setTimeout(() => z(0), 4000); a.src = u; });
    if (Number.isFinite(len) && len > max * 60) throw Error('long' + max);
    const raw = await blob.arrayBuffer(), buf = await new Promise((f, r) => { const p = ac.decodeAudioData(raw, f, r); if (p && p.catch) p.catch(r); }); if (my !== busy) return;
    const n = buf.length, step = Math.round(buf.sampleRate / 100), pk = new Uint8Array(Math.ceil(n / step)), pcm = [];
    let top = 0.05; for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) {
      const x = buf.getChannelData(c), y = new Int16Array(n);
      for (let i = 0; i < n; i += 480000) { for (let k = i, e = Math.min(n, i + 480000); k < e; k++) { const v = x[k]; y[k] = v > 1 ? 32767 : v < -1 ? -32768 : v * 32767; } await new Promise(f => setTimeout(f)); }
      for (let i = 0; i < pk.length; i++) { let m = 0; for (let k = i * step, e = Math.min(n, k + step); k < e; k += 3) { const v = y[k] < 0 ? -y[k] : y[k]; if (v > m) m = v; } m /= 32767; if (m > top) top = m; pk[i] = Math.max(pk[i], Math.min(255, m * 255)); }
      pcm.push(y);
    }
    if (my !== busy) return; for (let i = 0; i < pk.length; i++) pk[i] = Math.min(255, pk[i] / top);
    node.port.postMessage({ pcm }, pcm.map(y => y.buffer));
    song = { ...info, dur: buf.duration, pk }; S = { ...FRESH, ...settings }; S.loops = [...(S.loops || [])]; if (S.b > song.dur + 0.1) S.a = S.b = 0; pos = S.b > S.a ? S.a : 0;
    mem.set('slow.cur', song.id); sync({ pos }); ui(); return true;
  } catch (e) {
    console.error(e); const m = e && e.message || '';
    toast(m.startsWith('long') ? `이 기기에서는 ${m.slice(4)}분까지 열 수 있어요. 필요한 부분만 잘라서 올려 주세요` : m === 'old' ? '이 브라우저에서는 쓸 수 없어요. 크롬이나 사파리를 최신으로 바꿔 주세요' : '소리 파일을 열지 못했어요. MP3나 M4A 파일인지 확인해 주세요', 7000);
  } finally { if (my === busy) { busy = 0; $('play').disabled = !song; stat(); go(); } }
}
async function add(file) {
  if (!file) return; const id = 's' + Date.now().toString(36), name = file.name.replace(/\.[^.]+$/, '') || '이름 없는 곡';
  if (!await open(file, { id, name })) return;
  try { const all = await tx('readonly', s => s.getAll()), old = all.find(s => s.name === name && s.size === file.size);
    if (old) { song.id = old.id; S = { ...FRESH, loops: [], ...mem.get('slow.set.' + old.id, {}) }; if (S.b > S.a) pos = S.a; mem.set('slow.cur', old.id); sync({ pos }); ui(); return; }
    await tx('readwrite', s => s.put({ id, name, size: file.size, dur: song.dur, blob: file })); if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); store();
  } catch (e) { console.error(e); toast('지금은 들을 수 있지만, 이 곡을 보관하지는 못했어요. 다음에 다시 골라 주세요', 6000); }
}
async function demo() { try { const r = await fetch('demo.mp3'); if (!r.ok) throw 0; await open(await r.blob(), { id: 'demo', name: '아리랑 (예시)' }, mem.get('slow.set.demo', { a: 0.3, b: 8.13 })); } catch { toast('예시 곡을 불러오지 못했어요. 인터넷 연결을 확인해 주세요'); } }
$('file').onchange = e => { add(e.target.files[0]); e.target.value = ''; };
let dn = 0; addEventListener('dragenter', e => { e.preventDefault(); dn++; document.body.classList.add('over'); }); addEventListener('dragover', e => e.preventDefault()); addEventListener('dragleave', () => { if (--dn <= 0) { dn = 0; document.body.classList.remove('over'); } });
addEventListener('drop', e => { e.preventDefault(); dn = 0; document.body.classList.remove('over'); add(e.dataTransfer.files[0]); });
async function library() {
  let all = []; try { all = await tx('readonly', s => s.getAll()); } catch {}
  $('songs').replaceChildren(...all.reverse().map(s => { const li = document.createElement('li'), o = document.createElement('button'), x = document.createElement('button'), m = document.createElement('small'), set = mem.get('slow.set.' + s.id, FRESH); o.className = 'o'; o.textContent = s.name; m.textContent = `${mmss(s.dur)}, 속도 ${set.rate}%`; o.append(m);
    o.onclick = () => { $('lib').close(); open(s.blob, { id: s.id, name: s.name }, mem.get('slow.set.' + s.id, {})); }; x.textContent = '삭제';
    x.onclick = async () => { if (!x.dataset.y) { x.dataset.y = 1; x.textContent = '정말 삭제'; return; } await tx('readwrite', q => q.delete(s.id)); try { localStorage.removeItem('slow.set.' + s.id); } catch {} if (song && song.id === s.id) { clearTimeout(st); song = null; stop(); await demo(); } library(); }; li.append(o, x); return li; }));
  if (!all.length) { const li = document.createElement('li'); li.textContent = '아직 올린 곡이 없어요. 위의 곡 고르기를 눌러 보세요.'; li.style.padding = '12px 0'; $('songs').append(li); }
}
$('openLib').onclick = () => { flush(); library(); $('lib').showModal(); }; $('shut').onclick = () => $('lib').close(); $('demo').onclick = () => { $('lib').close(); demo(); };

/* ── 조작 ── */
const fillBar = e => e.style.setProperty('--p', (e.value - e.min) / (e.max - e.min) * 100 + '%');
function showRate(v = S.rate) { $('pct').innerHTML = ''; $('pct').append(v, Object.assign(document.createElement('small'), { textContent: '%' })); $('rate').value = v; fillBar($('rate')); document.querySelectorAll('#chips button').forEach(b => b.setAttribute('aria-pressed', +b.textContent === v)); }
function setRate(v) { S.rate = live = clamp(Math.round(v), 25, 150); const p = on ? where() : 0; if (on) { pos = p; at = ac.currentTime - delay; } send({ rate: S.rate / 100, ramp: S.ramp ? { every: S.every, step: S.step / 100, top: Math.max(S.top, S.rate) / 100 } : null }); showRate(); store(); }
function setSemi(v) { S.semi = clamp(v, -12, 12); send({ semi: tune() }); pitchUI(); store(); }
function pitchUI() { $('semiName').textContent = S.semi ? `반음 ${Math.abs(S.semi)}개 ${S.semi > 0 ? '올림' : '내림'}` : '원래대로'; $('inst').value = [...$('inst').options].some(o => o.value === String(S.semi)) ? S.semi : ''; $('cent').value = S.cent; fillBar($('cent')); $('centV').textContent = S.cent ? (S.cent > 0 ? '+' : '') + S.cent : ''; }
function setVol() { const v = mem.get('slow.vol', 100); $('vol').value = v; fillBar($('vol')); if (gain) gain.gain.setTargetAtTime(v / 100, ac.currentTime, 0.02); }
function setLoop(a, b) { S.a = clamp(+a.toFixed(2), 0, song.dur); S.b = clamp(+b.toFixed(2), 0, song.dur); sync(on ? { rate: live / 100 } : {}); loopUI(); fit(); store(); }
const has = () => S.b > S.a;
function loopUI() {
  $('loop').setAttribute('aria-pressed', S.loop); $('clear').disabled = !has() && mark == null; $('setA').setAttribute('aria-pressed', mark != null || has()); $('setB').setAttribute('aria-pressed', has()); $('tA').textContent = has() ? mmss(S.a, 1) : ''; $('tB').textContent = has() ? mmss(S.b, 1) : ''; document.querySelectorAll('[data-n]').forEach(b => b.disabled = !has()); $('keep').disabled = !has(); $('homeT').textContent = has() && S.loop ? '구간 처음' : '처음';
  $('loops').replaceChildren(...S.loops.map((l, i) => { const li = document.createElement('li'), o = document.createElement('button'), x = document.createElement('button'); o.className = 'o'; o.textContent = `${mmss(l[0], 1)}부터 ${mmss(l[1], 1)}까지`; o.onclick = () => { S.loop = true; mark = null; setLoop(l[0], l[1]); seek(l[0]); }; x.textContent = '삭제'; x.onclick = () => { S.loops.splice(i, 1); loopUI(); store(); }; li.append(o, x); return li; })); stat();
}
let mark = null; // '여기부터'만 누른 상태
$('setA').onclick = () => { if (!song) return; const t = where(); if (has() && t < S.b - 0.3 && t > S.a + 0.05) return setLoop(t, S.b); S.a = S.b = 0; mark = t; sync(on ? { rate: live / 100 } : {}); loopUI(); fit(); toast('끝낼 자리에서 여기까지를 누르세요'); store(); };
$('setB').onclick = () => { if (!song) return; const t = where(), a = mark ?? (has() ? S.a : 0); if (t - a < 0.3) return toast('여기부터보다 뒤에서 눌러 주세요'); mark = null; S.loop = true; setLoop(a, t); if (on) seek(a); };
$('clear').onclick = () => { mark = null; setLoop(0, 0); };
document.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { const d = b.dataset.n[1] === '+' ? 0.1 : -0.1; b.dataset.n[0] === 'a' ? setLoop(Math.min(S.a + d, S.b - 0.3), S.b) : setLoop(S.a, Math.max(S.b + d, S.a + 0.3)); });
$('keep').onclick = () => { if (!S.loops.some(l => l[0] === S.a && l[1] === S.b)) S.loops.push([S.a, S.b]); S.loops.sort((x, y) => x[0] - y[0]); loopUI(); store(); };
$('loop').onclick = () => { S.loop = !S.loop; sync(on ? { rate: live / 100 } : {}); loopUI(); store(); };
$('play').onclick = play; $('home').onclick = () => seek(has() && S.loop ? S.a : 0); $('back').onclick = () => seek(where() - 5); $('fwd').onclick = () => seek(where() + 5);
$('slower').onclick = () => setRate(Math.ceil(live / 5) * 5 - 5); $('faster').onclick = () => setRate(Math.floor(live / 5) * 5 + 5); $('rate').oninput = e => setRate(+e.target.value);
$('flat').onclick = () => setSemi(S.semi - 1); $('sharp').onclick = () => setSemi(S.semi + 1); $('inst').onchange = e => e.target.value !== '' && setSemi(+e.target.value);
$('cent').oninput = e => { S.cent = +e.target.value; send({ semi: tune() }); pitchUI(); store(); }; $('vol').oninput = e => { mem.set('slow.vol', +e.target.value); setVol(); };
for (const k of ['gap', 'every', 'step', 'top']) $(k).onchange = e => { S[k] = +e.target.value; sync(on ? { rate: live / 100 } : {}); stat(); store(); };
$('ramp').onchange = e => { S.ramp = e.target.checked; if (S.ramp && !S.loop) { S.loop = true; loopUI(); } $('rampF').hidden = !S.ramp; sync(); if (!S.ramp) { live = S.rate; showRate(); } stat(); store(); };
$('chips').append(...[50, 60, 70, 80, 90, 100].map(v => { const b = document.createElement('button'); b.textContent = v; b.onclick = () => setRate(v); return b; }));
const pane = id => ['pLoop', 'pHelp'].forEach(p => $(p).classList.toggle('show', p === id));
document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => pane(b.dataset.p)); document.querySelectorAll('[data-x]').forEach(b => b.onclick = () => pane());
document.addEventListener('pointerdown', e => { const o = document.querySelector('.pane.show'); if (o && !o.contains(e.target)) { e.preventDefault(); pane(); } });
addEventListener('keydown', e => {
  if (e.key === 'Escape') return pane(); if (e.ctrlKey || e.metaKey || e.altKey || $('lib').open || /^(SELECT|TEXTAREA)$/.test(e.target.tagName)) return; const r = e.target.type === 'range', k = e.code;
  const f = k === 'Space' ? play : k === 'KeyA' ? $('setA').onclick : k === 'KeyB' ? $('setB').onclick : k === 'KeyL' ? $('loop').onclick : r ? null : k === 'ArrowLeft' ? $('back').onclick : k === 'ArrowRight' ? $('fwd').onclick : k === 'ArrowUp' ? $('faster').onclick : k === 'ArrowDown' ? $('slower').onclick : null; if (f) { e.preventDefault(); if (!e.repeat || k.startsWith('Arrow')) f(); }
});
document.addEventListener('keyup', e => { if (e.code === 'Space' && e.target.tagName === 'BUTTON' && !$('lib').open) e.preventDefault(); }); // 스페이스는 언제나 듣기·멈춤
function stat() {
  if (busy) return; const a = [];
  if (!song) { $('stat').textContent = '곡을 골라 주세요'; return; }
  if (mark != null) a.push('구간 시작을 정했어요'); else if (S.loop) a.push(on && count ? `${count + 1}번째 듣는 중` : has() ? '금색 구간을 반복합니다' : '곡 전체를 반복합니다');
  if (S.ramp && S.loop) a.push(`${S.every}번마다 ${S.step}% 빠르게`); $('stat').textContent = a.join(', ');
}
function ui() { mark = null; $('name').textContent = song.name; showRate(); pitchUI(); for (const k of ['gap', 'every', 'step', 'top']) $(k).value = S[k]; $('ramp').checked = S.ramp; $('rampF').hidden = !S.ramp; loopUI(); fit(); draw(); }

/* ── 그림: 확대한 소리 모양, 곡 전체, 음반 ── */
$('rings').innerHTML = Array.from({ length: 15 }, (_, i) => `<circle cx="100" cy="100" r="${42 + i * 3.7}"/>`).join('');
let v0 = 0, vd = 10, drag = null, ang = 0, lastT = 0, shown = '';
function fit() { if (!song) return; if (has()) { const d = S.b - S.a; vd = Math.min(Math.max(3, d * 1.24), song.dur + 1); v0 = (S.a + S.b) / 2 - vd / 2; } else vd = Math.min(12, song.dur + 1); draw(); }
const pen = cv => { const d = Math.min(3, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight; if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); } const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); return [g, W, H]; };
function bars(g, W, H, t0, dur, now, bw) {
  const n = Math.floor(W / bw), pk = song.pk;
  for (let i = 0; i < n; i++) { const a = t0 + i * dur / n, b = a + dur / n; if (b < 0 || a > song.dur) continue; let m = 0; for (let k = Math.max(0, Math.floor(a * 100)), e = Math.min(pk.length, Math.max(k + 1, Math.ceil(b * 100))); k < e; k++) if (pk[k] > m) m = pk[k];
    const h = Math.max(2, m / 255 * (H - 4)), inn = !has() || a >= S.a - 0.005 && a < S.b; g.fillStyle = inn ? a < now ? '#fbe3b4' : '#c49a5d' : '#8a6150'; g.fillRect(i * bw, (H - h) / 2, Math.max(1, bw - 1.3), h); }
}
function draw() {
  const [g, W, H] = pen($('wave')), [o, w, h] = pen($('all')); if (!song) return; const t = where();
  if (!has() && !(drag && drag.k === 'scrub')) v0 = t - vd * 0.35; else if (has() && !S.loop && !drag && (t < v0 || t > v0 + vd)) v0 = t - vd * 0.35;
  const x = s => (s - v0) / vd * W, F = 13;
  if (has()) { g.fillStyle = '#d8b98122'; g.fillRect(x(S.a), 0, x(S.b) - x(S.a), H); }
  g.save(); g.translate(0, 0); bars(g, W, H - 18, v0, vd, t, 4); g.restore();
  const s = [0.5, 1, 2, 5, 10, 30].find(k => k / vd * W > 48) || 60; g.fillStyle = '#dccbb9'; g.font = `${F}px 'IBM Plex Sans KR',sans-serif`; g.textAlign = 'center';
  for (let k = Math.max(0, Math.ceil(v0 / s) * s); k <= Math.min(song.dur, v0 + vd); k += s) if (x(k) > 16 && x(k) < W - 16) g.fillText(mmss(k, s < 1), x(k), H - 3);
  const handle = (s, l) => { const X = x(s); g.fillStyle = '#edd3a2'; g.fillRect(X - 1, 0, 2, H - 18); g.beginPath(); g.arc(X, 12, 12, 0, 7); g.fill(); g.fillStyle = '#1d120c'; g.font = "600 13px 'IBM Plex Sans KR',sans-serif"; g.fillText(l, X, 16.5); };
  if (has()) { handle(S.a, 'A'); handle(S.b, 'B'); } else if (mark != null) handle(mark, 'A');
  g.fillStyle = '#fff'; g.fillRect(x(t) - 1, 0, 2, H - 18);
  if (has()) { o.fillStyle = '#d8b98133'; o.fillRect(S.a / song.dur * w, 0, Math.max(2, (S.b - S.a) / song.dur * w), h); }
  bars(o, w, h, 0, song.dur, t, 2.6); o.fillStyle = '#fff'; o.fillRect(clamp(t / song.dur * w - 1, 0, w - 2), 0, 2, h);
  const s2 = rest > 0 ? `${Math.ceil(rest)}초 쉬는 중` : `${mmss(t)} / ${mmss(song.dur)}`; if (s2 !== shown) { $('time').textContent = shown = s2; $('all').setAttribute('aria-valuenow', Math.round(t)); $('all').setAttribute('aria-valuemax', Math.round(song.dur)); $('all').setAttribute('aria-valuetext', s2); }
  $('arm').setAttribute('transform', `rotate(${-6 + 13 * t / song.dur} 186 18)`);
}
let raf = 0; function go() { cancelAnimationFrame(raf); lastT = 0; const f = n => { drawn = performance.now(); if (on && !rest && !still.matches) { ang = (ang + (lastT ? n - lastT : 0) * 0.2 * live / 100) % 360; $('spin').setAttribute('transform', `rotate(${ang.toFixed(1)} 100 100)`); } lastT = n; draw(); if (on) raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); }
const xt = (cv, e) => { const r = cv.getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
$('wave').onpointerdown = e => { if (!song) return; $('wave').setPointerCapture(e.pointerId); const W = $('wave').clientWidth, x = xt($('wave'), e) * W, X = s => (s - v0) / vd * W, da = Math.abs(x - X(S.a)), dbb = Math.abs(x - X(S.b)); drag = { k: has() && Math.min(da, dbb) < 20 ? da < dbb ? 'a' : 'b' : 'scrub', v0 }; if (drag.k === 'scrub') seek(v0 + x / W * vd); };
$('wave').onpointermove = e => { if (!drag) return; const t = clamp(v0 + xt($('wave'), e) * vd, 0, song.dur); if (drag.k === 'a') S.a = Math.min(t, S.b - 0.3); else if (drag.k === 'b') S.b = Math.max(t, S.a + 0.3); else return seek(t); $('tA').textContent = mmss(S.a, 1); $('tB').textContent = mmss(S.b, 1); draw(); };
$('wave').onpointerup = $('wave').onpointercancel = () => { if (!drag) return; const k = drag.k; drag = null; if (k !== 'scrub') setLoop(S.a, S.b); else draw(); };
let od = false; $('all').onpointerdown = e => { if (!song) return; od = true; $('all').setPointerCapture(e.pointerId); seek(xt($('all'), e) * song.dur); }; $('all').onpointermove = e => od && seek(xt($('all'), e) * song.dur); $('all').onpointerup = $('all').onpointercancel = () => od = false;
new ResizeObserver(() => draw()).observe($('wave')); document.fonts && document.fonts.ready.then(() => draw());

/* ── 시작: 지난번 곡, 없으면 예시 곡 ── */
showRate(); pitchUI(); loopUI();
(async () => { const id = mem.get('slow.cur', 'demo'); let s = null; if (id !== 'demo') try { s = await tx('readonly', q => q.get(id)); } catch {} if (!s || !await open(s.blob, { id: s.id, name: s.name }, mem.get('slow.set.' + id, {}))) await demo(); })();
}
