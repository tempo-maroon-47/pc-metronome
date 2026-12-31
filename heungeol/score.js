/* 음표 목록 → ABC 악보, MusicXML, MIDI, ZIP, PDF, 가사 배치
   음표 하나: {m: 미디 음높이 또는 null(쉼표), d: 길이(16분음표 단위), l: 가사, s: 앞에 띄어쓰기} */
(function (root) {
  const M = root.Engine.METERS, L = 'CDEFGAB', PC = [0, 2, 4, 5, 7, 9, 11];
  const sig = k => { const a = [0, 0, 0, 0, 0, 0, 0]; const o = [3, 0, 4, 1, 5, 2, 6]; for (let i = 0; i < Math.abs(k); i++) a[k > 0 ? o[i] : o[6 - i]] = Math.sign(k); return a; };
  const KEYS = { '-6': 'Gb', '-5': 'Db', '-4': 'Ab', '-3': 'Eb', '-2': 'Bb', '-1': 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#' };

  function spell(m, key) {
    const s = sig(key), pc = m % 12, hit = (i, a) => (PC[i] + a + 12) % 12 === pc;
    let step = -1, alt = 0;
    for (let i = 0; i < 7; i++) if (hit(i, s[i])) { step = i; alt = s[i]; break; }
    if (step < 0) for (const a of [0, key >= 0 ? 1 : -1]) { for (let i = 0; i < 7; i++) if (hit(i, a)) { step = i; alt = a; break; } if (step >= 0) break; }
    return { step, alt, oct: Math.floor((m - alt) / 12) - 1 };
  }

  /* 악기: 이름, 적는 음과 나는 음의 차이(반음), 적는 음역. 곡은 늘 실제로 나는 높이로 간직하고 보일 때만 옮긴다 */
  const INST = {
    clarinet: { name: 'B♭ 클라리넷', up: 2, lo: 52, hi: 91, high: true }, alto: { name: '알토 색소폰', up: 9, lo: 58, hi: 90 }, tenor: { name: '테너 색소폰', up: 14, lo: 58, hi: 90 },
    soprano: { name: '소프라노 색소폰', up: 2, lo: 58, hi: 90, high: true }, trumpet: { name: '트럼펫', up: 2, lo: 54, hi: 86 }, flute: { name: '플루트', up: 0, lo: 60, hi: 98, high: true }
  };
  const upOf = song => INST[song.inst] ? INST[song.inst].up : 0;
  const keyBy = (k, d) => { if (!d) return k; k += 7 * d; while (k > 6) k -= 12; while (k < -5) k += 12; return k; };
  function written(song) {
    const I = INST[song.inst]; if (!I) return song;
    const ms = song.notes.filter(n => n.m != null).map(n => n.m + I.up), out = o => ms.filter(m => m + o < I.lo || m + o > I.hi).length;
    const oct = [0, 12, -12, 24, -24].reduce((b, o) => out(o) < out(b) ? o : b, 0), d = I.up + oct; // 음역을 벗어나면 옥타브를 옮겨 적는다
    return { ...song, inst: '', part: I.name, oct, by: d, key: d ? keyBy(song.key, d) : song.key, notes: song.notes.map(n => n.m == null ? n : { ...n, m: n.m + d }), ch: Object.fromEntries(Object.entries(song.ch || {}).map(([a, [r, k]]) => [a, [((r + d) % 12 + 12) % 12, k]])) };
  }

  // 마디선과 박 경계에 맞춰 음표를 그릴 수 있는 조각으로 나눈다
  function pieces(song) {
    const mt = M[song.meter], bars = [[]]; let p = 0;
    const put = (i, v, first, last) => { bars[bars.length - 1].push({ i, v, p, first, last }); p += v; if (p >= mt.bar) { p = 0; bars.push([]); } };
    const step = (r, rest) => {
      const room = mt.bar - p, b = mt.beat, off = p % b, big = x => [16, 12, 8, 6, 4, 3, 2, 1].find(v => v <= x);
      r = Math.min(r, room);
      if (off === 0) {
        if (b === 6) return r >= 12 ? 12 : r >= 6 ? 6 : big(r);
        if (rest && r < room && r > 4) return p % 8 === 0 && r >= 8 ? 8 : 4;
        return r === room ? (room === 12 && !rest ? 12 : big(room)) : big(r);
      }
      if (!rest && b === 4 && off === 2 && r === 4 && p % 8 !== 6) return 4;
      return big(Math.min(r, b - off));
    };
    song.notes.forEach((n, i) => { let r = n.d, first = true; while (r > 0) { const v = step(r, n.m == null); r -= v; put(i, v, first, r === 0); first = false; } });
    if (p > 0) { let r = mt.bar - p; while (r > 0) { const v = step(r, true); r -= v; put(-1, v, true, true); } }
    if (!bars[bars.length - 1].length) bars.pop();
    return bars;
  }
  const lowVoice = song => { if (song.part) return false; const a = song.notes.filter(n => n.m != null).map(n => n.m).sort((x, y) => x - y); return a.length > 0 && a[a.length >> 1] < 58; };

  const clean = s => String(s || '').replace(/[-_*~|\\%"\[\]\s]/g, '');
  // width: 오선 한 줄의 폭. 돌려주는 map은 악보 글자 위치 → 음표 번호
  function toABC(song, width) {
    song = written(song);
    const bars = pieces(song), mt = M[song.meter], low = lowVoice(song), s = sig(song.key), map = [], marks = root.Band.labels(song), sym = new Map(marks.map(c => [c.at, c.name]));
    let out = `X:1\n%%stretchlast 0.6\n%%vocalfont "Apple SD Gothic Neo, Noto Sans KR, Malgun Gothic, sans-serif" 16\n%%staffsep 58\n%%gchordfont "IBM Plex Sans KR, Apple SD Gothic Neo, sans-serif" 13\nL:1/16\nM:${song.meter}\nQ:${mt.beat === 6 ? '3/8' : '1/4'}=${song.bpm}\nK:${KEYS[song.key]} clef=treble${low ? '-8' : ''}\n`;
    const need = b => 24 + b.reduce((a, x) => a + 18 + Math.min(x.v, 8) * 2 + (x.i >= 0 && x.first && song.notes[x.i].l ? Math.max(0, song.notes[x.i].l.length - 1) * 12 : 0), 0);
    let room = width - 95 - Math.abs(song.key) * 9, used = 0, line = '', words = [];
    const flush = () => { if (!line) return; out += line + '\n' + (words.some(w => w !== '*') ? 'w: ' + words.join(' ') + '\n' : ''); line = ''; words = []; used = 0; room = width - 65 - Math.abs(song.key) * 9; };
    bars.forEach((b, bi) => {
      const w = need(b); if (used && used + w > room) flush(); used += w;
      const acc = {};
      b.forEach((x, k) => {
        if (k && x.p % mt.beat === 0) line += ' ';
        const at = out.length + line.length, n = song.notes[x.i], g = sym.get(bi * mt.bar + x.p); if (g) line += `"${g}"`;
        if (!n || n.m == null) { line += 'z' + x.v; if (x.i >= 0) map.push([at, x.i]); line += ' '; return; }
        const q = spell(n.m + (low ? 12 : 0), song.key), id = q.step + '/' + q.oct, cur = acc[id] ?? s[q.step];
        if (x.first && cur !== q.alt) { line += q.alt === 1 ? '^' : q.alt === -1 ? '_' : '='; acc[id] = q.alt; }
        line += (q.oct >= 5 ? L[q.step].toLowerCase() + "'".repeat(q.oct - 5) : L[q.step] + ','.repeat(4 - q.oct)) + x.v + (x.last ? '' : '-');
        map.push([at, x.i]); words.push(x.first && clean(n.l) || '*');
      });
      line += bi === bars.length - 1 ? ' |]' : ' |';
    });
    flush();
    return { abc: out, map, marks };
  }

  const esc = s => String(s).replace(/[<>&"']/g, c => `&#${c.charCodeAt(0)};`);
  function toXML(song) {
    song = written(song); const by = song.by || 0, name = song.part || '노래';
    const bars = pieces(song), mt = M[song.meter], low = lowVoice(song), [bn, bt] = song.meter.split('/');
    const T = { 16: ['whole', 0], 12: ['half', 1], 8: ['half', 0], 6: ['quarter', 1], 4: ['quarter', 0], 3: ['eighth', 1], 2: ['eighth', 0], 1: ['16th', 0] };
    const sym = new Map(root.Band.labels(song).map(c => [c.at, c])), KX = { '': 'major', m: 'minor', 7: 'dominant', m7: 'minor-seventh', maj7: 'major-seventh', sus4: 'suspended-fourth', dim: 'diminished', x: 'none' };
    const harm = c => { if (!c) return ''; const st = c.name === 'N.C.' ? 'C' : c.name[0], al = { '#': 1, b: -1 }[c.kind === 'x' ? '' : c.name[1]]; return `<harmony><root><root-step>${st}</root-step>${al ? `<root-alter>${al}</root-alter>` : ''}</root><kind>${KX[c.kind]}</kind></harmony>`; };
    const body = bars.map((b, bi) => `<measure number="${bi + 1}">` + (bi ? '' : `<attributes><divisions>4</divisions><key><fifths>${song.key}</fifths></key><time><beats>${bn}</beats><beat-type>${bt}</beat-type></time><clef><sign>G</sign><line>2</line>${low ? '<clef-octave-change>-1</clef-octave-change>' : ''}</clef>${by ? `<transpose><diatonic>${-[0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6][Math.abs(by) % 12] * Math.sign(by) || 0}</diatonic><chromatic>${-(by % 12) || 0}</chromatic>${Math.trunc(by / 12) ? `<octave-change>${-Math.trunc(by / 12)}</octave-change>` : ''}</transpose>` : ''}</attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>${mt.beat === 6 ? '<beat-unit-dot/>' : ''}<per-minute>${song.bpm}</per-minute></metronome></direction-type><sound tempo="${song.bpm * mt.beat / 4}"/></direction>`) +
      b.map(x => {
        const h = harm(sym.get(bi * mt.bar + x.p)), n = song.notes[x.i], t = T[x.v], dur = `<duration>${x.v}</duration>`, ty = `<voice>1</voice><type>${t[0]}</type>${t[1] ? '<dot/>' : ''}`;
        if (!n || n.m == null) return `${h}<note><rest/>${dur}${ty}</note>`;
        const q = spell(n.m, song.key), tie = [x.first ? 0 : 'stop', x.last ? 0 : 'start'].filter(Boolean);
        return `${h}<note><pitch><step>${L[q.step]}</step>${q.alt ? `<alter>${q.alt}</alter>` : ''}<octave>${q.oct}</octave></pitch>${dur}${tie.map(y => `<tie type="${y}"/>`).join('')}${ty}${tie.length ? `<notations>${tie.map(y => `<tied type="${y}"/>`).join('')}</notations>` : ''}${x.first && n.l ? `<lyric number="1"><syllabic>single</syllabic><text>${esc(n.l)}</text></lyric>` : ''}</note>`;
      }).join('') + (bi === bars.length - 1 ? '<barline location="right"><bar-style>light-heavy</bar-style></barline>' : '') + '</measure>').join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="3.1"><work><work-title>${esc(song.title)}</work-title></work><part-list><score-part id="P1"><part-name>${name}</part-name></score-part></part-list><part id="P1">\n${body}\n</part></score-partwise>`;
  }

  const utf = s => [...new TextEncoder().encode(s)];
  function toMIDI(song) {
    const mt = M[song.meter], [bn, bt] = song.meter.split('/').map(Number), ev = [];
    const vl = n => { const a = [n & 127]; while (n >>= 7) a.unshift(n & 127 | 128); return a; };
    const meta = (t, d) => [255, t, ...vl(d.length), ...d], us = Math.round(60e6 / (song.bpm * mt.beat / 4));
    ev.push(0, ...meta(3, utf(song.title)), 0, ...meta(0x51, [us >> 16 & 255, us >> 8 & 255, us & 255]), 0, ...meta(0x58, [bn, Math.log2(bt), 24, 8]), 0, ...meta(0x59, [song.key & 255, 0]), 0, 0xC0, 0);
    let wait = 0;
    song.notes.forEach(n => {
      const d = n.d * 120; if (n.m == null) { wait += d; return; }
      if (n.l) { ev.push(...vl(wait), ...meta(5, utf(n.l))); wait = 0; }
      ev.push(...vl(wait), 0x90, n.m, 90, ...vl(d - 8), 0x80, n.m, 0); wait = 8;
    });
    ev.push(...vl(wait), 255, 0x2F, 0);
    const b4 = n => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255];
    // 둘째 트랙: 피아노 반주
    const two = [0, ...meta(3, utf('피아노 반주')), 0, 0xC1, 0], q = []; let at = 0;
    root.Band.accompany(song).forEach(e => { q.push([Math.round(e.t * 120), 1, e.m, Math.round(30 + e.v * 60)], [Math.round((e.t + e.d) * 120) - 4, 0, e.m, 0]); });
    q.sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach(([t, on, m, v]) => { two.push(...vl(t - at), on ? 0x91 : 0x81, m, v); at = t; }); two.push(0, 255, 0x2F, 0);
    return new Uint8Array([...utf('MThd'), 0, 0, 0, 6, 0, 1, 0, 2, 480 >> 8, 480 & 255, ...utf('MTrk'), ...b4(ev.length), ...ev, ...utf('MTrk'), ...b4(two.length), ...two]);
  }

  const cat = parts => { const o = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
  const bytes = s => new TextEncoder().encode(s);
  function zip(files) {
    const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n; });
    const crc = b => { let c = -1; for (const x of b) c = T[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0; };
    const parts = [], dir = []; let at = 0;
    for (const f of files) {
      const nm = bytes(f.name), h = new DataView(new ArrayBuffer(30)), c = crc(f.data), z = f.data.length;
      const common = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, c, true); v.setUint32(o + 14, z, true); v.setUint32(o + 18, z, true); v.setUint16(o + 22, nm.length, true); };
      h.setUint32(0, 0x04034b50, true); common(h, 4);
      const d = new DataView(new ArrayBuffer(46)); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); common(d, 6); d.setUint32(42, at, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data); dir.push(new Uint8Array(d.buffer), nm); at += 30 + nm.length + z;
    }
    const D = cat(dir), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, D.length, true); e.setUint32(16, at, true);
    return cat([...parts, D, new Uint8Array(e.buffer)]);
  }
  // 페이지마다 JPEG 한 장을 담은 A4 PDF
  function pdf(pages) {
    const parts = [bytes('%PDF-1.4\n')], pos = []; let at = parts[0].length;
    const push = b => { parts.push(b); at += b.length; }, obj = (i, s, d) => { pos[i] = at; push(bytes(`${i} 0 obj\n${s}`)); if (d) { push(bytes('\nstream\n')); push(d); push(bytes('\nendstream')); } push(bytes('\nendobj\n')); };
    obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
    pages.forEach((p, i) => {
      const a = 3 + i * 3, c = bytes('q 595 0 0 842 0 0 cm /I Do Q');
      obj(a, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${a + 1} 0 R/Resources<</XObject<</I ${a + 2} 0 R>>>>>>`);
      obj(a + 1, `<</Length ${c.length}>>`, c);
      obj(a + 2, `<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.data.length}>>`, p.data);
    });
    const x = at; push(bytes(`xref\n0 ${pos.length}\n0000000000 65535 f \n${pos.slice(1).map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${pos.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`));
    return cat(parts);
  }

  // 가사 글 → 줄별 글자 묶음. 한글은 한 글자씩, 영어·숫자는 단어째, '-'는 앞 글자를 끄는 음
  function syllables(text) {
    return text.split(/\n+/).map(line => {
      const out = []; let sp = false;
      for (const t of line.normalize('NFC').match(/[A-Za-zÀ-ɏ0-9'’]+|\s+|./gu) || []) {
        if (/^\s/.test(t)) sp = true;
        else if (/^[-_~]$/.test(t)) { out.push({ l: '', s: false }); }
        else if (/[\p{L}\p{N}]/u.test(t)) { out.push({ l: t, s: sp && out.length > 0 }); sp = false; }
      }
      return out;
    }).filter(a => a.length);
  }
  function setLyrics(notes, text) {
    const lines = syllables(text), ph = [[]];
    notes.forEach(n => { if (n.m == null) { if (ph[ph.length - 1].length) ph.push([]); } else ph[ph.length - 1].push(n); n.l = ''; n.s = false; });
    if (!ph[ph.length - 1].length) ph.pop();
    const put = (ns, sy) => ns.forEach((n, i) => { if (sy[i]) { n.l = sy[i].l; n.s = sy[i].s; } });
    // 쉼표로 나뉜 구절 수와 줄 수가 같고 넘치지 않으면 줄끼리 짝짓는다
    if (lines.length > 1 && lines.length === ph.length && lines.every((l, i) => l.length <= ph[i].length)) ph.forEach((p, i) => put(p, lines[i]));
    else put(ph.flat(), lines.flatMap(l => l.map((x, i) => i ? x : { ...x, s: true })));
    return { need: lines.flat().length, have: ph.flat().length };
  }
  function getLyrics(notes) {
    if (!notes.some(n => n.l)) return '';
    let t = ''; notes.forEach(n => { t += n.m == null ? '\n' : (n.s && t && !t.endsWith('\n') ? ' ' : '') + (n.l || '-'); });
    return t.replace(/\n+/g, '\n').replace(/-+(?=\n|$)/g, m => m).replace(/[-\n]+$/, '').trim();
  }
  root.Score = { INST, written, upOf, keyBy, KEYS, sig, spell, pieces, toABC, toXML, toMIDI, zip, pdf, bytes, syllables, setLyrics, getLyrics, lowVoice };
})(typeof window === 'undefined' ? globalThis : window);
