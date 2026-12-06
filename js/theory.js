/* 화음 이론: 코드 기호 파싱 · 이조 · 보이싱 */
const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const QUALITY = {
  '': [0, 4, 7],
  'M': [0, 4, 7],
  'maj': [0, 4, 7],
  'M7': [0, 4, 7, 11],
  'maj7': [0, 4, 7, 11],
  'maj9': [0, 4, 7, 11, 14],
  'm': [0, 3, 7],
  'min': [0, 3, 7],
  'm7': [0, 3, 7, 10],
  'm9': [0, 3, 7, 10, 14],
  'm11': [0, 3, 7, 10, 14, 17],
  '7': [0, 4, 7, 10],
  '9': [0, 4, 7, 10, 14],
  '11': [0, 4, 7, 10, 14, 17],
  '13': [0, 4, 7, 10, 14, 21],
  '7sus4': [0, 5, 7, 10],
  '6': [0, 4, 7, 9],
  'm6': [0, 3, 7, 9],
  'add9': [0, 4, 7, 14],
  'sus2': [0, 2, 7],
  'sus4': [0, 5, 7],
  'sus': [0, 5, 7],
  'dim': [0, 3, 6],
  'dim7': [0, 3, 6, 9],
  'm7b5': [0, 3, 6, 10],
  'aug': [0, 4, 8],
  '5': [0, 7]
};

const ACC = { '#': 1, 'b': -1, '♯': 1, '♭': -1, '': 0 };

export function pcName(pc, useFlat) {
  const i = ((Math.round(pc) % 12) + 12) % 12;
  return (useFlat ? FLAT : SHARP)[i];
}

export function parseChord(sym) {
  const raw = String(sym || '').trim();
  const m = /^([A-Ga-g])([#b♯♭]?)([^/]*)(?:\/([A-Ga-g])([#b♯♭]?))?$/.exec(raw);
  if (!m) return { root: 0, quality: '', intervals: [0, 4, 7], bass: null, raw };
  const root = ((LETTER[m[1].toUpperCase()] + (ACC[m[2]] || 0)) % 12 + 12) % 12;
  const quality = (m[3] || '').trim();
  const intervals = QUALITY[quality] || QUALITY[quality.toLowerCase()] || [0, 4, 7];
  const bass = m[4] ? ((LETTER[m[4].toUpperCase()] + (ACC[m[5]] || 0)) % 12 + 12) % 12 : null;
  return { root, quality, intervals, bass, raw };
}

/** 이조된 코드 이름 (예: 'G/B' + 2 → 'A/C#') */
export function transposeChord(sym, semis = 0, useFlat = false) {
  const c = parseChord(sym);
  const rootName = pcName(c.root + semis, useFlat);
  const bassName = c.bass === null ? null : pcName(c.bass + semis, useFlat);
  return rootName + c.quality + (bassName ? '/' + bassName : '');
}

/** 이조된 조 이름 (예: 'Bb', 'F#m') */
export function transposeKey(key, semis = 0, useFlat = false) {
  const m = /^([A-G])([#b]?)(m?)$/.exec(String(key || 'C').trim());
  if (!m) return key;
  const pc = ((LETTER[m[1]] + (ACC[m[2]] || 0) + semis) % 12 + 12) % 12;
  return pcName(pc, useFlat) + (m[3] || '');
}

/** 조성에 어울리는 임시표 성향 */
export function prefersFlat(key) {
  return /b/.test(String(key || ''));
}

/** 실용적인 조 이름 — 이조 후 G#/Db 처럼 이론적인 조보다 실제 악보에 흔한 이름을 고른다 (G+1 → Ab) */
const FLAT_PCS = [1, 3, 6, 8, 10];
export function displayKey(key, semis = 0) {
  const m = /^([A-G])([#b]?)(m?)$/.exec(String(key || 'C').trim());
  if (!m) return key;
  const pc = ((LETTER[m[1]] + (ACC[m[2]] || 0) + semis) % 12 + 12) % 12;
  return pcName(pc, FLAT_PCS.includes(pc)) + (m[3] || '');
}

/** 코드 → 미디 노트 배열 (base 옥타브 기준) */
export function chordVoicing(sym, semis = 0, base = 48) {
  const c = parseChord(sym);
  const rootPc = ((c.root + semis) % 12 + 12) % 12;
  const rootMidi = base + ((rootPc - base) % 12 + 12) % 12;
  let notes = c.intervals.map((i) => rootMidi + i);
  if (c.bass !== null && c.bass !== c.root) {
    const bpc = ((c.bass + semis) % 12 + 12) % 12;
    const bassMidi = rootMidi - 12 + ((bpc - rootMidi + 24) % 12);
    notes = [bassMidi, ...notes];
  }
  const uniq = [];
  notes.forEach((n) => {
    if (!uniq.includes(n)) uniq.push(n);
  });
  return { notes: uniq, rootMidi, rootPc };
}

/** 베이스(저음) 노트 */
export function bassNote(sym, semis = 0) {
  const c = parseChord(sym);
  const pc = c.bass !== null ? c.bass : c.root;
  const t = ((pc + semis) % 12 + 12) % 12;
  return 36 + ((t - 36) % 12 + 12) % 12;
}

export function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}
