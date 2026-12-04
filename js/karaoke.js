/* 노래방 자막: 곡/파일 가사 → 줄별 타임라인 + 스윕 하이라이트 프롬프터 */

/** 곡 섹션의 lyr 데이터를 절대 박자 타임라인으로 변환 */
export function buildSongLines(song, timeline) {
  const out = [];
  (song.sections || []).forEach((sec, si) => {
    const t = timeline.sections[si];
    if (!t) return;
    let cursor = t.startBeat;
    (sec.lyr || []).forEach((l) => {
      const start = cursor + (l.r || 0);
      const dur = l.b || (song.meter || 4) * 2;
      out.push({ text: l.t, start, end: start + dur, section: t.name });
      cursor = start + dur;
    });
  });
  out.sort((a, b) => a.start - b.start);
  return out;
}

/** 붙여넣은 가사 줄들을 곡 전체(또는 구간)에 고르게 배치 */
export function autoLayoutLines(textLines, startBeat, endBeat, meter = 4) {
  const lines = String(textLines || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (!lines.length) return [];
  const total = Math.max(meter, endBeat - startBeat);
  const barCount = Math.round(total / meter);
  const perBars = Math.max(1, Math.floor(barCount / lines.length));
  const per = perBars * meter;
  const out = [];
  let cursor = startBeat;
  lines.forEach((t, i) => {
    let end = cursor + per;
    if (i === lines.length - 1) end = endBeat;
    out.push({ text: t, start: cursor, end });
    cursor = end;
  });
  return out;
}

/** 가사 텍스트 + 탭 싱크 지점(초/박) → 라인 배열 */
export function linesFromTaps(textLines, taps, endPos) {
  const lines = Array.isArray(textLines)
    ? textLines.map((s) => String(s).trim()).filter(Boolean)
    : String(textLines || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s.length > 0);
  const out = [];
  lines.forEach((t, i) => {
    if (taps[i] == null) return;
    const start = taps[i];
    const end = taps[i + 1] != null ? taps[i + 1] : Math.max(start + 2, endPos);
    out.push({ text: t, start, end, section: '' });
  });
  return out;
}

/** .lrc 자막 파싱 ([mm:ss.xx] 형식) */
export function parseLRC(text) {
  const out = [];
  String(text || '').split(/\r?\n/).forEach((raw) => {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    const body = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (!stamps.length || !body) return;
    stamps.forEach((m) => {
      const ms = m[3] ? Number('0.' + m[3]) : 0;
      out.push({ text: body, start: Number(m[1]) * 60 + Number(m[2]) + ms });
    });
  });
  out.sort((a, b) => a.start - b.start);
  out.forEach((l, i) => {
    l.end = out[i + 1] ? out[i + 1].start : l.start + 4.5;
  });
  return out;
}

/** 타임스탬프 없는 가사를 길이에 맞춰 자동 배치 (내 MR 파일용) */
export function autoTimeLines(text, duration) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const total = Math.max(8, Number(duration) || 60);
  const per = total / lines.length;
  return lines.map((t, i) => ({ text: t, start: i * per, end: (i + 1) * per }));
}

/** 프롬프터 렌더러 — 곡(박자)과 MR 파일(초) 모두 지원 */
export class Prompter {
  constructor(root) {
    this.root = root;
    this.base = root.querySelector('.kk-base');
    this.fill = root.querySelector('.kk-fill');
    this.next = root.querySelector('.kk-next');
    this.chord = root.querySelector('.kk-chord');
    this.section = root.querySelector('.kk-section');
    this.beats = root.querySelector('.kk-beats');
    this.key = root.querySelector('.kk-key');
    this.wrap = root.querySelector('.kk-line');
    this.lines = [];
    this._text = null;
    this._nextText = null;
    this._beatKey = '';
    this._chordText = '';
    this._sectionText = '';
    this._keyText = '';
    this._dots = [];
    this.emptyHint = '';
  }

  setLines(lines) {
    this.lines = (lines || []).slice().sort((a, b) => a.start - b.start);
    this._text = null;
    this._nextText = null;
    if (this.wrap) this.wrap.classList.toggle('is-empty', this.lines.length === 0);
  }

  /** 전주·간주 중 표시: 남은 마디 + 다음 가사 첫 줄 */
  renderGap(pos, gap, meter) {
    const span = Math.max(0.001, gap.span || meter);
    const remain = Math.max(0, Math.min(span, gap.remainBeats != null ? gap.remainBeats : span));
    const bars = Math.max(1, Math.ceil(remain / meter - 0.001));
    const text = `♪ ${gap.label} 중… · ${bars}마디 남음`;
    if (this._text !== text) {
      if (this.base) this.base.textContent = text;
      if (this.fill) this.fill.textContent = '';
      if (this.wrap) this.wrap.classList.remove('is-empty');
      this._text = text;
    }
    const nt = gap.next ? '다음 · ' + gap.next : '';
    if (this.next && this._nextText !== nt) {
      this.next.textContent = nt;
      this._nextText = nt;
    }
    if (this.fill) {
      const done = Math.max(0, Math.min(1, (span - remain) / span));
      this.fill.style.setProperty('--p', (done * 100).toFixed(2) + '%');
    }
  }

  setEmptyHint(text) {
    this.emptyHint = text || '';
  }

  update(pos, meta = {}) {
    const meter = meta.meter || 4;
    const lines = this.lines;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (pos >= lines[i].start - 1e-4) idx = i;
      else break;
    }
    const cur = idx >= 0 ? lines[idx] : null;
    const shown = cur || lines[0] || null;
    const nextIdx = idx >= 0 ? idx + 1 : 1;
    const next = lines[nextIdx] || null;

    if (this.wrap) this.wrap.classList.toggle('is-gap', !!meta.gap);

    if (meta.gap) {
      this.renderGap(pos, meta.gap, meter);
    } else if (!lines.length) {
      const hint = meta.placeholder || this.emptyHint || '가사를 붙여넣으면 노래방 자막이 시작됩니다';
      if (this._text !== hint) {
        if (this.base) this.base.textContent = hint;
        if (this.fill) this.fill.textContent = '';
        if (this.next) this.next.textContent = '';
        if (this.wrap) this.wrap.classList.add('is-empty');
        this._text = hint;
      }
    } else {
      if (this.wrap) this.wrap.classList.remove('is-empty');
      const text = shown ? shown.text : '';
      if (this._text !== text) {
        if (this.base) this.base.textContent = text;
        if (this.fill) this.fill.textContent = text;
        this._text = text;
      }
      if (this.next) {
        const nt = next ? '다음 · ' + next.text : '';
        if (this._nextText !== nt) { this.next.textContent = nt; this._nextText = nt; }
      }
      let p = 0;
      if (cur) {
        const dur = Math.max(0.001, cur.end - cur.start);
        p = Math.max(0, Math.min(1, (pos - cur.start) / dur));
      }
      if (this.fill) this.fill.style.setProperty('--p', (p * 100).toFixed(2) + '%');
    }

    /* 박자 점 */
    if (this.beats) {
      const counting = pos < 0;
      const beatInBar = counting ? ((meter - 1) - (Math.ceil(-pos) - 1)) : ((Math.floor(pos) % meter) + meter) % meter;
      const key = counting ? 'c' + Math.ceil(-pos) : 'b' + beatInBar;
      if (this._beatKey !== key) {
        if (this._dots.length !== meter) {
          this.beats.innerHTML = '';
          this._dots = [];
          for (let i = 0; i < meter; i++) {
            const s = document.createElement('span');
            s.className = 'bdot';
            this.beats.appendChild(s);
            this._dots.push(s);
          }
        }
        this._dots.forEach((d, i) => d.classList.toggle('on', i === beatInBar));
        this._beatKey = key;
        this.beats.classList.toggle('counting', counting);
      }
    }

    if (this.chord && meta.chord != null && meta.chord !== this._chordText) {
      this.chord.textContent = meta.chord;
      this._chordText = meta.chord;
    }
    if (this.section && meta.section != null && meta.section !== this._sectionText) {
      this.section.textContent = meta.section;
      this._sectionText = meta.section;
    }
    if (this.key && meta.key != null && meta.key !== this._keyText) {
      this.key.textContent = meta.key;
      this._keyText = meta.key;
    }
  }
}
