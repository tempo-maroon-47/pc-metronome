{
const $ = id => document.getElementById(id), E = window.Engine, S = window.Score, B = window.Band, M = E.METERS;
const mem = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const NAMES = ['도', '도♯', '레', '미♭', '미', '파', '파♯', '솔', '라♭', '라', '시♭', '시'];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ── 예시: 전래 민요 아리랑 ── */
const sample = () => {
  const n = 'D6아 E2리 D2랑 E2 G6아 A2리 G2랑 A2 B4아 A2라 B2 G2리 E2 D6요 E2 D4 G6아 A2리 G2랑 A2 B2고 A2개 G2로 E2 D2 E2 G6넘 A2어 G4간 G8다';
  const P = { D: 62, E: 64, G: 67, A: 69, B: 71 };
  return { id: 'sample', title: '아리랑 (예시)', bpm: 96, meter: '3/4', key: 1, grid: 2, notes: n.split(' ').map(t => { const [, p, d, l] = t.match(/(\w)(\d)(.*)/); return { m: P[p], d: +d, l, s: false }; }) };
};
const UA = navigator.userAgent, IOS = /iPhone|iPad|iPod/.test(UA) || /Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1;
const INAPP = !window.claude && (/; ?wv\)|NAVER\(|KAKAOTALK|DaumApps|Instagram|FBA[NV]|\bLine\//i.test(UA) || IOS && !/Safari\//.test(UA));
const phone = matchMedia('(any-pointer:coarse)').matches;
const ok = s => s && Array.isArray(s.notes) && M[s.meter] && s.bpm > 0;

let lib = (mem.get('hum.lib') || []).filter(ok), pref = Object.assign({ bpm: 90, meter: '4/4', lyr: true, click: false, band: true, vol: 100, src: '', out: '' }, mem.get('hum.pref'));
if (!M[pref.meter]) pref.meter = '4/4';
for (const k of ['src', 'out']) if (!S.INST[pref[k]]) pref[k] = '';
const pc = v => (v % 12 + 12) % 12, high = () => !!(S.INST[pref.src] || {}).high;
let song = lib.find(s => s.id === mem.get('hum.cur')) || lib[0] || sample();
let chEls = [], chAt = -1; // 악보 위 화음 글자와, 고치고 있는 화음의 위치
let sel = -1, undo = [], redo = [], pcm = null, boxes = [], els = new Map(), nowEl = -1;

/* ── 저장·되돌리기 ── */
const store = () => { if (song.id === 'sample' && !undo.length) return; if (song.id === 'sample') song.id = uid(); const i = lib.findIndex(s => s.id === song.id); song.at = Date.now(); if (i >= 0) lib[i] = song; else lib.unshift(song); lib = lib.slice(0, 60); mem.set('hum.lib', lib); mem.set('hum.cur', song.id); };
const snap = () => JSON.stringify(song);
function change(fn, group) {
  const before = snap(); fn(); if (snap() === before) return false;
  if (!group || change.last !== group) undo.push(before);
  change.last = group; if (undo.length > 100) undo.shift(); redo = []; stopPlay(); store(); draw(); return true;
}
function travel(from, to) { if (!from.length) return; const id = song.id; to.push(snap()); song = JSON.parse(from.pop()); song.id = id; change.last = null; sel = Math.min(sel, song.notes.length - 1); stopPlay(); store(); draw(); }
$('undo').onclick = () => travel(undo, redo); $('redo').onclick = () => travel(redo, undo);
function open(s, voice) { song = s; undo = []; redo = []; change.last = null; sel = -1; chAt = -1; pcm = voice || null; stopPlay(); draw(); }

let tt; function toast(t, ms = 3200) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, ms); }
const say = t => { $('say').textContent = t; if ($('stageBox').hidden) toast(t, 5000); };

/* ── 악보 그리기 ── */
function draw() {
  if (document.activeElement !== $('songTitle')) $('songTitle').value = song.title;
  const mt = M[song.meter], tot = song.notes.reduce((a, n) => a + n.d, 0);
  $('meta').textContent = `${song.meter}박자, ${Math.ceil(tot / mt.bar)}마디${S.lowVoice(song) ? ', 한 옥타브 올려 적음' : ''}`; const w = S.written(song); if (w.part) $('meta').textContent = `${w.part} 악보, ` + $('meta').textContent + (w.oct ? `, ${Math.abs(w.oct) / 12 > 1 ? '두' : '한'} 옥타브 ${w.oct > 0 ? '올려' : '내려'} 적음` : ''); $('inst').value = song.inst || '';
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; srcUI();
  $('sBpm').textContent = song.bpm; $('sMeter').value = song.meter; $('sKey').value = w.key; $('sGrid').value = song.grid || 2; $('remakeBox').hidden = !(song.raw && song.raw.length);
  if (document.activeElement !== $('lyr')) $('lyr').value = S.getLyrics(song.notes);
  count(); paint(); editor(); chordUI(); stageIdle();
}
function count() {
  const need = S.syllables($('lyr').value).flat().length, have = song.notes.filter(n => n.m != null).length, d = need - have;
  $('count').textContent = !need ? `음표 ${have}개` : d > 0 ? `글자가 ${d}개 남아요. 음표를 나누거나 글자를 줄여 주세요` : `글자 ${need}개, 음표 ${have}개`;
  $('fit').hidden = d <= 0;
}
function paint() {
  const box = $('paper');
  if (!window.ABCJS) { box.textContent = '악보 그리는 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.'; return; }
  const cs = getComputedStyle(box), w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), scale = w < 560 ? 0.98 : 1.2, sw = w / scale - 14;
  if (!song.notes.length) { box.innerHTML = '<p class="none">아직 음표가 없어요. 아래 마이크를 눌러 노래해 보세요</p>'; boxes = []; els.clear(); return; }
  const { abc, map, marks } = S.toABC(song, sw);
  const tune = ABCJS.renderAbc(box, abc, { staffwidth: sw * scale, scale, paddingleft: 6, paddingright: 6, paddingtop: 6, paddingbottom: 8, add_classes: true })[0];
  els = new Map();
  for (const ln of tune.lines) for (const st of ln.staff || []) for (const v of st.voices) for (const e of v) {
    if (e.el_type !== 'note' || !e.abselem) continue;
    const hit = map.find(([at]) => at >= e.startChar && at < e.endChar); if (!hit) continue;
    const a = els.get(hit[1]) || []; a.push(...(e.abselem.elemset || []).filter(Boolean)); els.set(hit[1], a);
  }
  const ct = [...box.querySelectorAll('.abcjs-chord')].filter(e => !e.querySelector('.abcjs-chord'));
  chEls = ct.map((e, i) => ({ e, at: marks[i] ? marks[i].at : -9 }));
  mark();
}
function measure() {
  boxes = []; const o = $('paper').getBoundingClientRect();
  els.forEach((a, i) => a.forEach(e => { const r = e.getBoundingClientRect(); if (r.width || r.height) boxes.push({ i, x: (r.left + r.right) / 2 - o.left, t: r.top - o.top, b: r.bottom - o.top }); }));
}
function mark() { els.forEach((a, i) => a.forEach(e => { e.classList.toggle('sel', i === sel); e.classList.toggle('now', i === nowEl && i !== sel); })); chEls.forEach(x => x.e.classList.toggle('on', chAt >= 0 && x.at === shown(chAt))); }
$('paper').onclick = ev => {
  measure(); const o = $('paper').getBoundingClientRect(), x = ev.clientX - o.left, y = ev.clientY - o.top;
  for (const c of chEls) { const r = c.e.getBoundingClientRect(); if (ev.clientX > r.left - 14 && ev.clientX < r.right + 14 && ev.clientY > r.top - 14 && ev.clientY < r.bottom + 7) return pickChord(c.at); }
  let best = [70, -1];
  for (const b of boxes) { const dy = y < b.t ? b.t - y : y > b.b ? y - b.b : 0, d = Math.abs(b.x - x) + dy * 0.8; if (d < best[0]) best = [d, b.i]; }
  pick(best[1]);
};
let pw = 0; const ro = new ResizeObserver(() => { const w = $('paper').clientWidth; if (Math.abs(w - pw) > 1) { pw = w; paint(); stageIdle(); } }); ro.observe($('paper'));

/* ── 음표 고치기 ── */
function pick(i, scroll) {
  sel = i; if (i >= 0) chAt = -1; mark(); editor(); chordUI();
  if (scroll && i >= 0 && els.get(i)) { const r = els.get(i)[0].getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight - 230) scrollBy({ top: r.top - innerHeight / 3, behavior: 'smooth' }); }
}
const LEN = { 1: '16분', 2: '8분', 3: '점8분', 4: '4분', 6: '점4분', 8: '2분', 12: '점2분', 16: '온' };
function editor() {
  const n = song.notes[sel], was = $('edit').hidden; $('edit').hidden = !n; $('dock').hidden = !!n || chAt >= 0; if (n) panel(null); document.body.classList.toggle('ed', !!n || chAt >= 0); $('hint').hidden = !!n; if (!n) return;
  const rest = n.m == null, len = LEN[n.d] ? LEN[n.d] + (rest ? '쉼표' : '음표') : `${+(n.d / 4).toFixed(2)}박${rest ? ' 쉼표' : ''}`;
  $('selName').textContent = rest ? len : `${NAMES[pc(n.m + S.upOf(song))]}, ${len}`;
  if (document.activeElement !== $('syl')) $('syl').value = n.l || ''; $('syl').disabled = rest; $('aRest').textContent = rest ? '음표로' : '쉼표로';
  document.querySelectorAll('[data-a=up],[data-a=down],[data-a^=l][data-a*=pu]').forEach(b => b.disabled = rest);
  if (was) requestAnimationFrame(() => { const e = els.get(sel); if (!e) return; const r = e[0].getBoundingClientRect(), top = $('edit').getBoundingClientRect().top; if (r.bottom > top - 40) scrollBy({ top: r.bottom - top + 90 }); });
}
const near = i => { for (let k = 1; k < 99; k++) for (const j of [i - k, i + k]) if (song.notes[j] && song.notes[j].m != null) return song.notes[j].m; return 67; };
function shiftLyrics(i, dir) {
  const ns = song.notes.slice(i).filter(n => n.m != null), v = ns.map(n => [n.l, n.s]);
  if (dir > 0) { if (v[v.length - 1][0]) toast('마지막 글자는 붙을 음표가 없어 빠졌어요'); v.unshift(['', false]); v.pop(); } else { v.shift(); v.push(['', false]); }
  ns.forEach((n, k) => { [n.l, n.s] = v[k]; });
}
const ACT = {
  up(n) { n.m = Math.min(96, n.m + 1); blip(n.m); }, down(n) { n.m = Math.max(33, n.m - 1); blip(n.m); },
  long(n, i, a) { const g = a[i + 1]; if (!g) { n.d++; if (n.d % 2) n.d++; return; } const k = n.d % 2 ? 1 : g.d > 2 || g.m == null && g.d === 2 ? 2 : 1; if (g.d - k < 1 && g.m != null) return toast('다음 음표가 더 짧아질 수 없어요. 합치기를 써 보세요'); n.d += k; g.d -= k; if (!g.d) a.splice(i + 1, 1); },
  short(n, i, a) { const k = n.d > 2 && n.d % 2 === 0 ? 2 : 1; if (n.d - k < 1) return toast('이보다 짧게는 안 돼요'); n.d -= k; const g = a[i + 1]; if (g) { if (g.m == null) g.d += k; else a.splice(i + 1, 0, { m: null, d: k, l: '' }); } },
  split(n, i, a) { if (n.d < 2) return toast('더 나눌 수 없는 길이예요'); const h = n.d > 2 ? Math.max(2, Math.ceil(n.d / 4) * 2) : 1; a.splice(i + 1, 0, { m: n.m, d: n.d - h, l: '' }); n.d = h; },
  join(n, i, a) { const g = a[i + 1]; if (!g) return toast('뒤에 음표가 없어요'); n.d += g.d; if (g.l && n.m != null) n.l = (n.l || '') + g.l; a.splice(i + 1, 1); },
  rest(n, i) { if (n.m == null) n.m = near(i); else { n.m = null; n.l = ''; } },
  add(n, i, a) { a.splice(i + 1, 0, { m: n.m ?? near(i), d: 4, l: '' }); sel = i + 1; },
  del(n, i, a) { a.splice(i, 1); sel = Math.min(i, a.length - 1); },
  lpush(n, i) { shiftLyrics(i, 1); }, lpull(n, i) { shiftLyrics(i, -1); }
};
document.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { const a = b.dataset.a; $('syl').blur(); if (!/^l(push|pull)$/.test(a) && useVoice && canVoice()) { useVoice = false; toast('고친 음이 들리도록 피아노 멜로디로 바꿨어요'); } change(() => { const n = song.notes[sel]; if (n) ACT[a](n, sel, song.notes); }); });
$('syl').oninput = e => { if (!e.isComposing) putSyl(); }; $('syl').addEventListener('compositionend', putSyl);
$('syl').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { putSyl(); let j = sel + 1; while (song.notes[j] && song.notes[j].m == null) j++; if (song.notes[j]) { pick(j, true); $('syl').value = song.notes[j].l || ''; $('syl').select(); } } };
function putSyl() { const v = $('syl').value.replace(/\s/g, ''); change(() => { if (song.notes[sel] && song.notes[sel].m != null) song.notes[sel].l = v; }, 'syl' + sel); }
const go = d => { const j = clamp(sel + d, 0, song.notes.length - 1); $('syl').blur(); pick(j, true); if (song.notes[j] && song.notes[j].m != null) blip(song.notes[j].m); };
$('prev').onclick = () => go(-1); $('next').onclick = () => go(1); $('done').onclick = () => pick(-1);
document.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? $('redo') : $('undo')).click(); return; }
  if (chAt >= 0) { if (e.key === 'ArrowLeft') goCh(-1); else if (e.key === 'ArrowRight') goCh(1); else if (e.key === 'Escape') pickChord(-1); return; }
  if (sel < 0) return; const k = { ArrowUp: 'up', ArrowDown: 'down', Delete: 'del', Backspace: 'del' }[e.key];
  if (k) { e.preventDefault(); const b = document.querySelector(`[data-a=${k}]`); if (!b.disabled) b.click(); } else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'Escape') pick(-1);
});

/* ── 반주 화음 고치기 ── */
const shown = at => { let r = -1; for (const x of chEls) if (x.at <= at) r = x.at; return r; };
const pretty = n => n.replace(/^([A-G])#/, '$1♯').replace(/^([A-G])b/, '$1♭');
function pickChord(at, scroll) {
  sel = -1; chAt = at; panel(null); mark(); editor(); chordUI();
  const x = chEls.find(c => c.at === shown(at)); if (!x || at < 0) return; const r = x.e.getBoundingClientRect(), top = $('chordEd').getBoundingClientRect().top;
  if (r.bottom > top - 110 || r.top < 70) scrollBy({ top: r.top - Math.max(90, top - 230), behavior: scroll ? 'smooth' : 'auto' });
}
function chordUI() {
  const w = S.written(song), up = S.upOf(song), cs = chAt >= 0 ? B.chords(w) : [], c = cs.find(k => k.at === chAt); if (!c) chAt = -1;
  $('chordEd').hidden = !c; if (!c) { if (!song.notes[sel]) { $('dock').hidden = false; document.body.classList.remove('ed'); $('hint').hidden = false; } return; }
  const bar = M[song.meter].bar, b0 = Math.floor(c.at / bar) * bar, back = cs.find(k => k.at === b0 + 8);
  $('hint').hidden = true; $('chName').textContent = `${b0 / bar + 1}마디 ${c.kind === 'x' ? '반주 쉼' : pretty(c.name)}${c.auto ? ' (자동)' : ''}`;
  $('chHalf').hidden = song.meter !== '4/4' || !back || !back.free || back.end && !back.last;
  $('chHalf').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b0 + +b.dataset.h === c.at));
  $('chSet').replaceChildren(...B.common(w).map(([r, k]) => { const b = document.createElement('button'); b.textContent = pretty(B.nameOf(r, k, w.key)); b.setAttribute('aria-pressed', r === c.root && k === c.kind); b.onclick = () => setChord(pc(r - up), k); return b; }));
  $('chRoot').replaceChildren(...Array.from({ length: 12 }, (_, r) => new Option(pretty(B.nameOf(r, '', w.key)), r))); $('chRoot').value = c.root; $('chKind').value = c.kind; $('chRoot').disabled = c.kind === 'x'; $('chAuto').disabled = !Object.keys(song.ch || {}).some(a => +a === c.at);
}
function setChord(root, kind) {
  const at = chAt, cs = B.chords(song), i = cs.findIndex(k => k.at === at), nx = cs[i + 1], bar = M[song.meter].bar;
  change(() => { song.ch = { ...song.ch, [at]: [root, kind] }; if (nx && at % bar === 0 && nx.at % bar && nx.name === cs[i].name) song.ch[nx.at] = [root, kind]; }); // 한 마디 내내 같은 화음이면 함께 바꾼다
  if (kind === 'x') return; session('playback'); const c = audio(), t = c.currentTime + 0.03; loadPiano(c); key(c, 36 + root + (root < 4 ? 12 : 0), t, 1.1, null, 0.8); B.voicing(B.KIND[kind].map(k => (root + k) % 12), null).forEach(m => key(c, m, t, 1.1, null, 0.5));
}
$('chRoot').onchange = $('chKind').onchange = () => setChord(pc(+$('chRoot').value - S.upOf(song)), $('chKind').value);
$('chAuto').onclick = () => { const at = chAt; change(() => { const c = { ...song.ch }; delete c[at]; if (song.meter === '4/4' && at % 16 === 0) delete c[at + 8]; song.ch = c; }); };
$('chHalf').onclick = e => { const h = e.target.dataset.h; if (h != null) { const bar = M[song.meter].bar; pickChord(Math.floor(chAt / bar) * bar + +h); } };
const goCh = d => { const l = chEls.map(x => x.at), i = l.indexOf(shown(chAt)); pickChord(l[clamp(i + d, 0, l.length - 1)], true); };
$('chPrev').onclick = () => goCh(-1); $('chNext').onclick = () => goCh(1); $('chDone').onclick = () => pickChord(-1);
$('style').onchange = e => change(() => { song.style = e.target.value; });
$('vol').oninput = e => { pref.vol = +e.target.value; mem.set('hum.pref', pref); setBand(); };

/* ── 가사와 설정 ── */
const applyLyr = () => { change(() => S.setLyrics(song.notes, $('lyr').value), 'lyr'); count(); };
$('lyr').oninput = e => { if (!e.isComposing) applyLyr(); else count(); }; $('lyr').addEventListener('compositionend', applyLyr);
$('fit').onclick = () => { const text = $('lyr').value; change(() => {
  let need = S.syllables(text).flat().length - song.notes.filter(n => n.m != null).length;
  while (need-- > 0) { let b = -1; song.notes.forEach((n, i) => { if (n.m != null && n.d >= 2 && (b < 0 || n.d > song.notes[b].d)) b = i; }); if (b < 0) { toast('더 나눌 음표가 없어요'); break; } ACT.split(song.notes[b], b, song.notes); }
  S.setLyrics(song.notes, text); }); };
$('songTitle').oninput = () => { change(() => { song.title = $('songTitle').value; }, 'title'); };
$('songTitle').onblur = () => { if (!song.title.trim()) change(() => { song.title = '제목 없는 노래'; }); };
const KN = { '-6': '내림표 6개 (G♭)', '-5': '내림표 5개 (D♭)', '-4': '내림표 4개 (A♭)', '-3': '내림표 3개 (E♭)', '-2': '내림표 2개 (B♭)', '-1': '내림표 1개 (F)', 0: '없음 (C)', 1: '올림표 1개 (G)', 2: '올림표 2개 (D)', 3: '올림표 3개 (A)', 4: '올림표 4개 (E)', 5: '올림표 5개 (B)', 6: '올림표 6개 (F♯)' };
for (let k = -6; k <= 6; k++) $('sKey').add(new Option(KN[k], k));
$('sKey').onchange = e => change(() => { song.key = S.keyBy(+e.target.value, -S.upOf(song)); }); $('sMeter').onchange = e => change(() => { song.meter = e.target.value; }); $('sGrid').onchange = e => change(() => { song.grid = +e.target.value; });
$('sSlow').onclick = () => change(() => { song.bpm = clamp(song.bpm - 2, 40, 200); }, 'bpm'); $('sFast').onclick = () => change(() => { song.bpm = clamp(song.bpm + 2, 40, 200); }, 'bpm');
const transpose = d => change(() => { song.notes.forEach(n => { if (n.m != null) n.m = clamp(n.m + d, 28, 100); }); for (const a in song.ch || {}) song.ch[a][0] = (song.ch[a][0] + d + 12) % 12; let k = song.key + 7 * d; while (k > 6) k -= 12; while (k < -5) k += 12; song.key = k; }, 'tr');
$('tUp').onclick = () => transpose(1); $('tDown').onclick = () => transpose(-1);
$('bFwd').onclick = () => change(() => { const a = song.notes; if (a[0] && a[0].m == null) a[0].d += 2; else a.unshift({ m: null, d: 2, l: '' }); if (a[0].d >= M[song.meter].bar) { a[0].d -= M[song.meter].bar; if (!a[0].d) a.shift(); } }, 'bar');
$('bBack').onclick = () => change(() => { const a = song.notes, B = M[song.meter].bar; if (a[0] && a[0].m == null) { a[0].d -= 2; if (a[0].d <= 0) a.shift(); } else a.unshift({ m: null, d: B - 2, l: '' }); }, 'bar');
$('remake').onclick = () => { const t = $('lyr').value; if (change(() => { song.ch = {}; requant(song); song.key = E.keyOf(song.notes); S.setLyrics(song.notes, t); })) toast('녹음에서 다시 만들었어요'); };

/* ── 소리 ── */
let ac = null;
const audio = () => { const C = window.AudioContext || window.webkitAudioContext; if (!ac || ac.state === 'closed') ac = new C(); if (ac.state !== 'running') ac.resume().catch(() => {}); return ac; };
const session = t => { try { navigator.audioSession.type = t; } catch {} };
function tone(c, m, at, len, out) {
  const f = 440 * 2 ** ((m - 69) / 12), g = c.createGain(); g.connect(out || c.destination);
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.32, at + 0.006); g.gain.exponentialRampToValueAtTime(0.10, at + Math.max(0.05, Math.min(len, 0.9))); g.gain.setValueAtTime(0.0001 + 0.32 * (0.3125 ** (Math.min(len, 0.9) / Math.max(0.05, Math.min(len, 0.9)))), at + len); g.gain.exponentialRampToValueAtTime(0.0008, at + len + 0.12);
  [[1, 1], [2, 0.42], [3, 0.16], [4, 0.09]].forEach(([h, v]) => { const o = c.createOscillator(), k = c.createGain(); o.frequency.value = f * h * (1 + 0.0004 * h * h); k.gain.setValueAtTime(v, at); k.gain.exponentialRampToValueAtTime(v * (h > 1 ? 0.1 : 0.8), at + len + 0.1); o.connect(k).connect(g); o.start(at); o.stop(at + len + 0.15); });
}
const blip = m => { if (rec) return; session('playback'); const c = audio(); loadPiano(c); key(c, m, c.currentTime + 0.02, 0.35); };
function tick(c, at, strong) { const o = c.createOscillator(), g = c.createGain(); o.type = 'square'; o.frequency.value = strong ? 2600 : 2000; g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(strong ? 0.35 : 0.22, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.035); o.connect(g).connect(c.destination); o.start(at); o.stop(at + 0.05); return o; }

/* 진짜 피아노 소리. 못 불러오면 위의 전자음으로 대신한다 */
const keys = new Map(); let pianoP = null;
function loadPiano(c) {
  return pianoP = pianoP || Promise.all(Array.from({ length: 17 }, (_, i) => 36 + i * 3).map(async m => {
    const r = await fetch(`piano/${m}.mp3`); if (!r.ok) throw new Error('piano ' + r.status); const a = await r.arrayBuffer();
    keys.set(m, await new Promise((f, j) => { const p = c.decodeAudioData(a, f, j); p && p.catch && p.catch(j); }));
  })).catch(e => { console.warn(e); pianoP = null; });
}
function key(c, m, at, len, out, vol = 1, tune = 0) {
  let b = null, k = 0; for (const [q, v] of keys) if (!b || Math.abs(q - m) < Math.abs(k - m)) { b = v; k = q; }
  if (!b) { const g = c.createGain(); g.gain.value = vol; g.connect(out || c.destination); return tone(c, m + tune, at, len, g); }
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = 2 ** ((m + tune - k) / 12);
  g.gain.setValueAtTime(vol, at); g.gain.setValueAtTime(vol, at + len); g.gain.exponentialRampToValueAtTime(0.001, at + len + 0.25); s.connect(g).connect(out || c.destination); s.start(at); s.stop(at + len + 0.3);
}

let pl = null, busy = false;
const face = on => { $('play').classList.toggle('act', on); $('play').querySelector('span').textContent = on ? '멈춤' : '듣기'; document.querySelectorAll('.hearHere').forEach(b => { b.classList.toggle('act', on); b.querySelector('span').textContent = on ? '멈추기' : '여기부터 듣기'; }); };
const lead = () => { let t = 0; for (const n of song.notes) { if (n.m != null) break; t += n.d; } return t; };
const canVoice = () => !!(pcm && song.sync);
let useVoice = true, solo = false; // solo: 반주만
function srcUI() { const now = solo ? 'b' : canVoice() && useVoice ? '1' : '0'; [...$('src').children].forEach(b => { b.hidden = b.dataset.v === '1' && !canVoice(); b.setAttribute('aria-pressed', b.dataset.v === now); }); $('band').checked = pref.band; $('style').value = song.style || 'calm'; $('vol').value = pref.vol; }
const bandGain = () => pref.band ? pref.vol / 100 : 0;
function setBand() { if (pl) pl.band.gain.setTargetAtTime(bandGain(), ac.currentTime, 0.03); }
function stopPlay() { if (!pl) return; clearInterval(pl.t); cancelAnimationFrame(pl.raf); try { pl.master.disconnect(); } catch {} pl.ticks.forEach(o => { try { o.stop(); } catch {} }); try { pl.src && pl.src.stop(); } catch {} pl = null; nowEl = -1; mark(); face(false); stageIdle(); }
async function play(from) {
  if (rec || busy) return; stopPlay();
  if (!song.notes.some(n => n.m != null)) return toast('아직 음표가 없어요');
  session('playback'); const c = audio();
  if (!keys.size) { busy = true; face(true); await Promise.race([loadPiano(c), new Promise(f => setTimeout(f, 6000))]); busy = false; if (rec || phone && document.hidden || !$('stageBox').hidden) return face(false); }
  // 내 목소리로 들을 때는 녹음할 때의 빠르기와 기준음에 피아노를 맞춘다
  const voice = canVoice() && useVoice && !solo, u = voice ? song.sync.u : 60 / song.bpm / M[song.meter].beat, tune = voice ? song.sync.tune : 0;
  const master = c.createDynamicsCompressor(), mel = c.createGain(), band = c.createGain(); master.threshold.value = -10; master.ratio.value = 6; master.connect(c.destination); mel.gain.value = 1.5; band.gain.value = bandGain(); mel.connect(master); band.connect(master);
  let t = 0; const ev = song.notes.map((n, i) => { const e = { i, t, d: n.d * u, m: n.m }; t += e.d; return e; });
  let total = t; if (from == null) from = sel > 0 ? ev[sel].t : chAt > 0 ? chAt * u : 0;
  const all = B.accompany(song).map(e => ({ t: e.t * u, d: e.d * u, m: e.m, v: e.v * (voice ? 1.05 : 0.8), out: band, tune }));
  all.forEach(e => { total = Math.max(total, e.t + e.d); });
  if (!voice && !solo) ev.forEach(e => { if (e.m != null) all.push({ t: e.t, d: e.d * 0.96, m: e.m, v: 1, out: mel, tune: 0 }); });
  all.sort((a, b) => a.t - b.t); const pre = solo ? M[song.meter].n : 0, bt = 60 / song.bpm, t0 = c.currentTime + 0.15 - from + pre * bt, ticks = Array.from({ length: pre }, (_, i) => tick(c, t0 + from - (pre - i) * bt, !i)); // 반주만 들을 때는 한 마디 세고 시작한다
  let k = all.findIndex(e => e.t >= from - 1e-6); if (k < 0) k = all.length;
  const feed = () => { while (k < all.length && t0 + all[k].t < c.currentTime + 0.7) { const e = all[k++]; key(c, e.m, Math.max(c.currentTime, t0 + e.t), e.d, e.out, e.v, e.tune); } };
  let src = null;
  if (voice) {
    if (!pcm.buf) { pcm.buf = c.createBuffer(1, pcm.x.length, pcm.rate); pcm.buf.getChannelData(0).set(pcm.x); const a = pcm.x.filter((_, i) => i % 37 === 0).map(Math.abs).sort(); pcm.gain = Math.min(14, 0.5 / Math.max(0.01, a[Math.floor(a.length * 0.985)] || 0)); }
    const g = c.createGain(); g.gain.value = pcm.gain; g.connect(master); src = c.createBufferSource(); src.buffer = pcm.buf; src.connect(g);
    const zero = song.sync.at + (song.sync.lead - lead()) * u + (pcm.from || 0), at = zero + from; // 악보의 이 자리가 녹음의 몇 초인지
    if (at < pcm.buf.duration) src.start(t0 + from + Math.max(0, -at), Math.max(0, at)); else src = null;
  }
  feed(); const me = pl = { ticks, master, band, src, from: () => c.currentTime - t0, t: setInterval(feed, 150) }; face(true);
  let sy = -1;
  const loop = () => { if (pl !== me) return; const p = c.currentTime - t0; if (p > total + 0.6) return stopPlay(); const i = ev.findIndex(e => p >= e.t && p < e.t + e.d);
    if (i !== nowEl) { nowEl = i; mark(); const e = els.get(i); if (e) { const r = e[0].getBoundingClientRect(), y = Math.round((r.top + scrollY) / 90); if (y !== sy) { sy = y; const inView = $('paper').getBoundingClientRect(); if ((r.bottom > innerHeight - 110 || r.top < 50) && inView.top < innerHeight) scrollBy({ top: r.top - innerHeight / 3, behavior: 'smooth' }); } } }
    me.raf = requestAnimationFrame(loop); };
  loop();
}
$('play').onclick = () => pl ? stopPlay() : play();
$('src').onclick = e => { const v = e.target.dataset.v; if (v == null) return; const p = pl && Math.max(0, pl.from()); solo = v === 'b'; if (!solo) useVoice = v === '1'; if (solo && !pref.band) { pref.band = true; mem.set('hum.pref', pref); } srcUI(); if (p != null) play(p); };
$('band').onchange = e => { pref.band = e.target.checked; mem.set('hum.pref', pref); setBand(); };
document.querySelectorAll('.hearHere').forEach(b => b.onclick = () => pl ? stopPlay() : play());

/* ── 파란 녹음 화면: 준비할 때는 메트로놈, 부를 때는 음높이 선 ── */
const cv = $('stage'), g2 = cv.getContext('2d'); let W = 0, H = 0, idle = 0;
const F = 'px "IBM Plex Sans KR","Apple SD Gothic Neo",sans-serif', still = matchMedia('(prefers-reduced-motion:reduce)');
function wipe() {
  const d = Math.min(3, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight;
  if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); }
  g2.setTransform(d, 0, 0, d, 0, 0); g2.clearRect(0, 0, W, H); g2.lineCap = g2.lineJoin = 'round'; g2.globalAlpha = 1;
}
const seg = (x1, y1, x2, y2, w, a) => { g2.globalAlpha = a; g2.lineWidth = w; g2.strokeStyle = '#edd3a2'; g2.beginPath(); g2.moveTo(x1, y1); g2.lineTo(x2, y2); g2.stroke(); g2.globalAlpha = 1; };
const metal = (x1, y1, x2, y2) => { const g = g2.createLinearGradient(x1, y1, x2, y2); g.addColorStop(0, '#8d6a3a'); g.addColorStop(0.35, '#fbe9c4'); g.addColorStop(0.6, '#d8b981'); g.addColorStop(1, '#7d5a2e'); return g; };
const shape = (fill, ...p) => { g2.fillStyle = fill; g2.beginPath(); p.forEach(([x, y], i) => i ? g2.lineTo(x, y) : g2.moveTo(x, y)); g2.closePath(); g2.fill(); };
// 마호가니 메트로놈. 추가 위로 갈수록 느려지는 진짜 메트로놈처럼 그린다
function metronome(ph) {
  wipe(); const h = H - 20, cx = W / 2, by = H - 8, X = (k, s) => cx + s * h * (0.36 - 0.24 * k), Y = k => by - h * k;
  const wood = g2.createLinearGradient(X(0, -1), 0, X(0, 1), 0); [['#4a1c14', 0], ['#a5513a', 0.22], ['#7c3423', 0.55], ['#43170f', 1]].forEach(([c, k]) => wood.addColorStop(k, c));
  shape('#0006', [X(0, -1) - h * 0.1, by + 6], [X(0, 1) + h * 0.1, by + 6], [X(0, 1) + h * 0.04, by - 4], [X(0, -1) - h * 0.04, by - 4]);
  shape(wood, [X(0, -1), by], [X(0.86, -1), Y(0.86)], [cx - h * 0.09, Y(0.9)], [cx + h * 0.09, Y(0.9)], [X(0.86, 1), Y(0.86)], [X(0, 1), by]);
  const I = (k, s, d) => [cx + s * (h * (0.36 - 0.24 * k) - h * d), Y(k)];
  shape('#d8b981', I(0.24, -1, 0.055), I(0.82, -1, 0.05), I(0.82, 1, 0.05), I(0.24, 1, 0.055)); shape('#1a0f0c', I(0.245, -1, 0.066), I(0.812, -1, 0.06), I(0.812, 1, 0.06), I(0.245, 1, 0.066));
  for (let i = 0; i < 12; i++) { const y = Y(0.33 + i * 0.041), s = i % 2 ? 1 : -1; g2.strokeStyle = '#d8b981'; g2.lineWidth = 1.2; g2.globalAlpha = 0.75; g2.beginPath(); g2.moveTo(cx + s * h * 0.018, y); g2.lineTo(cx + s * h * 0.05, y); g2.stroke(); g2.globalAlpha = 1; }
  const L = h * 0.8, w = Math.max(2.5, h * 0.014), y = -L * (0.88 - 0.5 * (pref.bpm - 40) / 140), a = h * 0.062, b = h * 0.043, c = h * 0.05;
  g2.save(); g2.translate(cx, Y(0.2)); g2.rotate(Math.sin(ph) * 0.36); g2.fillStyle = metal(-w, 0, w, 0); g2.fillRect(-w / 2, -L, w, L);
  shape(metal(-a, 0, a, 0), [-a, y - c], [a, y - c], [b, y + c], [-b, y + c]); g2.restore();
  shape(wood, [X(0, -1), by], [X(0.235, -1), Y(0.235)], [X(0.235, 1), Y(0.235)], [X(0, 1), by]);
  g2.fillStyle = '#c98063'; g2.fillRect(X(0.235, -1), Y(0.235), X(0.235, 1) - X(0.235, -1), 1.5);
  g2.fillStyle = metal(cx - h * 0.11, 0, cx + h * 0.11, h * 0.03); g2.fillRect(cx - h * 0.11, Y(0.145), h * 0.22, h * 0.055);
  g2.fillStyle = wood; g2.fillRect(X(0, -1) - h * 0.04, by - h * 0.03, h * 0.8, h * 0.035);
}
let phase = 0, lastT = 0;
function stageIdle() {
  cancelAnimationFrame(idle); if ($('stageBox').hidden || rec) return;
  const loop = t => { if ($('stageBox').hidden || rec) return; const dt = Math.min(0.1, (t - lastT) / 1000 || 0); lastT = t;
    if (ht && ht.c) phase = Math.PI * (ht.c.currentTime - ht.t0) * pref.bpm / 60; else phase += Math.PI * dt * pref.bpm / 60;
    metronome(still.matches ? 0.9 : phase); if (!still.matches) idle = requestAnimationFrame(loop); };
  idle = requestAnimationFrame(loop);
}
function stageLive() {
  const r = rec, vs = r.live.filter(p => p.m).map(p => p.m).slice(-60).sort((a, b) => a - b), want = vs.length ? vs[vs.length >> 1] : 60; r.mid = r.mid == null || vs.length < 4 ? want : r.mid + (want - r.mid) * 0.05;
  wipe(); const Y = m => clamp(H / 2 - (m - r.mid) * H / 22, 16, H - 16), now = r.ctx.currentTime, X = W * 0.74, sx = t => X - (now - t) * W / 5.5, b = r.beat, gap = Math.min(34, H / 7);
  for (let i = -2; i <= 2; i++) seg(0, H / 2 + i * gap, W, H / 2 + i * gap, 1.5, 0.32);
  for (let k = Math.max(-r.count, Math.floor((now - 5 - r.t0) / b)); k * b + r.t0 < now + 1.6; k++) if (k % r.n === 0) { const x = sx(r.t0 + k * b); seg(x, H / 2 - 2 * gap, x, H / 2 + 2 * gap, 2, 0.6); }
  if (now < r.t0) { const k = Math.min(r.count, Math.ceil((r.t0 - now) / b)); g2.fillStyle = '#edd3a2'; g2.font = `400 ${Math.min(H * 0.9, 240)}px "Cormorant Garamond","Times New Roman",serif`; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText(k, W / 2, H / 2); return; }
  g2.strokeStyle = '#f6e3bd'; g2.lineWidth = 7; g2.beginPath(); let pv = null;
  // 앞뒤 몇 점을 평균 내 떨림을 부드럽게 보여 준다 (악보 계산에는 원래 값을 쓴다)
  const soft = i => { let a = 0, n = 0; for (let k = -4; k <= 4; k++) { const q = r.live[i + k]; if (q && q.m && Math.abs(q.m - r.live[i].m) < 1.2 && Math.abs(q.t - r.live[i].t) < 0.14) { a += q.m; n++; } } return a / n; };
  for (let i = 0; i < r.live.length; i++) { const p = r.live[i]; if (!p.m || now - p.t > 5) { pv = null; continue; } const x = sx(p.t), y = Y(soft(i)); if (pv && p.t - pv.t < 0.09 && Math.abs(p.m - pv.m) < 5) g2.lineTo(x, y); else { g2.moveTo(x, y); g2.lineTo(x + 0.1, y); } pv = p; } g2.stroke();
  const l = r.live[r.live.length - 1]; if (l && l.m) { const y = Y(soft(r.live.length - 1)); g2.fillStyle = '#d8402f'; g2.beginPath(); g2.arc(sx(l.t), y, 11, 0, 7); g2.fill(); g2.fillStyle = '#fff3d9'; g2.font = `600 26${F}`; g2.textAlign = 'left'; g2.textBaseline = 'middle'; g2.fillText(NAMES[pc(Math.round(l.m) + S.upOf({ inst: pref.src || pref.out }))], X + 24, y); }
}
const HELLO = () => `빨간 버튼을 누르고 예비박 뒤에 ${pref.src ? '연주' : '노래'}하세요`;
function stageOpen(on) { stopHear(); $('stageBox').hidden = !on; document.body.classList.toggle('lock', on); if (on) { stopPlay(); loadPiano(audio()); pick(-1); panel(null); $('say').textContent = HELLO(); $('rec').focus({ preventScroll: true }); stageIdle(); } else $('sing').focus({ preventScroll: true }); }
$('sing').onclick = () => stageOpen(true);
$('shut').onclick = () => rec ? stop(true) : $('rec').disabled || stageOpen(false);
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('stageBox').hidden) $('shut').click(); });
function panel(id) { for (const [p, t] of [['pLyr', 'tabLyr'], ['pSet', 'tabSet']]) $(p).classList.toggle('show', p === id); }
$('tabLyr').onclick = () => panel('pLyr'); $('tabSet').onclick = () => panel('pSet'); document.querySelectorAll('[data-x]').forEach(b => b.onclick = () => panel(null));
document.addEventListener('pointerdown', e => { const o = document.querySelector('.panel.show'); if (o && !o.contains(e.target)) { panel(null); } });
const vv = window.visualViewport; if (vv) { const f = () => document.documentElement.style.setProperty('--kb', (vv.scale > 1.05 ? 0 : Math.max(0, innerHeight - vv.height - vv.offsetTop)) + 'px'); vv.addEventListener('resize', f); vv.addEventListener('scroll', f); }

/* ── 녹음 ── */
let rec = null, starting = false, ht = null;
const Recog = window.SpeechRecognition || window.webkitSpeechRecognition;
function listen(onText) {
  if (!Recog) return null; const r = new Recog(); r.lang = 'ko-KR'; r.continuous = true; r.interimResults = true;
  const h = { done: [], part: '', live: true, err: null, heard: false }; let resolve; h.ended = new Promise(f => resolve = f); let base = 0, tries = 0;
  r.onresult = e => { let p = ''; h.heard = true; tries = 0; for (let i = 0; i < e.results.length; i++) { const t = e.results[i][0].transcript.trim(); if (e.results[i].isFinal) h.done[base + i] = t; else p += ' ' + t; } h.part = p.trim(); onText && onText(h.text()); };
  r.onerror = e => { h.err = e.error; if (/not-allowed|service|audio-capture|language|network/.test(e.error)) h.live = false; };
  r.onend = () => { if (h.part) { h.done.push(h.part); h.part = ''; } base = h.done.length; if (h.live && tries++ < 8) { try { r.start(); return; } catch {} } resolve(); };
  h.text = () => { const a = [...h.done.filter(Boolean), h.part].filter(Boolean), o = []; for (const t of a) { const l = o[o.length - 1]; if (l && t.startsWith(l)) o[o.length - 1] = t; else o.push(t); } return o.join('\n'); }; // 일부 안드로이드는 앞 결과를 반복해 준다
  h.stop = () => { h.live = false; try { r.stop(); } catch { resolve(); } return Promise.race([h.ended, new Promise(f => setTimeout(f, 1800))]).then(() => h.text()); };
  h.kill = () => { h.live = false; h.dead = true; try { r.abort(); } catch {} resolve(); };
  try { r.start(); } catch { return null; } return h;
}
function micError(e) {
  const inClaude = !!window.claude; if (INAPP && (!e || e.name !== 'NotFoundError')) return away('녹음');
  if (e && e.name === 'NotFoundError') return say('마이크를 찾지 못했어요. 녹음 파일로도 만들 수 있어요');
  if (!navigator.mediaDevices || e && /NotAllowed|Security/.test(e.name)) return say(inClaude ? '마이크가 막혀 있어요. 방금 허용했다면 한 번 더 누르세요. Claude 앱 안이라면 크롬이나 사파리에서 이 페이지를 열거나, 오른쪽 위에서 녹음 파일을 불러오세요' : '마이크 사용이 허용되지 않았어요. 브라우저 설정에서 마이크를 허용하거나, 오른쪽 위에서 녹음 파일을 불러오세요');
  if (INAPP) return away('녹음');
  say('마이크를 켜지 못했어요. 다른 앱이 쓰고 있는지 확인해 주세요');
}
async function start() {
  if (starting || rec) return; starting = true; stopPlay(); pick(-1); stopHear(); session('play-and-record'); let stream;
  try {
    const c = audio(); say('마이크를 켜는 중');
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (c.state !== 'running') await c.resume();
    const mt = M[pref.meter], beat = 60 / pref.bpm, cnt = mt.n < 3 ? mt.n * 2 : mt.n, t0 = c.currentTime + 0.5 + cnt * beat;
    const src = c.createMediaStreamSource(stream), sp = c.createScriptProcessor(4096, 1, 1), mute = c.createGain(); mute.gain.value = 0; src.connect(sp); sp.connect(mute).connect(c.destination);
    const r = rec = { ctx: c, stream, src, sp, mute, beat, n: mt.n, count: cnt, t0, chunks: [], len: 0, begin: Infinity, live: [], next: -cnt, silent: 0, ticks: [], bpm: pref.bpm, meter: pref.meter };
    sp.onaudioprocess = ev => {
      if (rec !== r) return; const x = new Float32Array(ev.inputBuffer.getChannelData(0)); r.chunks.push(x); r.len += x.length; r.begin = Math.min(r.begin, c.currentTime - r.len / c.sampleRate);
      let pk = 0; for (const v of x) if (v > pk) pk = v; else if (-v > pk) pk = -v; r.silent = pk < 1e-6 ? r.silent + x.length / c.sampleRate : 0; r.peak = Math.max(r.peak || 0, pk);
      // 휴대폰에 따라 음성 인식이 마이크를 독차지한다. 그러면 멜로디 녹음을 우선한다
      if (r.lyr && !r.lyr.dead && r.silent > 0.35) { r.lyr.kill(); r.mute1 = true; }
      const hz = high(), y = E.resample(x, c.sampleRate / (hz ? 2 : 1)), need = E.WIN + E.TMAX + 4; const t = c.currentTime;
      for (let at = 0; at + need <= y.length + 1; at += hz ? 480 : 240) { let s = 0; for (let i = at; i < at + E.WIN; i++) s += y[i] * y[i]; const p = Math.sqrt(s / E.WIN) > 0.004 ? E.yin(y, at) : null; r.live.push({ t: t - (y.length - at - need / 2) / E.SR / (hz ? 2 : 1), m: p && p.conf < 0.22 ? p.midi + (hz ? 12 : 0) : 0 }); }
      if (r.live.length > 400) r.live.splice(0, 200);
    };
    if (pref.lyr && !pref.src) r.lyr = listen(t => { if (rec === r && c.currentTime > t0) say(t.split('\n').pop().slice(-26)); });
    $('rec').classList.add('on'); $('rec').setAttribute('aria-label', '녹음 끝내기'); document.querySelectorAll('#hear,#upBtn').forEach(b => b.disabled = true); $('stageBox').classList.add('live');
    try { r.wake = await navigator.wakeLock.request('screen'); } catch {}
    const loop = () => {
      if (rec !== r) return; const now = c.currentTime;
      while (r.t0 + r.next * beat < now + 0.25) { const at = r.t0 + r.next * beat; if (at > now - 0.02 && (r.next < 0 || pref.click)) r.ticks.push(tick(c, Math.max(at, now), ((r.next % r.n) + r.n) % r.n === 0)); r.next++; }
      const k = Math.floor((now - r.t0) / beat); if (k !== r.k) { r.k = k; lamp(k >= -cnt ? ((k % r.n) + r.n) % r.n : -1); if (k === -cnt) say('예비박을 듣고'); if (k === 0) say(pref.src ? '연주하세요' : '노래하세요'); }
      stageLive(); if (now - r.t0 > 300) return stop(); r.raf = requestAnimationFrame(loop);
    }; loop();
  } catch (e) { if (stream) stream.getTracks().forEach(t => t.stop()); rec = null; session('auto'); micError(e); stageIdle(); }
  starting = false;
}
function lamp(k) { [...$('beats').children].forEach((e, i) => e.classList.toggle('on', i === k)); }
async function stop(drop) {
  const r = rec; if (!r) return; const c = r.ctx, early = drop || c.currentTime < r.t0; rec = null; cancelAnimationFrame(r.raf); r.sp.onaudioprocess = null; r.src.disconnect(); r.sp.disconnect(); r.stream.getTracks().forEach(t => t.stop()); r.ticks.forEach(o => { try { o.stop(); } catch {} });
  try { r.wake && r.wake.release(); } catch {} session('playback'); lamp(-1); $('rec').classList.remove('on'); $('stageBox').classList.remove('live'); $('rec').setAttribute('aria-label', '녹음 시작');
  const free = () => document.querySelectorAll('#hear,#upBtn').forEach(b => b.disabled = false);
  if (early) { r.lyr && r.lyr.kill(); free(); stageIdle(); return say('취소했어요. 준비되면 다시 누르세요'); }
  $('rec').disabled = true; say('악보로 옮기는 중');
  const x = new Float32Array(r.len); let i = 0; for (const k of r.chunks) { x.set(k, i); i += k.length; }
  const lyrP = r.lyr && !r.lyr.dead ? r.lyr.stop() : Promise.resolve('');
  try {
    const late = Math.max(0, Math.min(0.3, c.outputLatency || c.baseLatency || 0)); // 스피커가 늦게 내는 만큼 노래도 늦게 시작된다
    const pre = Math.min(0.9 * r.beat, r.t0 - r.begin), cut = Math.max(0, Math.round((r.t0 - r.begin - pre) * c.sampleRate)), y = x.subarray(cut);
    const found = E.segment(await E.track(y, c.sampleRate, p => $('prog').style.width = p * 100 + '%', high())), zero = pre + late, segs = found.map(s => ({ ...s, t: s.t - zero, end: s.end - zero, soft: (s.soft || []).map(x => x - zero) })).filter(s => s.t > -0.1 || s.end - s.t > 0.12);
    segs.off = found.off; const text = await lyrP;
    build(segs, { bpm: r.bpm, meter: r.meter, free: false }, { x: y.slice(), rate: c.sampleRate, from: zero }, text, r.peak < 1e-5 ? '마이크에서 아무 소리도 들어오지 않았어요. 가사 받아 적기를 끄고 다시 불러 보세요' : r.lyr || pref.lyr ? (r.mute1 ? 'busy' : 'none') : 'off');
  } catch (e) { console.error(e); say('악보로 옮기지 못했어요. 다시 불러 주세요'); }
  $('prog').style.width = 0; $('rec').disabled = false; free(); stageIdle();
}
$('rec').onclick = () => rec ? stop() : start();
/* 화면을 떠나면 소리를 멈춘다. 네이버 앱은 이전 화면으로 돌아가도 이 화면을 뒤에 살려 두므로 여러 신호를 함께 본다 */
const quiet = () => { if (rec) stop(); stopPlay(); if (!$('hear').checked) return; stopHear(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) return; if (phone) quiet(); else if (rec) stop(); }); // PC에서는 다른 탭을 보며 들을 수 있다
addEventListener('pagehide', quiet); document.addEventListener('freeze', quiet);
document.addEventListener('click', () => { if (phone && (pl || busy || ht || rec || starting) && !(history.state && history.state.hum)) try { history.pushState({ hum: 1 }, ''); } catch {} });
addEventListener('popstate', () => { if (phone && !(history.state && history.state.hum)) { const on = !$('stageBox').hidden; if (rec) { stop(true); return; } quiet(); if (on) return stageOpen(false); history.back(); } });
// 화면이 그려지지 않는데 소리만 나고 있으면 뒤에 남겨진 것이다
let drawn = performance.now(); (function beat() { drawn = performance.now(); requestAnimationFrame(beat); })();
setInterval(() => { if (phone && (pl || ht) && performance.now() - drawn > 1500) quiet(); }, 500);

// 음표를 뽑으면서 녹음과 악보의 시각 관계도 적어 둔다
function requant(s) { const n = E.quantize(s.raw, s); s.notes = [...n]; let l = 0; for (const x of n) { if (x.m != null) break; l += x.d; } s.sync = { at: n.at, lead: l, u: n.u || 60 / s.bpm / M[s.meter].beat, tune: s.tune || 0 }; }
function build(segs, o, voice, text, why) {
  if (segs.length < 2) { say(why.length > 5 ? why : '노랫소리를 찾지 못했어요. 폰을 조금 가까이 두고 또렷하게 불러 주세요'); return; }
  const s = { id: uid(), title: `새 노래 ${new Date().getMonth() + 1}월 ${new Date().getDate()}일`, bpm: o.bpm, meter: o.meter, grid: 2, free: o.free, raw: segs.map(g => ({ t: +g.t.toFixed(3), end: +g.end.toFixed(3), midi: g.midi, ...(g.soft && g.soft.length ? { soft: g.soft.map(x => +x.toFixed(3)) } : {}) })) };
  s.tune = +(segs.off || 0).toFixed(3); requant(s); useVoice = true; solo = false; s.inst = pref.src || pref.out; s.key = E.keyOf(s.notes); if (text) S.setLyrics(s.notes, text);
  document.activeElement && document.activeElement.blur(); stageOpen(false); open(s, voice); store(); if (text) { $('lyr').value = text; count(); }
  const n = s.notes.filter(k => k.m != null).length;
  if (s.inst && pref.src) return say(`음표 ${n}개를 ${S.INST[s.inst].name} 악보로 옮겼어요. 반주만을 누르면 피아노에 맞춰 연습할 수 있어요`), scrollTo(0, 0);
  say(text ? `음표 ${n}개와 가사를 옮겼어요. 음표나 화음을 눌러서 고치세요` : why === 'busy' ? `음표 ${n}개를 옮겼어요. 이 폰은 녹음과 가사 인식을 함께 못 해요. 가사는 아래 가사 버튼에서 넣어 주세요` : why === 'none' ? `음표 ${n}개를 옮겼어요. 가사는 받아 적지 못했으니 아래 가사 버튼에서 넣어 주세요` : `음표 ${n}개를 옮겼어요. 아래 가사 버튼에서 가사를 넣어 보세요`);
  scrollTo(0, 0);
}

/* 녹음 파일 */
$('upBtn').onclick = () => $('up').click();
$('up').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; stopPlay(); $('rec').disabled = $('upBtn').disabled = true; say('녹음 파일을 듣는 중');
  try {
    const b = await audio().decodeAudioData(await f.arrayBuffer()), n = Math.min(b.length, b.sampleRate * 300), x = new Float32Array(n); for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] / b.numberOfChannels; }
    const segs = E.segment(await E.track(x, b.sampleRate, p => $('prog').style.width = p * 100 + '%', high())), bpm = E.guessTempo(segs);
    build(segs, { bpm, meter: pref.meter, free: true }, { x, rate: b.sampleRate }, '', 'off'); if (segs.length > 1) say(`빠르기를 ${bpm}으로 짐작했어요. 다르면 설정에서 바꾸고 음표를 다시 뽑으세요`);
  } catch (err) { console.error(err); say('이 파일은 열 수 없어요. m4a, mp3, wav 파일로 해 보세요'); }
  $('prog').style.width = 0; $('rec').disabled = $('upBtn').disabled = false; stageIdle();
};

/* 가사를 말로 읽기 */
let reader = null; $('speak').hidden = !Recog;
$('speak').onclick = async () => {
  if (rec) return;
  const end = async () => { const r = reader; if (!r) return; reader = null; $('speak').textContent = '말로 읽어서 넣기'; const t = await r.stop(); if (t) { $('lyr').value = t; applyLyr(); } else toast(/not-allowed|service/.test(r.err || '') ? '음성 인식이 막혀 있어요. 방금 허용했다면 다시 눌러 보세요. 아니면 가사를 직접 적어 주세요' : '말소리를 듣지 못했어요. 가사를 직접 적어 주세요', 5000); };
  if (reader) return end();
  stopPlay(); reader = listen(t => { if (reader) { $('lyr').value = t; count(); } }); if (!reader) return toast('이 브라우저는 음성 인식을 지원하지 않아요'); $('speak').textContent = '다 읽었어요'; reader.ended.then(end);
};

/* 준비 */
for (const [id, first] of [['from', '목소리'], ['inst', '노래·피아노']]) { $(id).add(new Option(first, '')); for (const k in S.INST) $(id).add(new Option(S.INST[k].name, k)); }
$('from').onchange = e => { pref.src = e.target.value; if (!rec) $('say').textContent = HELLO(); prefs(); };
$('inst').onchange = e => { const v = e.target.value; pref.out = v; mem.set('hum.pref', pref); change(() => { song.inst = v; }); if (v) toast(`${S.INST[v].name} 악보로 바꿨어요. 보이는 대로 불면 됩니다`); };
const tempoName = b => b < 66 ? '아주 느리게' : b < 82 ? '느리게' : b < 108 ? '보통 빠르기' : b < 132 ? '조금 빠르게' : '빠르게';
function prefs() { $('bpm').textContent = pref.bpm; $('bpmName').textContent = tempoName(pref.bpm); [...$('meter').children].forEach(b => b.setAttribute('aria-pressed', b.textContent === pref.meter)); $('optLyr').checked = pref.lyr && !!Recog; $('optLyr').parentNode.hidden = !Recog || !!pref.src; $('from').value = pref.src; $('optClick').checked = pref.click; $('beats').innerHTML = '<i></i>'.repeat(M[pref.meter].n); mem.set('hum.pref', pref); }
let hold; const bump = d => { pref.bpm = clamp(pref.bpm + d, 40, 180); prefs(); };
[['slower', -2], ['faster', 2]].forEach(([id, d]) => { const b = $(id); b.onclick = () => bump(d); b.onpointerdown = () => { clearInterval(hold); hold = setTimeout(() => hold = setInterval(() => bump(d), 90), 450); }; b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearInterval(hold); });
$('meter').onclick = e => { if (e.target.tagName !== 'BUTTON') return; pref.meter = e.target.textContent; stopHear(); prefs(); }; $('optLyr').onchange = e => { pref.lyr = e.target.checked; prefs(); }; $('optClick').onchange = e => { pref.click = e.target.checked; prefs(); };
function stopHear() { if (ht) clearInterval(ht.t); ht = null; $('hear').checked = false; if (!rec) lamp(-1); }
$('hear').onchange = () => { if (!$('hear').checked) return stopHear(); session('playback'); const c = audio(); let k = 0, at = c.currentTime + 0.1; ht = { c, t0: at, t: setInterval(() => { if (c.currentTime > at - 0.05) { const n = M[pref.meter].n; tick(c, at, k % n === 0); lamp(k % n); k++; at += 60 / pref.bpm; ht.t0 = at; } }, 20) }; };

/* ── 저장 ── */
let saver = window.claude ? null : (name, data) => { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return Promise.resolve(); };
if (window.claude && claude.use) claude.use('downloads').then(d => { if (d) saver = (filename, data) => d.save({ filename, data }); }).catch(() => {});
async function pages() {
  const PW = 794, PH = 1123, mx = 56, sc = 1.12, host = document.createElement('div'); host.style.cssText = 'position:absolute;left:-9999px;top:0;width:800px;color:#000'; document.body.append(host);
  try {
    const sw = (PW - 2 * mx) / sc - 4; ABCJS.renderAbc(host, S.toABC(song, sw).abc, { staffwidth: sw * sc, scale: sc, paddingleft: 0, paddingright: 0, paddingtop: 0, paddingbottom: 0, oneSvgPerLine: true });
    const out = []; let cur = null, y = 0;
    const fresh = () => { cur = document.createElement('canvas'); cur.width = PW * 2; cur.height = PH * 2; const g = cur.getContext('2d'); g.scale(2, 2); g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH); out.push({ cv: cur, g, end: 0 }); y = 54; return g; };
    // 글꼴이 늦어도 저장은 된다
    let g = fresh(); await Promise.race([document.fonts.load('800 34px "Nanum Myeongjo"', song.title).catch(() => {}), new Promise(f => setTimeout(f, 2500))]); g.fillStyle = '#000'; g.textAlign = 'center'; g.font = '800 34px "Nanum Myeongjo", "AppleMyungjo", serif'; g.fillText(song.title, PW / 2, 84, PW - 2 * mx); y = 116; const part = S.written(song).part; if (part) { g.textAlign = 'left'; g.font = '400 17px "IBM Plex Sans KR","Apple SD Gothic Neo",sans-serif'; g.fillText(part, mx, 116); y = 128; }
    for (const svg of [...host.querySelectorAll('svg')]) {
      const r = svg.getBoundingClientRect(); if (r.height < 3) continue; const k = svg.cloneNode(true); k.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); k.setAttribute('width', r.width); k.setAttribute('height', r.height); k.removeAttribute('style'); k.setAttribute('color', '#000');
      const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(k)); await im.decode();
      if (y + r.height > PH - 40) g = fresh(); g.drawImage(im, mx, y, r.width, r.height); y += r.height + 8; out[out.length - 1].end = y;
    }
    return out;
  } finally { host.remove(); }
}
// toBlob은 크롬에서 가끔 응답이 오지 않아 저장이 멈춘다. 바로 결과를 주는 toDataURL을 쓴다
const blob = (c, t, q) => { const u = c.toDataURL(t, q), b = atob(u.slice(u.indexOf(',') + 1)), a = new Uint8Array(b.length); if (!b.length) throw new Error('canvas'); for (let i = 0; i < a.length; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type: t }); };
async function makeFile(kind) {
  const base = (song.title.replace(/[\\/:*?"<>|.]/g, ' ').trim() || '악보').slice(0, 50);
  if (kind === 'zip') return [base + '.zip', new Blob([S.zip([{ name: base + '.musicxml', data: S.bytes(S.toXML(song)) }, { name: base + '.mid', data: S.toMIDI(song) }])], { type: 'application/zip' })];
  const ps = await pages();
  if (kind === 'pdf') return [base + '.pdf', new Blob([S.pdf(await Promise.all(ps.map(async p => ({ w: p.cv.width, h: p.cv.height, data: new Uint8Array(await (await blob(p.cv, 'image/jpeg', 0.93)).arrayBuffer()) }))))], { type: 'application/pdf' })];
  const hs = ps.map(p => Math.min(1123, p.end + 24)), tot = hs.reduce((a, b) => a + b, 0), k = Math.min(2, 7600 / tot, 2), c = document.createElement('canvas'); c.width = Math.round(794 * k); c.height = Math.round(tot * k); const g = c.getContext('2d'); let y = 0;
  ps.forEach((p, i) => { g.drawImage(p.cv, 0, 0, 1588, hs[i] * 2, 0, y * k, 794 * k, hs[i] * k); y += hs[i]; }); return [base + '.png', await blob(c, 'image/png')];
}
$('save').onclick = () => { if (!song.notes.length) return toast('아직 음표가 없어요'); $('preview').replaceChildren(); $('saveDlg').showModal(); };
document.querySelectorAll('[data-s]').forEach(b => b.onclick = async () => {
  b.disabled = true; const showImg = async f => { const im = new Image(); im.alt = '악보 이미지'; im.src = URL.createObjectURL(f); const p = document.createElement('p'); p.textContent = '그림을 길게 눌러 저장할 수도 있어요.'; p.style.cssText = 'margin:12px 0 0;font-size:14px'; $('preview').replaceChildren(p, im); };
  if (INAPP) { b.disabled = false; $('saveDlg').close(); return away('저장'); }
  try { const [n, f] = await makeFile(b.dataset.s); if (b.dataset.s === 'png') await showImg(f); if (!saver) { toast('여기서는 파일 저장이 막혀 있어요. 크롬이나 사파리에서 열어 주세요'); } else { await saver(n, f); toast('파일을 내보냈어요'); } }
  catch (e) { console.error(e); const c = e && e.code; toast(c === 'declined' ? '저장을 취소했어요' : c === 'rate_limited' ? '잠시 뒤에 다시 눌러 주세요' : c ? '여기서는 저장할 수 없어요. 크롬이나 사파리에서 열어 주세요' : '파일을 만들지 못했어요'); }
  b.disabled = false;
});
/* ── 내 악보 ── */
function library() {
  $('libList').replaceChildren(...lib.map(s => { const d = document.createElement('div'); d.className = 'li'; const o = document.createElement('button'), x = document.createElement('button'), m = document.createElement('small'); o.textContent = s.title; m.textContent = `${s.meter}박자, 음표 ${s.notes.filter(n => n.m != null).length}개`; o.append(m); o.onclick = () => { open(s); mem.set('hum.cur', s.id); $('libDlg').close(); }; x.textContent = '삭제'; x.onclick = () => { if (x.dataset.sure) { lib = lib.filter(k => k !== s); mem.set('hum.lib', lib); if (song.id === s.id) open(lib[0] || sample()); library(); } else { x.dataset.sure = 1; x.textContent = '정말 삭제'; } }; d.append(o, x); return d; }));
  if (!lib.length) { const p = document.createElement('p'); p.textContent = '아직 저장된 노래가 없어요. 한 곡 불러 보세요.'; $('libList').append(p); }
}
$('openLib').onclick = () => { library(); $('libDlg').showModal(); };
$('blank').onclick = () => { open({ id: uid(), title: '새 노래', bpm: pref.bpm, meter: pref.meter, key: 0, grid: 2, notes: [{ m: 67, d: 4, l: '', s: false }] }); store(); $('libDlg').close(); pick(0); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

/* ── 네이버 앱 같은 앱 안의 브라우저는 파일 저장을 말없이 무시하고 마이크를 막기도 한다. 악보를 주소에 담아 진짜 브라우저로 넘긴다.
   주소의 # 뒤는 서버로 보내지지 않는다 ── */
const pipe = async (b, s) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
async function link() {
  const { raw, sync, id, ...s } = song, b = await pipe(new TextEncoder().encode(JSON.stringify(s)), new CompressionStream('deflate-raw')); let t = '';
  for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192));
  return location.origin + location.pathname + '#s=' + btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function unlink() {
  const m = location.hash.match(/^#s=([\w-]+)$/); if (!m) return;
  try {
    const s = JSON.parse(new TextDecoder().decode(await pipe(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)), new DecompressionStream('deflate-raw'))));
    if (!ok(s) || !s.notes.every(n => n && (n.m === null || Number.isInteger(n.m) && n.m > 0 && n.m < 128) && Number.isInteger(n.d) && n.d > 0 && n.d < 999) || !(Math.abs(s.key) <= 6)) throw 0;
    s.title = String(s.title || '제목 없는 노래').slice(0, 60); s.bpm = clamp(+s.bpm, 40, 200); s.notes = s.notes.map(n => ({ m: n.m, d: n.d, l: String(n.l || '').slice(0, 12), s: !!n.s })); s.id = uid(); if (!S.INST[s.inst]) s.inst = '';
    s.ch = Object.fromEntries(Object.entries(s.ch || {}).filter(([a, c]) => +a >= 0 && Array.isArray(c) && c[0] >= 0 && c[0] < 12 && (c[1] === 'x' || B.KIND[c[1]])));
    history.replaceState(null, '', location.pathname); open(s); store();
  } catch (e) { console.error(e); toast('넘겨받은 악보를 열지 못했어요. 주소가 중간에 잘렸을 수 있어요', 6000); }
}
async function away(what) {
  const mic = what === '녹음'; let u = location.origin + location.pathname; if (!mic) try { u = await link(); } catch (e) { console.error(e); }
  const br = IOS ? '사파리' : '크롬'; $('ah').textContent = `이 앱 안에서는 ${what}할 수 없어요`;
  $('ap').textContent = mic ? `${br}에서 열고 마이크를 허용하면 녹음할 수 있어요.` : `${br}에서 열면 지금 악보를 그대로 저장할 수 있어요. 녹음한 목소리는 넘어가지 않아요.`;
  $('ago').textContent = br + '에서 열기'; $('ago').href = IOS ? 'x-safari-' + u : u.replace(/^https?:/, 'intent:') + `#Intent;scheme=${u.split(':')[0]};package=com.android.chrome;end`;
  $('acp').textContent = '주소 복사하기'; $('as').textContent = `열리지 않으면 주소를 복사해서 ${br} 주소창에 붙여 넣으세요.`;
  $('acp').onclick = async () => {
    let done = false; try { await navigator.clipboard.writeText(u); done = true; } catch { const a = document.createElement('textarea'); a.value = u; a.style.cssText = 'position:fixed;opacity:0'; $('away').append(a); a.select(); a.setSelectionRange(0, u.length); try { done = document.execCommand('copy'); } catch {} a.remove(); }
    $('acp').textContent = done ? '복사했어요' : '복사하지 못했어요';
  };
  if (mic) say('이 앱에서는 마이크를 쓸 수 없어요'); if (!$('away').open) $('away').showModal();
}

prefs(); draw(); unlink();
addEventListener('resize', stageIdle);
}
