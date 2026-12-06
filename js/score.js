/* 악보 — 코드 리드시트(전 곡)와 자체 SVG 오선보(퍼블릭 도메인 멜로디 곡).
 *
 * 저작권 원칙: 실제 악보 이미지·주선율은 퍼블릭 도메인 곡(305·338·370·438·540장)에만
 * melody.js 의 멜로디 데이터로 오선보를 그린다. 나머지 곡은 코드 진행만 리드시트로 보여 주고,
 * 사용자가 직접 올린 악보 사진/PDF 를 붙여 볼 수 있게 한다.
 */
import { transposeChord, transposeKey } from './theory.js';
import { MELODIES } from './melody.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

/* ── 조표 ─────────────────────────────────────────────── */
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
const SHARP_COUNT = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: 7 };
const FLAT_COUNT = { 5: 1, 10: 2, 3: 3, 8: 4, 1: 5, 6: 6, 11: 7 };
const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** 'A' · 'Bb' · 'F#' 같은 조 이름 → {pc, flats: n, sharps: n, useFlats} */
export function keySignature(keyName) {
  const m = /^([A-G])([#b]?)/.exec(String(keyName || 'C').trim());
  const letter = m ? m[1] : 'C';
  const acc = m && m[2] === '#' ? 1 : m && m[2] === 'b' ? -1 : 0;
  const pc = ((LETTER_PC[letter] + acc) % 12 + 12) % 12;
  const explicitFlat = /b/.test(String(keyName || '')) || acc === -1;
  let flats = 0, sharps = 0, useFlats = explicitFlat;
  if (explicitFlat) {
    flats = FLAT_COUNT[pc] != null ? FLAT_COUNT[pc] : 0;
    useFlats = true;
  } else if (SHARP_COUNT[pc] != null) {
    sharps = SHARP_COUNT[pc];
    useFlats = false;
  } else {
    flats = FLAT_COUNT[pc] != null ? FLAT_COUNT[pc] : 0;
    useFlats = true;
  }
  return { pc, flats, sharps, useFlats };
}

function keyAlterations(keyName) {
  const sig = keySignature(keyName);
  const alt = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  if (sig.useFlats) FLAT_ORDER.slice(0, sig.flats).forEach((l) => { alt[l] = -1; });
  else SHARP_ORDER.slice(0, sig.sharps).forEach((l) => { alt[l] = 1; });
  return alt;
}

function spellMidi(midi, useFlats) {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  const name = (useFlats ? FLAT_NAMES : SHARP_NAMES)[pc];
  const letter = name[0];
  const acc = name[1] === '#' ? 1 : name[1] === 'b' ? -1 : 0;
  const octave = Math.floor(Math.round(midi) / 12) - 1;
  return { letter, acc, octave, step: LETTERS.indexOf(letter) + 7 * octave };
}

/* ── 코드 리드시트 데이터 ─────────────────────────────── */

/** 연주 엔진의 마디 배열 → 구간별 리드시트 (마디 index 는 engine.bars index 와 같다) */
export function leadSheetFromEngine(engine) {
  const groups = [];
  let cur = null;
  (engine.bars || []).forEach((bar, i) => {
    const label = bar.gap ? bar.gap.label : ((engine.sections[bar.section] || {}).name || '');
    const key = bar.gap ? `gap-${bar.gap.startBar}-${bar.gap.kind}` : `sec-${bar.section}`;
    if (!cur || cur.key !== key) {
      cur = { key, label, kind: bar.gap ? bar.gap.kind : 'section', bars: [] };
      groups.push(cur);
    }
    cur.bars.push({
      i,
      n: cur.bars.length + 1,
      startBeat: bar.startBeat,
      chords: (bar.chords || []).map((c) => ({ sym: c.sym, offset: c.startBeat - bar.startBeat }))
    });
  });
  return groups;
}

/** 곡 객체(찬송가 상세) → 구간별 리드시트 (전주·간주 없이 곡의 절/후렴만) */
export function leadSheetFromSong(song) {
  const meter = (song && song.meter) || 4;
  return ((song && song.sections) || []).map((sec, si) => {
    const prog = String(sec.prog || '').split('|').map((s) => s.trim()).filter(Boolean);
    return {
      key: 'sec-' + si,
      label: sec.name || (si + 1) + '절',
      kind: 'section',
      sectionIdx: si,
      bars: prog.map((barStr, bi) => {
        const syms = barStr.split(/\s+/).filter(Boolean);
        return {
          i: null,
          n: bi + 1,
          sectionIdx: si,
          barInSection: bi,
          startBeat: bi * meter,
          chords: syms.map((sym, k) => ({ sym, offset: k * (meter / syms.length) }))
        };
      })
    };
  });
}

const scoreState = new Map(); // root → [현재 하이라이트 요소]

/** 리드시트 DOM 그리기 */
export function renderLeadSheet(el, groups, opts = {}) {
  const semis = opts.semis || 0;
  const flat = !!opts.flat;
  if (!el) return;
  el.innerHTML = '';
  groups.forEach((g) => {
    const sec = document.createElement('div');
    sec.className = 'ls-group' + (g.kind === 'intro' || g.kind === 'interlude' ? ' ls-gap' : '');
    const head = document.createElement('div');
    head.className = 'ls-head';
    head.innerHTML = `<b>${esc(g.label)}</b><small>${g.bars.length}마디</small>`;
    const grid = document.createElement('div');
    grid.className = 'ls-grid';
    g.bars.forEach((bar) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ls-bar' + (opts.barClass ? ' ' + opts.barClass : '');
      if (bar.i != null) b.dataset.bar = bar.i;
      const names = bar.chords.map((c) => transposeChord(c.sym, semis, flat));
      b.innerHTML = `<span class="ls-chords">${names.map((n, k) => `<b${k ? ' class="alt"' : ''}>${esc(n)}</b>`).join('')}</span>`
        + `<small>${bar.n}</small>`;
      b.setAttribute('aria-label', `${g.label} ${bar.n}마디 ${names.join(' ')}${bar.i != null ? ' · 이 마디부터 재생' : ''}`);
      if (opts.onBar) {
        b.addEventListener('click', () => opts.onBar(bar, g));
      } else {
        b.disabled = true;
        b.classList.add('static');
      }
      grid.appendChild(b);
    });
    sec.appendChild(head);
    sec.appendChild(grid);
    el.appendChild(sec);
  });
  scoreState.set(el, []);
}

/** 재생 중 마디 하이라이트 (리드시트 + 오선보) */
export function highlightScore(root, barIndex, opts = {}) {
  if (!root) return;
  const prev = scoreState.get(root) || [];
  prev.forEach((e) => e.classList.remove('playing'));
  if (barIndex == null) { scoreState.set(root, []); return; }
  const next = [...root.querySelectorAll(`[data-bar="${barIndex}"]`)];
  next.forEach((e) => e.classList.add('playing'));
  scoreState.set(root, next);
  if (opts.scroll && next.length) {
    const el = next[0];
    try {
      const box = root.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.top < box.top || r.bottom > box.bottom) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (e) { /* noop */ }
  }
}

/* ── SVG 오선보 ───────────────────────────────────────── */
const STAFF_TOP = 40;
const GAP = 10;
const BAR_W = 170;
const SYS_H = 128;
const CLEF_S = 0.232;          // U+1D11E 윤곽(15~129 × 119~421)을 7칸 높이로
const CLEF_TX = 22 - 85 * CLEF_S;
const CLEF_TY = 70 - 315 * CLEF_S;

function lyrSyllables(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const out = [];
  words.forEach((w) => {
    const chars = Array.from(w);
    chars.forEach((c, i) => out.push({ s: c, first: i === 0 }));
  });
  return out;
}

/** 구간 멜로디 → 마디별 음표·코드·가사 */
function buildSectionBars(song, si, melodySection) {
  const meter = song.meter || 4;
  const sec = song.sections[si] || {};
  const prog = String(sec.prog || '').split('|').map((s) => s.trim()).filter(Boolean);
  const events = (melodySection || []).map(([b, d, m]) => ({ b: Number(b), d: Math.max(0.1, Number(d)), m: Number(m) }));
  const maxBeat = events.reduce((a, e) => Math.max(a, e.b + e.d), 0);
  const minBeat = events.reduce((a, e) => Math.min(a, e.b), 0);
  const totalBars = Math.max(prog.length, Math.ceil((maxBeat - 1e-6) / meter));
  const firstBar = Math.min(0, Math.floor((minBeat + 1e-6) / meter));
  const bars = [];
  for (let bi = firstBar; bi < totalBars; bi++) {
    const chords = [];
    if (bi >= 0 && prog[bi]) {
      const syms = prog[bi].split(/\s+/).filter(Boolean);
      syms.forEach((sym, k) => chords.push({ sym, offset: bi * meter + k * (meter / syms.length) }));
    }
    bars.push({ bi, notes: [], chords });
  }
  const pick = (beat) => {
    const bi = Math.floor(beat / meter);
    return bars.find((b) => b.bi === bi) || bars[bars.length - 1];
  };
  events.forEach((e) => {
    const bar = pick(e.b);
    if (bar) bar.notes.push({ beat: e.b, dur: e.d, midi: e.m, syl: null });
  });
  bars.forEach((b) => b.notes.sort((x, y) => x.beat - y.beat));

  /* 1절 가사(내장)를 음표 아래에 음절 단위로 붙인다 */
  const lines = (sec.lyr || []).slice();
  let cursor = 0;
  const lineRanges = [];
  lines.forEach((l, li) => {
    const len = Number(l.b) || meter * 2;
    const syl = lyrSyllables(l.t);
    const from = li === 0 ? cursor - meter : cursor;   // 첫 줄은 앞 박(픽업)도 함께
    const inRange = [];
    bars.forEach((b) => b.notes.forEach((n) => {
      if (n.beat >= from - 1e-6 && n.beat < cursor + len - 1e-6) inRange.push(n);
    }));
    inRange.sort((x, y) => x.beat - y.beat);
    if (syl.length && inRange.length >= syl.length) {
      if (syl.length === 1) {
        inRange[0].syl = syl[0].s;
      } else {
        const used = new Set();
        syl.forEach((s, i) => {
          let idx = Math.round(i * (inRange.length - 1) / (syl.length - 1));
          while (used.has(idx) && idx < inRange.length - 1) idx++;
          used.add(idx);
          inRange[idx].syl = s.s;
        });
      }
    } else {
      lineRanges.push({ start: cursor, text: l.t });
    }
    cursor += len;
  });
  return { bars, lineRanges, meter };
}

/**
 * 오선보 그리기.
 * @param {HTMLElement} el
 * @param {{song:object, melodyId?:string, semis?:number, flat?:boolean, engine?:object, compact?:boolean}} opts
 */
export function renderStaff(el, opts = {}) {
  const song = opts.song;
  const mel = MELODIES[opts.melodyId || (song && (song.melodyId || song.id))];
  if (!el) return false;
  if (!song || !mel || !(song.sections || []).length) { el.innerHTML = ''; return false; }
  const semis = opts.semis || 0;
  const flat = !!opts.flat;
  const keyName = opts.keyName || transposeKey(song.key, semis, flat);
  const sig = keySignature(keyName);
  const useFlats = sig.useFlats;
  const alt = keyAlterations(keyName);
  const meter = song.meter || 4;
  const compact = !!opts.compact;
  const barsPerSystem = compact ? 2 : 4;
  /* 박자표: 6/8 곡은 한 마디 6칸(8분음표 단위), 그 밖은 4분음표 단위 */
  const hm = /^(\d+)\/(\d+)$/.exec(String(song.hymnMeter || ''));
  const den = meter === 6 && hm && Number(hm[2]) === 8 ? 8 : 4;
  const num = meter;
  const unit = den === 8 ? 0.5 : 1;   // 한 칸 = 몇 개의 4분음표

  /* 구간별 마디 만들기 */
  const sections = (song.sections || []).map((sec, si) => buildSectionBars(song, si, (mel.sections || [])[si]));
  let padL = 40 + (sig.flats + sig.sharps) * 9 + 24;
  const widthOf = (n) => padL + n * BAR_W + 14;

  let svg = '';
  let y = 0;
  let first = true;
  sections.forEach((sec, si) => {
    const engineSec = opts.engine && opts.engine.sections ? opts.engine.sections[si] : null;
    for (let start = 0; start < sec.bars.length; start += barsPerSystem) {
      const chunk = sec.bars.slice(start, start + barsPerSystem);
      const w = widthOf(chunk.length);
      svg += `<g class="staff-sys" transform="translate(0 ${y})">`;
      /* 마디 하이라이트 자리 */
      chunk.forEach((bar, bi) => {
        const engBar = engineSec && bar.bi >= 0 ? engineSec.startBar + bar.bi : null;
        svg += `<rect class="bar-hl"${engBar != null ? ` data-bar="${engBar}"` : ''} x="${padL + bi * BAR_W}" y="${STAFF_TOP - 6}" width="${BAR_W}" height="${GAP * 4 + 12}" rx="4"></rect>`;
      });
      /* 오선 5줄 */
      for (let l = 0; l < 5; l++) {
        svg += `<line class="staff-line" x1="${padL}" y1="${STAFF_TOP + l * GAP}" x2="${padL + chunk.length * BAR_W}" y2="${STAFF_TOP + l * GAP}"></line>`;
      }
      /* 마디선 */
      for (let b = 0; b <= chunk.length; b++) {
        const x = padL + b * BAR_W;
        const thick = b === chunk.length && start + chunk.length >= sec.bars.length;
        svg += `<line class="staff-bar${thick ? ' end' : ''}" x1="${x}" y1="${STAFF_TOP}" x2="${x}" y2="${STAFF_TOP + GAP * 4}"></line>`;
      }
      /* 높은음자리표 */
      svg += `<g class="staff-clef" transform="translate(${CLEF_TX} ${CLEF_TY}) scale(${CLEF_S})">${CLEF_PATH}</g>`;
      /* 조표 */
      let kx = 40;
      if (useFlats) {
        FLAT_ORDER.slice(0, sig.flats).forEach((l) => {
          svg += `<text class="staff-acc" x="${kx}" y="${FLAT_Y[l]}" text-anchor="middle">♭</text>`;
          kx += 9.5;
        });
      } else {
        SHARP_ORDER.slice(0, sig.sharps).forEach((l) => {
          svg += `<text class="staff-acc" x="${kx}" y="${SHARP_Y[l]}" text-anchor="middle">♯</text>`;
          kx += 9.5;
        });
      }
      /* 박자표 (첫 줄만) */
      if (first) {
        const tx = kx + 10;
        svg += `<text class="staff-time" x="${tx}" y="${STAFF_TOP + 17}" text-anchor="middle">${num}</text>`;
        svg += `<text class="staff-time" x="${tx}" y="${STAFF_TOP + 37}" text-anchor="middle">${den}</text>`;
      }
      /* 코드 기호 */
      chunk.forEach((bar, bi) => {
        bar.chords.forEach((c) => {
          const x = padL + bi * BAR_W + 8 + (c.offset - bar.bi * meter) / meter * (BAR_W - 20);
          svg += `<text class="staff-chord" x="${x}" y="24">${esc(transposeChord(c.sym, semis, useFlats))}</text>`;
        });
      });
      /* 음표 */
      const barAlt = {};
      const lyrics = [];
      chunk.forEach((bar, bi) => {
        bar.notes.forEach((n) => {
          const midi = n.midi + semis;
          const sp = spellMidi(midi, useFlats);
          const yNote = STAFF_TOP + GAP * 4 - (sp.step - 30) * (GAP / 2);
          const xNote = padL + bi * BAR_W + 10 + ((n.beat - bar.bi * meter) / meter) * (BAR_W - 22);
          /* 덧줄 */
          const ledger = [];
          if (sp.step < 30) {
            for (let s = 30 - 2; s >= sp.step; s -= 2) ledger.push(STAFF_TOP + GAP * 4 - (s - 30) * (GAP / 2));
          } else if (sp.step > 38) {
            for (let s = 38 + 2; s <= sp.step; s += 2) ledger.push(STAFF_TOP + GAP * 4 - (s - 30) * (GAP / 2));
          }
          ledger.forEach((ly) => {
            svg += `<line class="staff-ledger" x1="${xNote - 9}" y1="${ly}" x2="${xNote + 9}" y2="${ly}"></line>`;
          });
          /* 임시표 */
          const k = sp.letter + sp.octave;
          const base = barAlt[k] != null ? barAlt[k] : alt[sp.letter];
          if (sp.acc !== base) {
            const glyph = sp.acc === 0 ? '♮' : sp.acc > 0 ? '♯' : '♭';
            svg += `<text class="staff-acc note-acc" x="${xNote - 12}" y="${yNote + 4}" text-anchor="middle">${glyph}</text>`;
            barAlt[k] = sp.acc;
          }
          svg += noteGlyph(xNote, yNote, n.dur * unit, sp.step > 34);
          if (n.syl) lyrics.push({ x: xNote, s: n.syl });
        });
      });
      /* 가사 */
      lyrics.forEach((l) => {
        svg += `<text class="staff-lyric" x="${l.x}" y="${STAFF_TOP + GAP * 4 + 24}" text-anchor="middle">${esc(l.s)}</text>`;
      });
      sec.lineRanges.filter((r) => r.start >= (chunk[0].bi) * meter && r.start < (chunk[chunk.length - 1].bi + 1) * meter).forEach((r, i) => {
        const bi = Math.floor(r.start / meter) - chunk[0].bi;
        const x = padL + Math.max(0, bi) * BAR_W + 8;
        const span = Math.min(BAR_W * chunk.length - (x - padL) - 8, BAR_W * 2 - 20);
        const est = Array.from(r.text).length * 10.5;
        const fit = est > span ? ` textLength="${span}" lengthAdjust="spacingAndGlyphs"` : '';
        svg += `<text class="staff-lyric line" x="${x}" y="${STAFF_TOP + GAP * 4 + 24 + i * 13}"${fit}>${esc(r.text)}</text>`;
      });
      /* 구간 이름 */
      if (start === 0) {
        svg += `<text class="staff-sec" x="2" y="13">${esc((song.sections[si] || {}).name || '')}</text>`;
      }
      svg += '</g>';
      y += SYS_H;
      first = false;
    }
  });

  const width = Math.max(...sections.map((s) => widthOf(Math.min(barsPerSystem, s.bars.length || barsPerSystem))), widthOf(barsPerSystem));
  const height = Math.max(SYS_H, y);
  el.innerHTML = `<svg class="staff-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(song.title)} 오선보 (${esc(keyName)}조)">${svg}</svg>`;
  if (!scoreState.has(el)) scoreState.set(el, []);
  return true;
}

/* 음표 머리·기둥·꼬리 */
function noteGlyph(x, y, dur, stemDown) {
  const d = Number(dur) || 1;
  const open = d >= 1.75;
  const whole = d >= 3.75;
  const flags = d < 0.42 ? 2 : d < 0.8 ? 1 : 0;
  const dotted = !whole && durDot(d);
  const rx = 5.6, ry = 4.1;
  let out = '';
  if (stemDown) {
    const sx = x - rx + 0.9;
    if (!whole) out += `<line class="note-stem" x1="${sx}" y1="${y}" x2="${sx}" y2="${y + 27}"></line>`;
    out += `<ellipse class="note-head${open ? ' open' : ''}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(-20 ${x} ${y})"></ellipse>`;
    for (let f = 0; f < flags; f++) {
      out += `<path class="note-flag" d="M ${sx} ${y + 27 - f * 6} q 9 3 8 12 q -2 -6 -8 -7 z"></path>`;
    }
  } else {
    const sx = x + rx - 0.9;
    if (!whole) out += `<line class="note-stem" x1="${sx}" y1="${y}" x2="${sx}" y2="${y - 27}"></line>`;
    out += `<ellipse class="note-head${open ? ' open' : ''}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(-20 ${x} ${y})"></ellipse>`;
    for (let f = 0; f < flags; f++) {
      out += `<path class="note-flag" d="M ${sx} ${y - 27 + f * 6} q 9 -3 8 -12 q -2 6 -8 7 z"></path>`;
    }
  }
  if (dotted) out += `<circle class="note-dot" cx="${x + rx + 4}" cy="${y - (stemDown ? 0 : 0)}" r="1.6"></circle>`;
  return out;
}

function durDot(d) {
  const targets = [0.75, 1.5, 3, 6];
  return targets.some((t) => Math.abs(d - t) < 0.18);
}

const SHARP_Y = { F: 40, C: 55, G: 32, D: 50, A: 65, E: 45, B: 60 };
const FLAT_Y = { B: 60, E: 45, A: 65, D: 50, G: 70, C: 55, F: 75 };

/* U+1D11E 높은음자리표 윤곽 (Unicode 공개 아웃라인) */
const CLEF_PATH = '<path class="clef-path" d="M57.9375 421.875 Q50.3438 421.875 44.7188 418.2188 Q39.0938 414.5625 36.2812 407.6719 Q33.4688 400.7812 33.4688 393.75 Q33.4688 387.2812 35.7188 381.7969 Q37.9688 376.3125 42.75 373.2188 Q47.5312 370.125 53.7188 370.125 Q59.625 370.4062 63.8438 372.5156 Q68.0625 374.625 70.7344 378.7031 Q73.4062 382.7812 73.4062 389.8125 Q73.4062 397.125 70.7344 401.2031 Q68.0625 405.2812 64.2656 407.3906 Q60.4688 409.5 54.8438 409.5 Q52.0312 409.5 50.0625 408.6562 Q48.0938 407.8125 45.8438 405.5625 Q46.9688 409.7812 50.2031 412.1719 Q53.4375 414.5625 57.9375 414.5625 Q65.3906 414.5625 71.0859 409.6406 Q76.7812 404.7188 80.3672 391.5 Q83.9531 378.2812 84.7969 360 L81 360 Q60.1875 360 46.4062 355.7812 Q32.625 351.5625 24.1875 339.4688 Q15.75 327.375 15.75 309.9375 Q15.75 296.4375 20.8125 279 Q27 264.375 36.2812 252 Q45.5625 239.625 59.625 226.6875 L67.9219 217.9688 L64.125 204.1875 Q57.9375 182.25 55.9688 172.9688 Q54 163.6875 54 157.5 Q54 149.625 56.5312 139.2188 Q59.0625 128.8125 66.9375 124.0312 Q74.8125 119.25 80.4375 119.25 Q87.1875 119.25 93.6562 125.1562 Q100.125 131.0625 103.2188 142.5938 Q106.3125 154.125 106.3125 165.375 Q106.3125 174.375 104.625 184.7812 Q102.9375 195.1875 98.0156 205.0312 Q93.0938 214.875 85.7812 223.3125 L83.5312 225.9844 Q86.0625 241.1719 88.875 258.75 L90.8438 272.9531 L95.0625 272.8125 Q105.1875 272.8125 113.3438 277.6641 Q121.5 282.5156 125.4375 292.0078 Q129.375 301.5 129.375 314.4375 Q129.375 327.9375 126.2812 336.5156 Q123.1875 345.0938 115.6641 351 Q108.1406 356.9062 96.0469 358.875 Q94.9219 378.8438 90.2812 394.1719 Q85.6406 409.5 77.4141 415.6875 Q69.1875 421.875 57.9375 421.875 ZM80.4375 344.8125 L84.9375 344.6719 L84.9375 336.0938 Q84.9375 327.2344 84.0234 316.3359 Q83.1094 305.4375 80.8594 288.8438 Q77.3438 290.25 74.25 293.4141 Q71.1562 296.5781 69.3281 300.5859 Q67.5 304.5938 67.5 307.9688 Q67.5 317.5312 69.6094 323.5781 Q71.7188 329.625 77.625 335.25 L73.125 336.9375 Q67.2188 333.8438 63.7031 330.0469 Q60.1875 326.25 58.5 320.7656 Q56.8125 315.2812 56.8125 306.5625 Q56.8125 300.0938 59.5547 293.625 Q62.2969 287.1562 66.9375 282.375 Q71.5781 277.5938 78.8906 275.2031 L77.0625 264.375 Q74.5312 249.0469 72.7031 239.4844 Q63.2812 251.0156 56.8125 260.1562 Q52.3125 267.1875 48.6562 275.625 Q45 284.0625 43.875 292.2188 Q42.75 300.375 42.75 308.8125 Q42.75 318.9375 46.9688 328.5 Q51.1875 338.0625 60.1875 341.4375 Q69.1875 344.8125 80.4375 344.8125 ZM96.1875 343.125 Q103.5 340.5938 106.875 336.2344 Q110.25 331.875 111.6562 326.4609 Q113.0625 321.0469 113.0625 314.4375 Q113.0625 307.125 111.0938 300.375 Q109.125 293.625 104.7656 290.25 Q100.4062 286.875 92.8125 286.875 L92.5312 286.875 Q94.5 302.4844 95.3438 313.9453 Q96.1875 325.4062 96.1875 334.6875 L96.1875 343.125 ZM79.4531 206.4375 Q86.9062 198.9844 90.7031 192.9375 Q94.5 186.8906 96.75 179.3672 Q99 171.8438 99 165.375 Q99 157.5 97.5938 152.4375 Q96.1875 147.375 92.8125 143.1562 Q89.4375 138.9375 84.9375 138.9375 Q81.5625 139.2188 78.1875 141.6094 Q74.8125 144 73.2656 147.7969 Q71.7188 151.5938 71.7188 154.9688 Q71.7188 159.4688 72.5625 169.7344 Q73.4062 180 77.625 198.5625 L79.4531 206.4375 Z"></path>';
