/* 노래 소리 → 음표. 화면과 무관한 순수 계산만 모아 둔 파일입니다. */
(function (root) {
  const SR = 12000, HOP = 120, WIN = 480, FMIN = 70, FMAX = 1000; // 10ms 간격

  // 저역 필터를 거쳐 12kHz로 낮춘다
  function resample(x, from) {
    if (from === SR) return x;
    const ratio = from / SR, n = Math.floor(x.length / ratio), out = new Float32Array(n);
    const half = Math.ceil(8 * Math.max(1, ratio)), fc = Math.min(1, 1 / ratio) * 0.92, STEPS = 64;
    const tab = [];
    for (let s = 0; s <= STEPS; s++) {
      const k = new Float32Array(2 * half + 1); let sum = 0;
      for (let i = -half; i <= half; i++) {
        const t = i - s / STEPS, a = Math.PI * t * fc;
        const w = 0.5 + 0.5 * Math.cos(Math.PI * Math.max(-1, Math.min(1, t / (half + 1))));
        k[i + half] = (Math.abs(a) < 1e-6 ? 1 : Math.sin(a) / a) * w; sum += k[i + half];
      }
      for (let i = 0; i < k.length; i++) k[i] /= sum;
      tab.push(k);
    }
    for (let i = 0; i < n; i++) {
      const p = i * ratio, c = Math.floor(p), k = tab[Math.round((p - c) * STEPS)];
      let v = 0;
      for (let j = -half; j <= half; j++) { const q = c + j; if (q >= 0 && q < x.length) v += x[q] * k[j + half]; }
      out[i] = v;
    }
    return out;
  }

  // YIN 한 프레임: {midi, conf}. conf가 작을수록 또렷한 음
  const TMIN = Math.floor(SR / FMAX), TMAX = Math.ceil(SR / FMIN), D = new Float32Array(TMAX + 2);
  function yin(x, at) {
    if (at < 0 || at + WIN + TMAX + 2 > x.length) return { midi: 0, conf: 1 };
    let cum = 0; D[0] = 1;
    for (let t = 1; t <= TMAX + 1; t++) {
      let s = 0;
      for (let i = at, e = at + WIN; i < e; i++) { const d = x[i] - x[i + t]; s += d * d; }
      cum += s; D[t] = cum > 0 ? s * t / cum : 1;
    }
    let best = -1;
    for (let t = TMIN; t <= TMAX; t++) if (D[t] < 0.15) { while (t < TMAX && D[t + 1] < D[t]) t++; best = t; break; }
    if (best < 0) { let m = 9; for (let t = TMIN; t <= TMAX; t++) if (D[t] < m) { m = D[t]; best = t; } }
    const a = D[best - 1], b = D[best], c = D[best + 1], den = a - 2 * b + c;
    const tau = best + (den > 1e-9 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0);
    return { midi: 69 + 12 * Math.log2(SR / tau / 440), conf: b };
  }

  const median = a => { const b = [...a].sort((p, q) => p - q); return b.length ? b[b.length >> 1] : 0; };
  const pct = (a, p) => { const b = Float32Array.from(a).sort(); return b.length ? b[Math.floor((b.length - 1) * p)] : 0; };

  // 전체 녹음을 10ms 단위 음높이·세기로
  // hi: 클라리넷·플루트의 높은 음까지 듣는다. 두 배 촘촘히 읽어 한 옥타브 낮은 소리처럼 다룬 뒤 되돌린다
  async function track(pcm, rate, onProgress, hi) {
    const z = hi ? 2 : 1, x = resample(pcm, rate / z);
    // 아주 낮은 웅웅거림 제거
    let px = 0, py = 0; for (let i = 0; i < x.length; i++) { const v = x[i]; py = 0.97 * (py + v - px); px = v; x[i] = py; }
    const n = Math.max(0, Math.floor((x.length - WIN - TMAX - 2) / HOP / z));
    const midi = new Float32Array(n), conf = new Float32Array(n), rms = new Float32Array(n);
    let last = Date.now();
    for (let f = 0; f < n; f++) {
      const at = f * HOP * z; let e = 0;
      const c = at + ((WIN + TMAX) >> 1); // 분석 창의 가운데 20ms
      for (let i = Math.max(0, c - 130 * z), k = Math.min(x.length, c + 130 * z); i < k; i++) e += x[i] * x[i];
      rms[f] = Math.sqrt(e / 260 / z);
      if (rms[f] > 0.0008) { const y = yin(x, at); midi[f] = y.midi + (hi ? 12 : 0); conf[f] = y.conf; } else conf[f] = 1;
      if (Date.now() - last > 40) { onProgress && onProgress(f / n); await new Promise(r => setTimeout(r)); last = Date.now(); }
    }
    return { midi, conf, rms, hi, t0: (WIN + TMAX) / 2 / SR / z, dt: HOP / SR };
  }

  // 음높이 곡선 → 음표 조각 [{t, end, midi}] (초)
  function segment(tr) {
    const n = tr.midi.length; if (!n) return [];
    const peak = pct(tr.rms, 0.97), floor = pct(tr.rms, 0.08);
    const thr = Math.max(0.002, peak * 0.06, Math.min(floor * 2.5, peak * 0.2));
    const on = new Uint8Array(n);
    for (let i = 0; i < n; i++) on[i] = tr.conf[i] < 0.28 && tr.rms[i] > thr ? 1 : 0;
    // 한두 프레임 끊김은 잇는다
    for (let i = 1; i < n - 2; i++) if (!on[i] && on[i - 1] && (on[i + 1] || on[i + 2])) { on[i] = 1; if (tr.conf[i] >= 0.28) tr.midi[i] = tr.midi[i - 1]; }
    const runs = [];
    for (let i = 0; i < n; i++) if (on[i]) { const s = i; while (i < n && on[i]) i++; if (i - s >= 6) runs.push([s, i]); }
    if (!runs.length) return [];
    // 옥타브 튐 바로잡기 + 중앙값 필터
    const all = []; runs.forEach(([a, b]) => { for (let i = a; i < b; i++) all.push(tr.midi[i]); });
    const mid = median(all), m = new Float32Array(n);
    for (const [a, b] of runs) {
      const rm = median(tr.midi.subarray(a, b));
      for (let i = a; i < b; i++) {
        let v = tr.midi[i];
        const loc = median(tr.midi.subarray(Math.max(a, i - 12), Math.min(b, i + 13)));
        for (const o of [12, -12, 19, -19]) if (Math.abs(v + o - loc) < 1.5 && Math.abs(v - loc) > 9) v += o;
        m[i] = v;
      }
      const c = m.slice(a, b);
      for (let i = a; i < b; i++) m[i] = median(c.subarray(Math.max(0, i - a - 3), i - a + 4));
      if (Math.abs(rm - mid) > (tr.hi ? 26 : 17)) { const o = rm > mid ? -12 : 12; for (let i = a; i < b; i++) m[i] += o; }
    }
    // 부르는 사람의 기준음이 살짝 높거나 낮은 정도
    let sx = 0, sy = 0;
    for (const [a, b] of runs) for (let i = a + 2; i < b - 2; i++) if (Math.abs(m[i + 1] - m[i - 1]) < 0.15) { const w = 2 * Math.PI * m[i]; sx += Math.cos(w); sy += Math.sin(w); }
    const off = Math.hypot(sx, sy) > 1 ? Math.atan2(sy, sx) / 2 / Math.PI : 0;
    const segs = [];
    for (const [a, b] of runs) {
      // 비터비: 떨림이나 미끄러짐에는 버티고, 진짜 음이 바뀔 때만 이동
      let lo = 200, hi = 0; for (let i = a; i < b; i++) { lo = Math.min(lo, m[i]); hi = Math.max(hi, m[i]); }
      lo = Math.floor(lo - off) - 1; hi = Math.ceil(hi - off) + 1;
      const S = hi - lo + 1, L = b - a, back = new Int16Array(L * S); let cost = new Float32Array(S);
      for (let i = 0; i < L; i++) {
        let bj = 0; for (let j = 1; j < S; j++) if (cost[j] < cost[bj]) bj = j;
        const jump = cost[bj] + 4.2, nx = new Float32Array(S);
        for (let j = 0; j < S; j++) {
          const stay = i === 0 || cost[j] <= jump, d = Math.abs(m[a + i] - off - (lo + j));
          back[i * S + j] = stay ? j : bj;
          nx[j] = (i === 0 ? 0 : stay ? cost[j] : jump) + Math.min(1.6, d * d * 1.3);
        }
        cost = nx;
      }
      let j = 0; for (let k = 1; k < S; k++) if (cost[k] < cost[j]) j = k;
      const path = new Int16Array(L); for (let i = L - 1; i >= 0; i--) { path[i] = lo + j; j = back[i * S + j]; }
      let part = [];
      for (let i = 0; i < L;) { const s = i; while (i < L && path[i] === path[s]) i++; part.push({ a: a + s, b: a + i, midi: path[s] }); }
      // 짧은 미끄러짐 조각은 이웃에 합친다
      for (let k = 0; k < part.length && part.length > 1;) {
        const p = part[k]; if (p.b - p.a >= 9) { k++; continue; }
        const l = part[k - 1], r = part[k + 1];
        if (r && (!l || Math.abs(r.midi - p.midi) <= Math.abs(l.midi - p.midi))) r.a = p.a; else l.b = p.b;
        part.splice(k, 1); k = Math.max(0, k - 1);
      }
      part = part.reduce((o, p) => { const q = o[o.length - 1]; if (q && q.midi === p.midi) q.b = p.b; else o.push(p); return o; }, []);
      // 같은 음을 새 글자로 다시 부른 곳: 소리가 움푹 꺼졌다 돌아온다
      for (const p of part) {
        let s = p.a, weak = []; const db = i => 20 * Math.log10((tr.rms[Math.max(p.a, i - 1)] + 2 * tr.rms[i] + tr.rms[Math.min(p.b - 1, i + 1)]) / 4 + 1e-6);
        for (let i = p.a + 10; i < p.b - 10; i++) {
          const v = db(i); let low = true, L1 = -200, R1 = -200;
          for (let k = -6; k <= 6 && low; k++) if (db(i + k) < v) low = false;
          if (!low || i - s < 10) continue;
          for (let k = 3; k <= 16; k++) { if (i - k >= s) L1 = Math.max(L1, db(i - k)); if (i + k < p.b) R1 = Math.max(R1, db(i + k)); }
          const depth = Math.min(L1, R1) - v;
          if (depth > 3.4) { segs.push({ a: s, b: i, midi: p.midi, soft: weak }); s = i; weak = []; }
          else if (depth > 1.3) weak.push([i, depth]);
        }
        segs.push({ a: s, b: p.b, midi: p.midi, soft: weak });
      }
    }
    // 앞뒤로 붙은 같은 음 사이의 아주 짧은 잡음 조각 제거
    const out = segs.filter((s, i) => { const near = segs[i - 1] && s.a - segs[i - 1].b < 3 || segs[i + 1] && segs[i + 1].a - s.b < 3; return s.b - s.a >= (near ? 6 : 8); })
      .map(s => ({ t: tr.t0 + s.a * tr.dt, end: tr.t0 + s.b * tr.dt, midi: s.midi,
        // 살짝만 꺼진 자리: 허밍으로 같은 음을 다시 냈을 수 있다. 잇달아 출렁이면 떨림이니 버린다
        soft: s.soft.filter(([i], k, a) => !a.some(([j], n) => n !== k && Math.abs(j - i) * tr.dt < 0.24)).map(([i]) => tr.t0 + i * tr.dt) }));
    out.forEach(s => { const a = Math.round((s.t - tr.t0) / tr.dt), b = Math.round((s.end - tr.t0) / tr.dt), c = Math.round((b - a) * 0.2); s.f = +(median(m.slice(a + c, Math.max(a + c + 1, b - c))) - off).toFixed(2); });
    inTune(out);
    out.off = off; // 부른 사람의 기준음 (반음 단위)
    return out;
  }

  // 두 음의 한가운데쯤으로 불러 헷갈리는 음은 그 노래의 조에 있는 쪽으로 본다. 또렷이 부른 임시표는 건드리지 않는다
  function inTune(segs) {
    if (segs.length < 6) return;
    const SC = [0, 2, 4, 5, 7, 9, 11], has = (k, m) => SC.includes(((m - k) % 12 + 12) % 12), w = s => Math.min(0.6, s.end - s.t);
    const fit = Array.from({ length: 12 }, (_, k) => { let c = 0, n = 0; for (const s of segs) { let d = 9; for (let q = Math.floor(s.f) - 1; q <= s.f + 2; q++) if (has(k, q)) d = Math.min(d, Math.abs(s.f - q)); c += w(s) * Math.min(1, d) ** 2; n += w(s); } return [c / n, k]; }).sort((a, b) => a[0] - b[0]);
    // 점수가 비슷한 조가 여럿이면 모두에서 벗어난 음만 고친다
    const keys = fit.filter(x => x[0] < fit[0][0] + 0.015).map(x => x[1]);
    if (keys.length > 4) return;
    for (const s of segs) {
      if (s.midi !== Math.round(s.f) || keys.some(k => has(k, s.midi))) continue;
      const q = s.f > s.midi ? s.midi + 1 : s.midi - 1;
      if (Math.abs(s.f - s.midi) > 0.3 && keys.every(k => has(k, q))) s.midi = q;
    }
  }

  // 박자 격자에서 벗어난 정도가 가장 작은 밀림(초)을 찾는다
  function bestShift(segs, unit, from, to, prefer) {
    let best = [1e9, 0];
    for (let s = from; s <= to + 1e-9; s += 0.005) {
      let c = 0, w = 0;
      for (const g of segs) { const u = (g.t - s) / unit, k = Math.min(0.5, g.end - g.t); c += k * Math.abs(u - Math.round(u)); w += k; }
      c = c / w + 0.12 * Math.abs(s - prefer) / unit;
      if (c < best[0]) best = [c, s];
    }
    return { cost: best[0], shift: best[1] };
  }
  // 녹음 파일용 빠르기 추정
  function guessTempo(segs) {
    if (segs.length < 4) return 90;
    let best = [9, 90];
    for (let bpm = 60; bpm <= 150; bpm++) {
      const u = 30 / bpm, r = bestShift(segs, u, segs[0].t - u / 2, segs[0].t + u / 2, segs[0].t);
      let onb = 0, w = 0; for (const g of segs) { const q = (g.t - r.shift) / (2 * u), k = g.end - g.t; onb += k * Math.abs(q - Math.round(q)); w += k; }
      const c = r.cost + 0.5 * onb / w + 0.18 * Math.abs(Math.log2(bpm / 95));
      if (c < best[0]) best = [c, bpm];
    }
    return best[1];
  }

  const METERS = { '4/4': { bar: 16, beat: 4, n: 4 }, '3/4': { bar: 12, beat: 4, n: 3 }, '2/4': { bar: 8, beat: 4, n: 2 }, '6/8': { bar: 12, beat: 6, n: 2 } };

  /* 부른 사람의 박을 따라간다. 늦게 들어오거나 조금씩 빨라지고 느려져도, 음마다 그때그때의 밀림(초)을 구한다.
     빠르기를 여러 값으로 놓고, 밀림이 갑자기 바뀌지 않으면서 음이 박자 격자에 가장 잘 앉는 길을 고른다. */
  function follow(segs, gs, bs, free) {
    const D = 0.0125, t0 = segs[0].t, w = segs.map(s => 0.12 + Math.min(0.5, s.end - s.t)), sum = w.reduce((a, b) => a + b, 0);
    const lo = free ? t0 - gs / 2 : -0.05, hi = free ? t0 + gs / 2 : Math.min(0.62, bs * 0.8), like = free ? t0 : 0.12, pad = Math.ceil(gs / D), S = Math.ceil((hi - lo) / D) + 1 + 2 * pad;
    const off = x => Math.abs(x - Math.round(x)); let best = null;
    const ks = segs.length < 6 ? [1] : Array.from({ length: 17 }, (_, i) => 1 + (i - 8) * 0.01);
    for (const k of ks) {
      const g = gs * k, b = bs * k, at = j => lo + (j - pad) * D, miss = (s, j) => { const u = s.t - at(j); return off(u / g) + 0.7 * off(u / b); };
      let cost = new Float32Array(S), back = [];
      for (let j = 0; j < S; j++) { const d = at(j); cost[j] = d < lo - 1e-9 || d > hi + 1e-9 ? 1e6 : 0.38 * sum * Math.abs(d - like) + w[0] * miss(segs[0], j); }
      for (let i = 1; i < segs.length; i++) {
        const dt = Math.max(0.1, segs[i].t - segs[i - 1].t), R = Math.max(1, Math.floor(0.06 * dt / D)), nx = new Float32Array(S), bk = new Int16Array(S);
        for (let j = 0; j < S; j++) {
          let v = 1e9, q = j; for (let r = -R; r <= R; r++) { const c = cost[j + r] + 0.9 * Math.abs(r) * D / gs; if (c < v) { v = c; q = j + r; } }
          nx[j] = v + w[i] * miss(segs[i], j); bk[j] = q;
        }
        cost = nx; back.push(bk);
      }
      let j = 0; for (let x = 1; x < S; x++) if (cost[x] < cost[j]) j = x;
      const c = cost[j] / sum + 1.1 * Math.abs(k - 1); if (best && c >= best.c) continue;
      const sh = [at(j)]; for (let i = back.length - 1; i >= 0; i--) { j = back[i][j]; sh.unshift(at(j)); }
      best = { c, k, sh };
    }
    return best;
  }

  // 초 단위 조각 → 16분음표 단위 음표. free면 첫 음을 첫 박으로 본다
  function quantize(segs, o) {
    if (!segs.length) return [];
    const M = METERS[o.meter], g = o.grid, path = follow(segs, 60 / o.bpm / M.beat * g, 60 / o.bpm, !!o.free), unit = 60 / o.bpm / M.beat * path.k, gs = unit * g;
    segs = segs.map((s, i) => ({ ...s, sh: path.sh[i] }));
    // 살짝 꺼진 자리가 박에 맞아떨어지면 새 음으로 나눈다
    const bs = unit * M.beat;
    segs = segs.flatMap(s => { const o = [], sh = s.sh; let t = s.t; for (const c of s.soft || []) { const b = (c - sh) / bs; if (Math.abs(b - Math.round(b)) * bs < Math.min(0.1, bs * 0.2) && c - t > gs * 0.6 && s.end - c > gs * 0.6) { o.push({ t, end: c, midi: s.midi, sh }); t = c; } } o.push({ t, end: s.end, midi: s.midi, sh }); return o; });
    let on = segs.map(s => ({ q: Math.round((s.t - s.sh) / gs), t: s.t, e: (s.end - s.sh) / gs, len: (s.end - s.t) / gs, midi: s.midi }));
    for (let i = 1; i < on.length; i++) {
      const p = on[i - 1], c = on[i];
      if (c.q > p.q) continue;
      // 한 칸에 둘이 겹치면: 짧은 꾸밈음은 버리고, 아니면 다음 칸으로
      if (p.len < 0.55 && c.len >= p.len) { c.q = p.q; c.t = p.t; on.splice(i - 1, 1); i--; }
      else if (c.len < 0.55) { p.e = Math.max(p.e, c.e); on.splice(i, 1); i--; }
      else c.q = p.q + 1;
    }
    let first = on[0].q; const barG = M.bar / g, notes = []; let moved = 0;
    if (first < 0) { const k = Math.ceil(-first / barG) * barG; on.forEach(x => { x.q += k; x.e += k; }); first += k; moved = k; }
    const cut = Math.floor(first / barG) * barG; on.forEach(x => { x.q -= cut; x.e -= cut; });
    // 녹음과 함께 들을 때 쓸, 부른 사람의 실제 빠르기와 악보 맨 앞의 시각
    let n = on.length, mq = 0, mt = 0, a = 0, b = 0; on.forEach(x => { mq += x.q / n; mt += x.t / n; }); on.forEach(x => { a += (x.q - mq) * (x.t - mt); b += (x.q - mq) ** 2; });
    const real = n > 5 && b ? Math.max(gs * 0.93, Math.min(gs * 1.07, a / b)) : gs;
    notes.u = real / g; notes.at = mt - mq * real;
    if (on[0].q > 0) notes.push({ m: null, d: on[0].q * g, l: '' });
    const absorb = Math.max(1, Math.round((M.beat / 2) / g));
    on.forEach((x, i) => {
      const nx = on[i + 1], end = Math.max(x.q + 1, Math.round(x.e));
      if (!nx) { notes.push({ m: x.midi, d: (end - x.q) * g, l: '' }); return; }
      const gap = nx.q - end;
      if (gap <= absorb) notes.push({ m: x.midi, d: (nx.q - x.q) * g, l: '' });
      else { notes.push({ m: x.midi, d: (end - x.q) * g, l: '' }); notes.push({ m: null, d: gap * g, l: '' }); }
    });
    return notes;
  }

  // 조성 추정 → 올림표 수(-6..6)
  function keyOf(notes) {
    const h = new Array(12).fill(0); let last = null;
    notes.forEach(n => { if (n.m != null) { h[n.m % 12] += Math.min(8, n.d); last = n.m % 12; } });
    if (last == null) return 0;
    const maj = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], min = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
    const cor = (p, k) => { const ah = h.reduce((a, b) => a + b) / 12, ap = p.reduce((a, b) => a + b) / 12; let s = 0, x = 0, y = 0; for (let i = 0; i < 12; i++) { const u = h[(i + k) % 12] - ah, v = p[i] - ap; s += u * v; x += u * u; y += v * v; } return s / Math.sqrt(x * y + 1e-9); };
    let best = [-9, 0];
    for (let k = 0; k < 12; k++) {
      const f = r => { const s = (r * 7) % 12; return s > 6 ? s - 12 : s; };
      const a = cor(maj, k) + (last === k ? 0.12 : 0), b = cor(min, k) - 0.04 + (last === k ? 0.12 : 0);
      if (a > best[0]) best = [a, f(k)];
      if (b > best[0]) best = [b, f((k + 3) % 12)];
    }
    return best[1];
  }

  root.Engine = { SR, WIN, TMAX, METERS, resample, yin, track, segment, guessTempo, quantize, keyOf };
})(typeof window === 'undefined' ? globalThis : window);
