/* 실시간 반주 엔진 (Web Audio API) — 피아노 · 스트링 패드 · 베이스 · 기타 · 드럼 · 가이드 멜로디
 * 실제 악기 음원(SoundFont)이 준비되면 그 샘플로, 아직/실패면 신스로 소리를 낸다. */
import { chordVoicing, bassNote, midiToFreq, transposeChord } from './theory.js';
import { forcePlaybackSession } from './audio.js';
import { SoundFontBank } from './soundfont.js';
import { MELODIES } from './melody.js';

export const ARRANGEMENTS = {
  piano: {
    name: '잔잔한 피아노',
    icon: '🎹',
    desc: '따뜻한 피아노 한 대로 조용히',
    style: 'ballad',
    mix: { piano: 1, pad: 0.32, bass: 0.3, drums: 0, guitar: 0.2 }
  },
  emotional: {
    name: '감동주의',
    icon: '🎻',
    desc: '스트링이 감싸는 영화 같은 반주',
    style: 'emotional',
    mix: { piano: 0.95, pad: 0.95, bass: 0.55, drums: 0.3, guitar: 0.3 }
  },
  anthem: {
    name: '소름주의',
    icon: '🔥',
    desc: '풀밴드 · 베이스 · 드럼 빌드업',
    style: 'anthem',
    mix: { piano: 1, pad: 1, bass: 1, drums: 1, guitar: 0.45 }
  }
};

export const DEFAULT_LEVELS = { piano: 0.85, pad: 0.6, bass: 0.5, guitar: 0.4, drums: 0.55, click: 0.45, melody: 0.72 };

function makeNoise(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function makeImpulse(ctx, seconds, decay) {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (1 - Math.exp(-i / (rate * 0.012)));
    }
  }
  return buf;
}

export class BackingEngine {
  constructor() {
    this.ctx = null;
    this.buses = null;
    this.playing = false;
    this.bpm = 72;
    this.meter = 4;
    this.semis = 0;
    this.arrangement = 'emotional';
    this.levels = { ...DEFAULT_LEVELS };
    this.metronome = false;
    this.countIn = true;
    this.loopMode = 'all';
    this.loopSection = null;
    this.pausedBeat = 0;
    this.bars = [];
    this.sections = [];
    this.gaps = [];
    this.parts = true; // 전주 · 간주 4마디
    this.totalBeats = 0;
    this.onEnd = null;
    this.onState = null;

    /* 리얼 악기 · 멜로디 가이드 */
    this.sf = new SoundFontBank();
    this.onSf = null;
    this.sf.onChange = (stats) => { if (this.onSf) this.onSf(stats); };
    this.melodyOn = true;
    this.melodyEvents = [];
    this.hasMelody = false;
    this.lastMelBeat = null;
    this.melCursor = 0;
  }

  /* 컨텍스트와 그래프를 동기로 만든다 (제스처 안에서도 호출 가능해야 함) */
  createContext() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    let ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) {
      try { ctx = new AC(); } catch (e2) { return null; }
    }
    this.ctx = ctx;

    this.masterLevel = 0.9;
    this.master = ctx.createGain();
    this.master.gain.value = this.masterLevel;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 26;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.004;
    comp.release.value = 0.24;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    this.sf.attach(ctx);

    this.buses = {};
    ['piano', 'pad', 'bass', 'guitar', 'drums', 'click', 'melody'].forEach((k) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.master);
      this.buses[k] = g;
    });

    this.convolver = ctx.createConvolver();
    this.convolver.buffer = makeImpulse(ctx, 2.8, 2.4);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.42;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 1;
    this.reverbSend.connect(this.convolver);
    this.convolver.connect(this.reverbGain);
    this.reverbGain.connect(this.master);
    this.melodySend = ctx.createGain();
    this.melodySend.gain.value = 0.5;
    this.melodySend.connect(this.reverbSend);

    this.noise = makeNoise(ctx, 2);
    return ctx;
  }

  /* 사용자 탭 제스처 안에서 '동기로' 호출한다.
     iOS는 제스처와 같은 콜백 안에서 만들고 resume 한 AudioContext만 소리를 낸다.
     무음 스위치 우회를 위해 오디오 세션을 playback으로 올리고 1샘플 무음을 재생한다. */
  wake() {
    forcePlaybackSession();
    const ctx = this.createContext();
    if (!ctx) return null;
    if (ctx.state !== 'running') {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (e) { /* iOS: 다음 탭에서 재시도 */ }
    }
    try {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
      src.connect(ctx.destination);
      src.start(0);
    } catch (e) { /* noop */ }
    this.applyMix();
    this.planSamples();
    return ctx;
  }

  async ensure() {
    const ctx = this.createContext();
    if (!ctx) return null;
    if (ctx.state !== 'running') {
      try { await ctx.resume(); } catch (e) { /* iOS: 다음 탭에서 재시도 */ }
    }
    this.applyMix();
    return ctx;
  }

  /* ── 타임라인 ─────────────────────────────────────────── */
  /* 곡 타임라인 구성 — parts(전주·간주)가 켜져 있으면 맨 앞에 전주 4마디,
     각 구간 사이에 간주 4마디를 끼워 넣는다. 구간 자체의 마디 수는 그대로라
     가사·코드 데이터는 건드리지 않고, 자막 타이밍은 구간 시작 박자를 따라 함께 밀린다. */
  setSong(song) {
    this.song = song;
    this.meter = song.meter || 4;
    this.semis = 0;
    this.bars = [];
    this.sections = [];
    this.gaps = [];
    const meter = this.meter;
    const sections = song.sections || [];
    const withParts = this.parts !== false;
    let beat = 0;

    const barsOf = (si) => String((sections[si] || {}).prog || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);

    /* 전주·간주 진행: 해당 구간 코드를 4마디로 채운다 (2마디 구간은 반복) */
    const partProg = (si) => {
      const bars = barsOf(si);
      if (!bars.length) return null;
      const out = [];
      for (let i = 0; i < 4; i++) out.push(bars[i % bars.length]);
      return out.join('|');
    };

    const pushBars = (progStr, sectionIdx, gap) => {
      const startBar = this.bars.length;
      String(progStr || '')
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((barStr, bi) => {
          const syms = barStr.split(/\s+/).filter(Boolean);
          const per = meter / Math.max(1, syms.length);
          const chords = syms.map((sym, i) => ({
            sym,
            startBeat: beat + i * per,
            beats: per
          }));
          this.bars.push({
            section: sectionIdx,
            barInSection: bi,
            startBeat: beat,
            beats: meter,
            chords,
            gap: gap || null
          });
          beat += meter;
        });
      return { startBar, endBar: this.bars.length };
    };

    const pushGap = (kind, label, prog, nextSection) => {
      const at = this.bars.length;
      const startBeat = beat;
      const gap = { kind, label, startBeat, endBeat: startBeat + 4 * meter, startBar: at, endBar: at, nextSection };
      const r = pushBars(prog, -1, gap);
      if (r.endBar === r.startBar) return;
      gap.startBar = r.startBar;
      gap.endBar = r.endBar;
      gap.startBeat = this.bars[r.startBar].startBeat;
      gap.endBeat = this.bars[r.endBar - 1].startBeat + meter;
      this.gaps.push(gap);
    };

    if (withParts && sections.length) {
      const prog = partProg(0);
      if (prog) pushGap('intro', '전주', prog, sections[0].name);
    }

    sections.forEach((sec, si) => {
      if (withParts && si > 0) {
        const prog = partProg(si);
        if (prog) pushGap('interlude', '간주', prog, sec.name);
      }
      const startBeat = beat;
      const startBar = this.bars.length;
      pushBars(sec.prog, si, null);
      this.sections.push({
        idx: si,
        name: sec.name,
        startBeat,
        endBeat: beat,
        startBar,
        endBar: this.bars.length
      });
    });

    this.totalBeats = beat;
    this.pausedBeat = 0;
    this.loopSection = null;
    this.loopMode = 'all';
    this.buildMelody();
    this.planSamples();
  }

  /* 전주·간주 토글 — 같은 곡에서 박자 위치를 지키며 타임라인을 다시 짠다 */
  setParts(on, atBeat) {
    const before = Number.isFinite(atBeat) ? atBeat : (this.playing ? this.getBeat() : this.pausedBeat);
    const sec = this.sectionAt(before);
    const inSec = sec ? Math.max(0, before - sec.startBeat) : 0;
    const secIdx = sec ? sec.idx : -1;
    const loopMode = this.loopMode;
    const loopSection = this.loopSection;
    this.parts = !!on;
    if (this.song) this.setSong(this.song);
    this.loopMode = loopMode;
    this.loopSection = loopSection;
    let mapped = 0;
    if (secIdx >= 0 && this.sections[secIdx]) {
      mapped = this.sections[secIdx].startBeat + inSec;
    } else if (this.gaps.length && before < this.sections[0]?.startBeat) {
      mapped = 0;
    }
    const range = this.loopRange();
    mapped = Math.max(range.start, Math.min(range.end - 0.01, mapped));
    this.pausedBeat = mapped;
    return mapped;
  }

  gapAt(beat) {
    for (const g of this.gaps) {
      if (beat >= g.startBeat - 1e-6 && beat < g.endBeat - 1e-6) return g;
    }
    return null;
  }

  barAt(beat) {
    const bars = this.bars;
    if (!bars.length) return null;
    if (beat < 0) return bars[0];
    if (beat >= this.totalBeats) return bars[bars.length - 1];
    let lo = 0, hi = bars.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const b = bars[mid];
      if (beat < b.startBeat) hi = mid - 1;
      else if (beat >= b.startBeat + b.beats) lo = mid + 1;
      else return b;
    }
    return bars[bars.length - 1];
  }

  chordAt(beat) {
    const bar = this.barAt(beat);
    if (!bar) return null;
    for (let i = bar.chords.length - 1; i >= 0; i--) {
      if (beat >= bar.chords[i].startBeat - 1e-6) return bar.chords[i];
    }
    return bar.chords[0];
  }

  sectionAt(beat) {
    for (const s of this.sections) {
      if (beat >= s.startBeat - 1e-6 && beat < s.endBeat - 1e-6) return s;
    }
    // 전주·간주처럼 어느 구간에도 속하지 않는 마디는 null (마지막 구간으로 오인하지 않는다)
    return null;
  }

  get spb() {
    return 60 / this.bpm;
  }

  loopRange() {
    if (this.loopMode === 'section' && this.loopSection != null && this.sections[this.loopSection]) {
      const s = this.sections[this.loopSection];
      return { start: s.startBeat, end: s.endBeat };
    }
    return { start: 0, end: Math.max(1, this.totalBeats) };
  }

  /* ── 믹스 ────────────────────────────────────────────── */
  setArrangement(key) {
    if (!ARRANGEMENTS[key]) return;
    this.arrangement = key;
    this.applyMix();
  }

  setLevel(bus, value) {
    this.levels[bus] = value;
    this.applyMix();
  }

  setMetronome(on) {
    this.metronome = !!on;
    this.applyMix();
  }

  setCountIn(on) {
    this.countIn = !!on;
  }

  setSemis(n) {
    this.semis = Math.max(-6, Math.min(6, Math.round(n)));
  }

  setLoop(mode, sectionIdx = null) {
    this.loopMode = mode;
    if (mode === 'section') this.loopSection = sectionIdx;
    if (mode === 'all') this.loopSection = null;
  }

  applyMix() {
    if (!this.buses) return;
    const a = ARRANGEMENTS[this.arrangement] || ARRANGEMENTS.emotional;
    const t = this.ctx.currentTime;
    ['piano', 'pad', 'bass', 'guitar', 'drums'].forEach((k) => {
      const v = (this.levels[k] ?? DEFAULT_LEVELS[k]) * (a.mix[k] ?? 1) * 0.9;
      this.buses[k].gain.setTargetAtTime(v, t, 0.06);
    });
    this.buses.click.gain.setTargetAtTime(this.levels.click * 0.6, t, 0.06);
    const mel = this.melodyOn ? (this.levels.melody ?? DEFAULT_LEVELS.melody) * 0.95 : 0;
    this.buses.melody.gain.setTargetAtTime(mel, t, 0.05);
  }

  /* ── 리얼 악기 · 멜로디 가이드 ─────────────────────── */
  setMelody(on) {
    this.melodyOn = !!on;
    this.applyMix();
  }

  setMelodyLevel(v) {
    this.levels.melody = Math.max(0, Math.min(1, Number(v)));
    this.applyMix();
  }

  sfStats() {
    return this.sf ? this.sf.stats() : { status: 'idle', loaded: 0, queued: 0, errors: 0 };
  }

  /* 곡의 구간·박자 위에 멜로디 노트를 절대 박으로 펼친다 */
  buildMelody() {
    this.melodyEvents = [];
    const mel = this.song ? (MELODIES[this.song.id] || MELODIES[this.song.melodyId]) : null;
    this.hasMelody = !!(mel && (mel.sections || []).length);
    if (!this.hasMelody) return;
    mel.sections.forEach((notes, si) => {
      const sec = this.sections[si];
      if (!sec || !notes) return;
      notes.forEach(([b, d, midi]) => {
        this.melodyEvents.push({ beat: sec.startBeat + b, dur: d, midi });
      });
    });
    this.melodyEvents.sort((a, b) => a.beat - b.beat);
    this.lastMelBeat = null;
    this.melCursor = 0;
  }

  /* 곡에서 실제로 쓰는 음높이만 미리 받아 둔다 (수십 개, 1MB 남짓) */
  planSamples() {
    const sf = this.sf;
    if (!sf || !sf.ctx || !this.bars.length) return;
    const want = { piano: new Set(), pad: new Set(), bass: new Set(), guitar: new Set(), melody: new Set() };
    this.bars.forEach((bar) => {
      bar.chords.forEach((c) => {
        const v48 = chordVoicing(c.sym, 0, 48);
        v48.notes.forEach((n) => want.piano.add(n));
        chordVoicing(c.sym, 0, 55).notes.forEach((n) => want.piano.add(n));
        chordVoicing(c.sym, 0, 60).notes.forEach((n) => want.piano.add(n));
        v48.notes.slice(0, 4).forEach((n) => want.pad.add(n));
        v48.notes.slice(0, 3).forEach((n) => want.pad.add(n + 12));
        chordVoicing(c.sym, 0, 52).notes.forEach((n) => want.guitar.add(n));
        want.bass.add(bassNote(c.sym, 0));
      });
    });
    this.melodyEvents.forEach((ev) => want.melody.add(ev.midi));
    const mix = (ARRANGEMENTS[this.arrangement] || ARRANGEMENTS.emotional).mix;
    Object.keys(want).forEach((bus) => {
      const audible = bus === 'melody'
        ? (this.melodyOn && this.hasMelody && (this.levels.melody ?? DEFAULT_LEVELS.melody) > 0)
        : ((this.levels[bus] ?? DEFAULT_LEVELS[bus]) > 0 && (mix[bus] ?? 1) > 0);
      if (!audible) return;
      want[bus].forEach((n) => sf.want(bus, n));
    });
    if ((this.levels.drums ?? DEFAULT_LEVELS.drums) > 0 && (mix.drums ?? 0) > 0) {
      ['kick', 'snare', 'hat'].forEach((k) => sf.wantDrum(k));
    }
  }

  /* 샘플이 있으면 샘플로, 없으면 false (호출한 쪽이 신스로 대체) */
  sample(bus, midi, time, dur, vel, dest, opts) {
    const sf = this.sf;
    if (!sf || !sf.enabled || !this.ctx) return false;
    return sf.play(bus, midi, time, dur, vel, dest || this.buses[bus], opts);
  }

  setBpm(v) {
    const bpm = Math.max(40, Math.min(180, Number(v) || 72));
    if (this.playing) {
      const b = Math.max(0, this.getBeat());
      this.bpm = bpm;
      const now = this.ctx.currentTime;
      this.originBeat = b;
      this.originTime = now + 0.02;
      this.nextStep = Math.ceil(b * 2);
      this.nextTime = this.originTime + (this.nextStep * 0.5 - b) * this.spb;
    } else {
      this.bpm = bpm;
    }
  }

  /* ── 재생 ────────────────────────────────────────────── */
  async start(fromBeat) {
    await this.ensure();
    if (!this.bars.length) return;
    if (this.playing) return;
    const range = this.loopRange();
    let startBeat = typeof fromBeat === 'number' ? fromBeat : range.start;
    if (startBeat < range.start || startBeat >= range.end) startBeat = range.start;
    const ctx = this.ctx;
    const leading = this.countIn ? this.meter : 0;

    this.playing = true;
    this.originTime = ctx.currentTime + 0.12;
    this.originBeat = startBeat - leading;
    this.nextStep = Math.round((startBeat - leading) * 2);
    this.nextTime = this.originTime;
    this.applyMix();
    this.planSamples();
    this.lastMelBeat = null;
    if (this.master) {
      this.master.gain.cancelScheduledValues(ctx.currentTime);
      this.master.gain.setValueAtTime(Math.max(0.0001, this.masterLevel * 0.25), ctx.currentTime);
      this.master.gain.linearRampToValueAtTime(this.masterLevel, ctx.currentTime + 0.2);
    }
    this.tick();
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 25);
    if (this.onState) this.onState(true);
  }

  stop() {
    if (!this.playing) {
      if (this.onState) this.onState(false);
      return;
    }
    this.playing = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(0.0001, t, 0.05);
    }
    this.pausedBeat = 0;
    if (this.onState) this.onState(false);
  }

  toggle(fromBeat) {
    if (this.playing) this.stop();
    else this.start(fromBeat);
  }

  jumpToBeat(beat) {
    const r = this.loopRange();
    const b = Math.max(r.start, Math.min(r.end - 0.01, beat));
    if (!this.playing) { this.pausedBeat = b; return; }
    const now = this.ctx.currentTime;
    this.originBeat = b;
    this.originTime = now + 0.04;
    this.nextStep = Math.round(b * 2);
    this.nextTime = this.originTime;
    this.lastMelBeat = null;
  }

  getBeat() {
    if (!this.ctx) return this.pausedBeat || 0;
    if (!this.playing) return this.pausedBeat || 0;
    const now = this.ctx.currentTime;
    let b = this.originBeat + (now - this.originTime) / this.spb;
    const r = this.loopRange();
    if (r.end > r.start && b >= r.end) {
      const len = r.end - r.start;
      b = r.start + ((b - r.start) % len);
    }
    return b;
  }

  tick() {
    if (!this.playing) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const range = this.loopRange();
    this.tickMelody(now, range);
    let guard = 0;
    while (this.nextTime < now + 0.18 && guard++ < 400) {
      const beat = this.nextStep * 0.5;
      if (beat >= range.end - 1e-6) {
        if (this.loopMode === 'none') {
          this.playing = false;
          if (this.timer) { clearInterval(this.timer); this.timer = null; }
          this.pausedBeat = 0;
          if (this.onEnd) this.onEnd();
          if (this.onState) this.onState(false);
          return;
        }
        this.nextStep = Math.round(range.start * 2);
        this.anchorWrap(this.nextTime, range.start);
        continue;
      }
      this.scheduleStep(this.nextStep, this.nextTime);
      this.nextStep += 1;
      this.nextTime += 0.5 * this.spb;
    }
  }

  anchorWrap(time, beat) {
    this.originTime = time;
    this.originBeat = beat;
  }

  /* ── 멜로디 가이드 스케줄 ───────────────────────────── */
  melodyIndexAt(beat) {
    const ev = this.melodyEvents;
    let lo = 0, hi = ev.length - 1, ans = ev.length;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (ev[mid].beat >= beat - 1e-6) { ans = mid; hi = mid - 1; }
      else lo = mid + 1;
    }
    return ans;
  }

  tickMelody(now, range) {
    if (!this.playing || !this.melodyOn || !this.melodyEvents.length) return;
    const beat = this.getBeat();
    const prev = this.lastMelBeat;
    if (prev == null || beat < prev - 0.9) {
      this.melCursor = this.melodyIndexAt(beat - 0.06);
    }
    this.lastMelBeat = beat;
    const horizon = beat + 0.26 / this.spb;
    let guard = 0;
    while (this.melCursor < this.melodyEvents.length && guard++ < 240) {
      const ev = this.melodyEvents[this.melCursor];
      if (ev.beat > horizon) break;
      if (ev.beat >= range.start - 1e-6 && ev.beat < range.end - 1e-6 && ev.beat >= beat - 0.14) {
        const when = Math.max(now + 0.004, now + (ev.beat - beat) * this.spb);
        this.playMelodyNote(ev, when);
      }
      this.melCursor++;
    }
  }

  playMelodyNote(ev, when) {
    const midi = ev.midi + this.semis;
    const dur = Math.max(0.14, ev.dur * this.spb * 0.96);
    if (this.sample('melody', midi, when, dur, 0.72, this.buses.melody,
      { attack: 0.012, release: Math.min(0.18, Math.max(0.05, dur * 0.35)) })) return;
    this.lead(midi, when, dur, 0.55);
  }

  scheduleStep(step, time) {
    if (step < 0) {
      if (this.countIn) {
        const bi = Math.round((step / 2) % this.meter + this.meter) % this.meter;
        this.click(time, bi === 0);
      }
      return;
    }
    const beat = step * 0.5;
    const bar = this.barAt(beat);
    const chord = this.chordAt(beat);
    if (!bar || !chord) return;
    const sec = this.sectionAt(beat);
    const style = (ARRANGEMENTS[this.arrangement] || ARRANGEMENTS.emotional).style;
    const inBar = beat - Math.max(0, bar.startBeat);
    const sib = Math.round(inBar * 2);
    const onset = Math.abs(beat - chord.startBeat) < 1e-6;
    const onBeat = Math.abs(beat - Math.round(beat)) < 1e-6;
    const progress = this.totalBeats ? Math.max(0, Math.min(1, beat / this.totalBeats)) : 0;
    const intensity = style === 'anthem' ? 0.78 + 0.3 * progress : style === 'emotional' ? 0.85 : 0.95;

    if (onset) {
      const v = chordVoicing(chord.sym, this.semis, 48);
      const dur = Math.max(0.55, Math.min(chord.beats * this.spb * 0.95, 3.4));
      v.notes.forEach((n, i) => this.piano(n, time + i * 0.006, dur, (i === 0 ? 0.95 : 0.8)));
      this.bass(bassNote(chord.sym, this.semis), time, Math.max(0.4, dur * 0.9), style === 'anthem' ? 0.95 : 0.6);
      const padDur = Math.max(0.7, chord.beats * this.spb + 0.55);
      v.notes.slice(0, 4).forEach((n, i) => this.pad(n, time + 0.02 * i, padDur, (style === 'ballad' ? 0.7 : 1.15) * intensity));
      if (style !== 'ballad') {
        v.notes.slice(0, 3).forEach((n, i) => this.pad(n + 12, time + 0.02 * i, padDur, 0.55 * intensity));
      }
    }

    /* 어쿠스틱 기타 — 코드를 살짝 스트럼하고 약한 박에 아르페지오를 었는다 */
    const mixG = (ARRANGEMENTS[this.arrangement] || ARRANGEMENTS.emotional).mix.guitar || 0;
    if (mixG > 0 && (this.levels.guitar ?? DEFAULT_LEVELS.guitar) > 0) {
      const gv = chordVoicing(chord.sym, this.semis, 52);
      if (onset) {
        const gdur = Math.max(0.5, Math.min(chord.beats * this.spb * 0.9, 2.2));
        gv.notes.forEach((n, i) => this.guitar(n, time + i * 0.028, gdur, 0.5 * (0.7 + 0.3 * intensity)));
      } else if (sib % 2 === 1 && gv.notes.length) {
        const pick = gv.notes[(sib + bar.chords.indexOf(chord)) % gv.notes.length];
        this.guitar(pick, time, this.spb * 0.8, 0.24);
      }
    }

    if (style === 'ballad') {
      if (sib === 4) {
        const v2 = chordVoicing(chord.sym, this.semis, 55);
        v2.notes.forEach((n, i) => this.piano(n, time + i * 0.008, this.spb * 1.5, 0.42));
      } else if (sib === 2 && this.meter === 4) {
        const v2 = chordVoicing(chord.sym, this.semis, 62);
        this.piano(v2.notes[v2.notes.length - 1], time, this.spb * 1.1, 0.26);
      }
    } else if (style === 'emotional') {
      const v2 = chordVoicing(chord.sym, this.semis, 60);
      const idx = sib % Math.max(1, v2.notes.length);
      this.piano(v2.notes[idx] + (sib >= 4 ? 12 : 0), time, this.spb * 1.5, 0.24 + (onBeat ? 0.14 : 0));
    } else {
      const v2 = chordVoicing(chord.sym, this.semis, 55);
      const idx = sib % Math.max(1, v2.notes.length);
      this.piano(v2.notes[idx], time, this.spb * 0.95, 0.32 + (onBeat ? 0.1 : 0));
      this.bass(bassNote(chord.sym, this.semis), time, this.spb * 0.45, 0.5);
    }

    /* 드럼 */
    if (style !== 'ballad') {
      const m = this.meter;
      const hi = style === 'anthem' ? 1 : 0.55;
      if (m === 4) {
        if (sib === 0 || sib === 4) this.kick(time, (style === 'anthem' ? 1 : 0.85) * intensity);
        if (style === 'anthem' && sib === 6) this.kick(time, 0.55 * intensity);
        if (sib === 2 || sib === 6) this.snare(time, (style === 'anthem' ? 0.9 : 0.5) * intensity);
        if (sib % 2 === 0) this.hat(time, (sib % 4 === 2 ? 0.5 : 0.32) * hi);
        else this.hat(time, 0.17 * hi);
      } else {
        if (sib === 0) this.kick(time, 0.9 * intensity);
        if (sib === 4) this.snare(time, 0.6 * intensity);
        this.hat(time, (sib % 2 === 0 ? 0.34 : 0.16) * hi);
      }
      if (style === 'anthem' && sec && Math.abs(bar.startBeat - sec.startBeat) < 1e-6 && sib === 0) {
        this.crash(time, 0.55);
      }
      if (style === 'anthem' && sec && Math.abs(bar.startBeat + this.meter - sec.endBeat) < 1e-6 && sib >= 6) {
        this.snare(time, 0.35 + (sib - 6) * 0.14);
      }
    }

    if (this.metronome && onBeat) this.click(time, sib === 0);
  }

  /* ── 악기 보이스 ─────────────────────────────────────── */
  piano(midi, time, dur, vel) {
    const ctx = this.ctx;
    if (!ctx || vel <= 0.001) return;
    if (this.sample('piano', midi, time, Math.min(dur, 4.2), vel * 0.82, this.buses.piano,
      { attack: 0.004, release: Math.min(0.3, Math.max(0.06, dur * 0.35)) })) return;
    const f = midiToFreq(midi);
    const g = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = Math.min(7600, Math.max(1100, f * 7));
    filt.Q.value = 0.4;
    g.connect(filt);
    filt.connect(this.buses.piano);
    filt.connect(this.reverbSend);
    const partials = [[1, 1], [2, 0.45], [3, 0.2], [4, 0.11], [5.4, 0.05]];
    partials.forEach(([mult, amp]) => {
      const o = ctx.createOscillator();
      o.type = mult === 1 ? 'triangle' : 'sine';
      o.frequency.value = f * mult;
      o.detune.value = Math.random() * 4 - 2;
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(g);
      o.start(time);
      o.stop(time + dur + 0.5);
    });
    const peak = Math.max(0.0006, vel * 0.15);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(peak, time + 0.008);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0004, peak * 0.34), time + Math.min(0.55, dur * 0.6));
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  }

  pad(midi, time, dur, vel) {
    const ctx = this.ctx;
    if (!ctx || vel <= 0.001) return;
    if (this.sample('pad', midi, time, dur, vel * 0.42, this.buses.pad,
      { attack: Math.min(0.4, Math.max(0.08, dur * 0.2)), loop: true, release: 0.32 })) return;
    const f = midiToFreq(midi);
    const g = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 1000 + f * 2.4;
    filt.Q.value = 0.5;
    g.connect(filt);
    filt.connect(this.buses.pad);
    filt.connect(this.reverbSend);
    [-9, 0, 9].forEach((d) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = d;
      const og = ctx.createGain();
      og.gain.value = 0.3;
      o.connect(og);
      og.connect(g);
      o.start(time);
      o.stop(time + dur + 0.7);
    });
    const peak = Math.max(0.0006, vel * 0.05);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peak, time + Math.min(1.0, Math.max(0.25, dur * 0.45)));
    g.gain.setValueAtTime(peak, time + Math.max(0.3, dur * 0.72));
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  }

  bass(midi, time, dur, vel) {
    const ctx = this.ctx;
    if (!ctx || vel <= 0.001) return;
    if (this.sample('bass', midi, time, Math.max(0.2, dur * 0.95), vel * 0.72, this.buses.bass,
      { attack: 0.006, release: 0.07 })) return;
    const f = midiToFreq(midi);
    const g = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 420;
    filt.Q.value = 0.7;
    g.connect(filt);
    filt.connect(this.buses.bass);
    filt.connect(this.reverbSend);
    [[1, 'triangle', 0.8], [2, 'sine', 0.25]].forEach(([mult, type, amp]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mult;
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(g);
      o.start(time);
      o.stop(time + dur + 0.2);
    });
    const peak = Math.max(0.0006, vel * 0.2);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(peak, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(0.18, dur));
  }

  kick(time, vel) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.sf.playDrum('kick', time, vel * 0.85, this.buses.drums)) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, time);
    o.frequency.exponentialRampToValueAtTime(42, time + 0.1);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, vel * 0.75), time + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.3);
    o.connect(g);
    g.connect(this.buses.drums);
    o.start(time);
    o.stop(time + 0.32);
  }

  snare(time, vel) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.sf.playDrum('snare', time, vel * 0.75, this.buses.drums)) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900;
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, vel * 0.42), time + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.17);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.buses.drums);
    g.connect(this.reverbSend);
    src.start(time, Math.random() * 1.4);
    src.stop(time + 0.2);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 185;
    const og = ctx.createGain();
    og.gain.setValueAtTime(vel * 0.14, time);
    og.gain.exponentialRampToValueAtTime(0.0001, time + 0.1);
    o.connect(og);
    og.connect(this.buses.drums);
    o.start(time);
    o.stop(time + 0.11);
  }

  hat(time, vel, open = false) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.sf.playDrum('hat', time, vel * 0.5, this.buses.drums, open ? { dur: 0.24, rate: 0.88, release: 0 } : { rate: 1.04 })) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7600;
    const g = ctx.createGain();
    const d = open ? 0.18 : 0.045;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0008, vel * 0.3), time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + d);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.buses.drums);
    src.start(time, Math.random() * 1.4);
    src.stop(time + d + 0.02);
  }

  /* 어쿠스틱 기타 한 음 (샘플 없으면 신스) */
  guitar(midi, time, dur, vel) {
    const ctx = this.ctx;
    if (!ctx || vel <= 0.001) return;
    if (this.sample('guitar', midi, time, Math.min(dur, 2.4), vel * 0.7, this.buses.guitar,
      { attack: 0.004, release: Math.min(0.2, Math.max(0.05, dur * 0.3)) })) return;
    const f = midiToFreq(midi);
    const g = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = Math.min(5200, Math.max(900, f * 5));
    g.connect(filt);
    filt.connect(this.buses.guitar);
    filt.connect(this.reverbSend);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'sawtooth';
    o2.frequency.value = f * 2.01;
    const g2 = ctx.createGain();
    g2.gain.value = 0.18;
    o.connect(g);
    o2.connect(g2);
    g2.connect(g);
    const peak = Math.max(0.0006, vel * 0.16);
    const end = time + Math.max(0.16, Math.min(dur, 2.4));
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(peak, time + 0.006);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0004, peak * 0.25), time + Math.min(0.4, (end - time) * 0.7));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    o.start(time);
    o2.start(time);
    o.stop(end + 0.05);
    o2.stop(end + 0.05);
  }

  /* 가이드 멜로디 신스 (샘플이 아직/없을 때) — 부드러운 벨·전기피아노 끝 */
  lead(midi, time, dur, vel) {
    const ctx = this.ctx;
    if (!ctx || vel <= 0.001) return;
    const f = midiToFreq(midi);
    const g = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = Math.min(6000, Math.max(1400, f * 6));
    g.connect(filt);
    filt.connect(this.buses.melody);
    filt.connect(this.melodySend);
    [[1, 1, 'sine'], [2, 0.22, 'sine'], [3, 0.07, 'triangle']].forEach(([mult, amp, type]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mult;
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(g);
      o.start(time);
      o.stop(time + dur + 0.3);
    });
    const peak = Math.max(0.0008, vel * 0.2);
    const end = time + Math.max(0.14, dur);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peak, time + 0.015);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0005, peak * 0.5), time + Math.min(0.35, (end - time) * 0.6));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
  }

  crash(time, vel) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, vel * 0.3), time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 1.4);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.buses.drums);
    g.connect(this.reverbSend);
    src.start(time, Math.random());
    src.stop(time + 1.5);
  }

  click(time, accent) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = accent ? 1760 : 1180;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(accent ? 0.25 : 0.15, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    o.connect(g);
    g.connect(this.buses.click);
    o.start(time);
    o.stop(time + 0.06);
  }

  /* ── 표시용 헬퍼 ─────────────────────────────────────── */
  chordNameAt(beat) {
    const c = this.chordAt(beat);
    if (!c) return '';
    return transposeChord(c.sym, this.semis, /b/.test(this.song?.key || ''));
  }
}
