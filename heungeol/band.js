/* 멜로디에 어울리는 화음을 고르고 피아노 반주 음을 만든다. 위치·길이는 16분음표 단위 */
(function (root) {
  const M = root.Engine.METERS, MAJ = [0, 4, 7], MIN = [0, 3, 7], DOM = [0, 4, 7, 10];
  // 직접 고를 수 있는 화음 종류 → 오른손 세 음
  const KIND = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 10], m7: [0, 3, 10], maj7: [0, 4, 11], sus4: [0, 5, 7], dim: [0, 3, 6] };
  const SH = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], FL = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const nameOf = (root, kind, key) => kind === 'x' ? 'N.C.' : (key < 0 ? FL : SH)[root] + kind;
  // 음표가 새로 시작하는 자리에만 화음을 바꿀 수 있다 (긴 음 한가운데에는 적을 곳이 없다)
  const starts = song => { const s = new Set(), bar = M[song.meter].bar; root.Score.pieces(song).forEach((b, i) => b.forEach(x => s.add(i * bar + x.p))); return s; };
  function chords(song) {
    const open = starts(song), pin = song.ch || {};
    const mt = M[song.meter], tot = song.notes.reduce((a, n) => a + n.d, 0); if (!tot) return [];
    const bars = Math.ceil(tot / mt.bar), seg = song.meter === '4/4' ? 8 : mt.bar, n = bars * mt.bar / seg;
    const snd = song.notes.filter(x => x.m != null), tonic = ((song.key * 7) % 12 + 12) % 12, last = snd.length ? snd[snd.length - 1].m % 12 : tonic;
    const minor = last === (tonic + 9) % 12, T = minor ? (tonic + 9) % 12 : tonic;
    // [근음, 화음 모양, 기본 점수]
    const deg = minor ? [[0, MIN, 0.5], [5, MIN, 0.3], [7, DOM, 0.25], [8, MAJ, 0.1], [3, MAJ, 0.1], [10, MAJ, 0]] : [[0, MAJ, 0.5], [5, MAJ, 0.35], [7, DOM, 0.35], [9, MIN, 0.05], [2, MIN, 0], [4, MIN, -0.5]];
    const C = deg.map(([r, s, b]) => ({ root: (T + r) % 12, set: s.map(i => (T + r + i) % 12), tri: s.slice(0, 3).map(i => (T + r + i) % 12), sev: s.length > 3 ? (T + r + 10) % 12 : -1, b, r }));
    const w = Array.from({ length: n }, () => new Array(12).fill(0)); let p = 0;
    song.notes.forEach(x => { if (x.m != null) for (let k = 0; k < x.d; k++) { const at = p + k, s = Math.floor(at / seg), on = k === 0 ? (at % seg === 0 ? 2.5 : at % mt.beat === 0 ? 1.2 : 0.4) : 0; if (w[s]) w[s][x.m % 12] += 1 + on; } p += x.d; });
    const lastSeg = Math.max(0, w.map(a => a.some(v => v)).lastIndexOf(true)), firstSeg = Math.max(0, w.findIndex(a => a.some(v => v)));
    const fit = (c, s) => { const a = w[s], sum = a.reduce((x, y) => x + y, 0); let v = c.b; if (sum) a.forEach((k, pc) => { v += 4 * k / sum * (c.tri.includes(pc) ? 1 : pc === c.sev ? 0.5 : -0.7); }); if (s <= firstSeg && c.r === 0) v += 0.8; if (s >= lastSeg && c.r === 0) v += 3; return v; };
    const move = (a, b, s) => { const bar = s * seg % mt.bar === 0; if (a !== b && !open.has(s * seg)) return -1e6; if (a === b) return bar ? -0.1 : 0.9; const f = (C[b].root - C[a].root + 12) % 12; return (f === 5 ? 0.35 : 0) + (C[a].r === 7 && C[b].r === 5 ? -0.8 : 0); };
    let best = C.map(c => fit(c, 0)); const back = [];
    for (let s = 1; s < n; s++) { const nx = [], bk = []; C.forEach((c, j) => { let b = 0, v = -1e9; best.forEach((x, i) => { const y = x + move(i, j, s); if (y > v) { v = y; b = i; } }); nx.push(v + fit(c, s)); bk.push(b); }); best = nx; back.push(bk); }
    let j = best.indexOf(Math.max(...best)); const out = [C[j]]; for (let s = n - 2; s >= 0; s--) { j = back[s][j]; out.unshift(C[j]); }
    const res = out.map((c, i) => ({ at: i * seg, d: seg, root: c.root, tri: c.tri, kind: (c.tri[1] - c.tri[0] + 12) % 12 === 3 ? 'm' : '', end: i >= lastSeg, last: i === lastSeg, auto: true, free: open.has(i * seg) }));
    res.forEach((c, i) => {
      let p = pin[c.at]; if (!c.free && c.at % mt.bar && res[i - 1] && !res[i - 1].auto) p = [res[i - 1].root, res[i - 1].kind];
      if (p) { c.root = p[0]; c.kind = p[1]; c.auto = false; c.tri = p[1] === 'x' ? null : KIND[p[1]].map(k => (p[0] + k) % 12); }
    });
    res.forEach(c => { c.name = nameOf(c.root, c.kind, song.key); });
    return res;
  }
  // 악보에 적을 화음: 마디 첫머리와, 마디 안에서 바뀌는 곳
  function labels(song) { const bar = M[song.meter].bar, cs = chords(song); return cs.filter((c, i) => c.free && (!c.end || c.last) && (c.at % bar === 0 || c.name !== cs[i - 1].name)); }
  // 이 조에서 자주 쓰는 화음
  function common(song) { const t = ((song.key * 7) % 12 + 12) % 12; return [[0, ''], [5, ''], [7, ''], [7, '7'], [9, 'm'], [2, 'm'], [4, 'm'], [4, '7']].map(([r, k]) => [(t + r) % 12, k]); }
  // 앞 화음에서 손이 가장 덜 움직이는 자리바꿈을 고른다
  function voicing(tri, prev) {
    let best = null, bv = 1e9;
    for (let base = 53; base < 65; base++) { if (!tri.includes(base % 12)) continue; const v = [base]; for (let m = base + 1; v.length < 3; m++) if (tri.includes(m % 12)) v.push(m); const c = v.reduce((a, m, i) => a + Math.abs(m - (prev ? prev[i] : [55, 60, 64][i])), 0); if (c < bv) { bv = c; best = v; } }
    return best;
  }
  function accompany(song) {
    const ev = [], mt = M[song.meter]; let prev = null;
    const put = (t, m, d, v) => ev.push({ t, m, d, v });
    const cs = chords(song), fin = cs.findIndex(c => c.end);
    const how = song.style || 'calm';
    cs.forEach((c, i) => {
      if (!c.tri || i > fin && fin >= 0) return;
      const v = prev = voicing(c.tri, prev), bass = 36 + c.root + (c.root < 4 ? 12 : 0), five = c.kind === 'dim' ? 6 : 7, fifth = bass + five > 52 ? bass + five - 12 : bass + five;
      const block = (t, d, x) => v.forEach(m => put(c.at + t, m, d, x));
      if (i === fin) { const d = cs.length * c.d - c.at; put(c.at, bass, d, 0.8); v.forEach((m, k) => put(c.at + k * 0.18, m, d, 0.55)); return; } // 마지막은 길게
      const same = c.at % mt.bar && cs[i - 1].name === c.name; // 4/4는 반 마디씩, 나머지는 한 마디씩
      if (how === 'long') { if (same) return; const d = cs[i + 1] && c.d === 8 && mt.bar === 16 && c.at % 16 === 0 && cs[i + 1].name === c.name ? 16 : c.d; put(c.at, bass, d - 0.3, 0.75); block(0, d - 0.3, 0.45); return; }
      if (song.meter === '6/8') { put(c.at, bass, 6, 0.8); put(c.at + 6, fifth, 6, 0.6); if (how === 'beat') [2, 4, 8, 10].forEach(t => block(t, 1.8, 0.38)); else { [2, 4, 8, 10].forEach((t, k) => put(c.at + t, v[[1, 2, 1, 2][k]], 2.4, 0.42)); put(c.at, v[0], 2.4, 0.4); put(c.at + 6, v[0], 2.4, 0.4); } return; }
      if (song.meter === '3/4') { put(c.at, bass, 11, 0.8); if (how === 'beat') [4, 8].forEach(t => block(t, 3.6, 0.42)); else [0, 1, 2, 1, 0].forEach((k, n) => put(c.at + 2 + n * 2, v[k], 4, 0.42)); return; }
      if (how === 'beat') { put(c.at, same ? fifth : bass, 3.8, 0.8); block(4, 3.2, 0.45); return; }
      put(c.at, same ? fifth : bass, 7.6, 0.75); [v[0], v[1], v[2], v[1]].forEach((m, k) => put(c.at + k * 2, m, k === 3 ? 2 : 4, k ? 0.42 : 0.48));
    });
    return ev.sort((a, b) => a.t - b.t);
  }
  root.Band = { chords, accompany, labels, common, nameOf, KIND, voicing };
})(typeof window === 'undefined' ? globalThis : window);
