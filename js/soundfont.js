/* 리얼 악기 음원(SoundFont) — FluidR3_GM 노트 샘플을 필요한 음높이만 받아 재생한다.
 *
 * 설계
 *  - 곡이 정해지면 그 곡에서 실제로 쓰이는 음높이만 미리 받는다(피아노 20~30음 ≈ 0.5MB).
 *  - 아직 받지 못한 음은 엔진의 신스가 그대로 소리를 내고, 샘플이 도착하면 다음 음부터 샘플로 바뀐다.
 *    (로딩 실패·지연·오프라인에서도 반주가 끊기지 않는다)
 *  - 모든 요청은 jsDelivr/GitHub CDN(HTTPS, CORS 허용)에서 온다. 실패하면 조용히 신스 모드로 남는다.
 */

const SF_BASE = 'https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@gh-pages/FluidR3_GM';
/* 드럼은 Tone.js 예제 팩(어쿠스틱 킷) — GitHub raw 가 CORS 를 열어 준다 */
const DRUM_BASE = 'https://raw.githubusercontent.com/Tonejs/audio/master/drum-samples/acoustic-kit';
const DRUM_FILES = { kick: 'kick.mp3', snare: 'snare.mp3', hat: 'hihat.mp3' };

const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** 미디 번호 → MIDI.js 사운드폰트 파일 이름 (예: 61 → "Db4") */
export function sfNoteName(midi) {
  const n = Math.round(midi);
  return NOTE_NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
}

const INSTRUMENTS = {
  piano: 'acoustic_grand_piano',
  guitar: 'acoustic_guitar_steel',
  pad: 'string_ensemble_1',
  bass: 'electric_bass_finger',
  melody: 'electric_piano_1'
};

const CONCURRENCY = 4;
const MAX_TRIES = 2;
const MAX_SECONDS = 2.6;      // 샘플을 이 길이까지만 남긴다 (긴 음은 루프·엔벨로프로 처리)
const MONO_BUSES = new Set(['piano', 'guitar', 'bass', 'drum']);  // 리듬·저역은 모노로 디코딩해 메모리 절약
const MEMORY_LIMIT = 42 * 1024 * 1024;

export class SoundFontBank {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();     // "piano:60" → AudioBuffer
    this.pending = new Map();     // key → Promise
    this.failed = new Map();      // key → 시도 횟수
    this.queue = [];
    this.queued = new Set();
    this.bytes = 0;
    this.active = 0;
    this.loaded = 0;
    this.errors = 0;
    this.enabled = true;
    this.onChange = null;
    this._status = 'idle';
    this._changeTimer = null;
  }

  attach(ctx) {
    this.ctx = ctx;
  }

  /* ── 상태 ───────────────────────────────────────────── */
  get busy() {
    return this.queue.length > 0 || this.active > 0;
  }

  status() {
    if (!this.enabled) return 'off';
    if (this.loaded >= 6) return 'ready';
    if (this.busy) return 'loading';
    if (this.loaded > 0) return 'ready';
    if (this.errors > 0) return 'failed';
    return 'idle';
  }

  stats() {
    return {
      status: this.status(),
      loaded: this.loaded,
      queued: this.queue.length + this.active,
      errors: this.errors
    };
  }

  _changed() {
    if (this._changeTimer) return;
    this._changeTimer = setTimeout(() => {
      this._changeTimer = null;
      if (this.onChange) {
        try { this.onChange(this.stats()); } catch (e) { /* noop */ }
      }
    }, 60);
  }

  /* ── 요청 ───────────────────────────────────────────── */
  key(bus, midi) {
    return bus + ':' + Math.round(midi);
  }

  /** 이미 받아 둔 버퍼 (없으면 null) */
  get(bus, midi) {
    return this.buffers.get(this.key(bus, midi)) || null;
  }

  has(bus, midi) {
    return this.buffers.has(this.key(bus, midi));
  }

  /** 악기 버퍼를 하나라도 받았는가 */
  ready(bus) {
    if (!this.enabled) return false;
    for (const k of this.buffers.keys()) {
      if (k.startsWith(bus + ':')) return true;
    }
    return false;
  }

  /** 버퍼가 없으면 요청만 걸어 둔다 (재생은 신스가 담당) */
  want(bus, midi) {
    if (!this.enabled || !this.ctx) return;
    const key = this.key(bus, midi);
    if (this.buffers.has(key) || this.pending.has(key) || this.queued.has(key)) return;
    if ((this.failed.get(key) || 0) >= MAX_TRIES) return;
    const url = INSTRUMENTS[bus]
      ? SF_BASE + '/' + INSTRUMENTS[bus] + '-mp3/' + sfNoteName(midi) + '.mp3'
      : null;
    if (!url) return;
    this.queue.push({ key, url, bus });
    this.queued.add(key);
    this._pump();
    this._changed();
  }

  /** 드럼 샘플 */
  wantDrum(kind) {
    if (!this.enabled || !this.ctx || !DRUM_FILES[kind]) return;
    const key = 'drum:' + kind;
    if (this.buffers.has(key) || this.pending.has(key) || this.queued.has(key)) return;
    if ((this.failed.get(key) || 0) >= MAX_TRIES) return;
    this.queue.push({ key, url: DRUM_BASE + '/' + DRUM_FILES[kind], bus: 'drum' });
    this.queued.add(key);
    this._pump();
    this._changed();
  }

  /** 여러 음높이를 한꺼번에 예약 */
  wantAll(bus, midis) {
    (midis || []).forEach((m) => this.want(bus, m));
  }

  _pump() {
    while (this.active < CONCURRENCY && this.queue.length) {
      const job = this.queue.shift();
      this.queued.delete(job.key);
      this.active++;
      this._load(job).finally(() => {
        this.active--;
        this._changed();
        if (this.queue.length) this._pump();
      });
    }
  }

  async _load(job) {
    const { key, url } = job;
    if (this.buffers.has(key)) return;
    if (!this.pending.has(key)) {
      this.pending.set(key, (async () => {
        const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const buf = await res.arrayBuffer();
        if (buf.byteLength < 400) throw new Error('empty sample');
        const decoded = await this._decode(buf);
        const small = this._shrink(decoded, MONO_BUSES.has(job.bus));
        this.buffers.set(key, small);
        this.bytes += small.length * small.numberOfChannels * 4;
        this.loaded++;
        this.errors = 0;
        this._evict();
      })());
    }
    try {
      await this.pending.get(key);
    } catch (err) {
      this.failed.set(key, (this.failed.get(key) || 0) + 1);
      this.errors++;
      /* CDN 이 계속 막히면 더 두드리지 않고 신스 모드로 둔다 (배지 탭으로 재시도) */
      if (this.errors >= 14 && this.loaded === 0) {
        this.enabled = false;
        this.queue.length = 0;
        this.queued.clear();
      }
    } finally {
      this.pending.delete(key);
    }
  }

  /** 디코딩한 버퍼를 짧게·모노로 줄여 메모리를 아낀다 (소리에는 거의 영향 없음) */
  _shrink(src, mono) {
    const rate = src.sampleRate;
    const len = Math.min(src.length, Math.max(1, Math.floor(rate * MAX_SECONDS)));
    const ch = mono ? 1 : src.numberOfChannels;
    if (len === src.length && ch === src.numberOfChannels) return src;
    let out;
    try { out = this.ctx.createBuffer(ch, len, rate); } catch (e) { return src; }
    for (let c = 0; c < ch; c++) {
      const dst = out.getChannelData(c);
      if (mono && src.numberOfChannels > 1) {
        const a = src.getChannelData(0);
        const b = src.getChannelData(1);
        for (let i = 0; i < len; i++) dst[i] = (a[i] + b[i]) * 0.5;
      } else {
        dst.set(src.getChannelData(c).subarray(0, len));
      }
    }
    return out;
  }

  /* 메모리 상한을 넘으면 먼저 받은 버퍼부터 비운다 (필요하면 다음에 다시 받는다) */
  _evict() {
    if (this.bytes <= MEMORY_LIMIT) return;
    for (const [k, b] of this.buffers) {
      if (this.bytes <= MEMORY_LIMIT) break;
      if (k.startsWith('drum:')) continue;
      this.buffers.delete(k);
      this.bytes -= b.length * b.numberOfChannels * 4;
      this.loaded = Math.max(0, this.loaded - 1);
    }
  }

  _decode(arrayBuffer) {
    return new Promise((resolve, reject) => {
      if (!this.ctx) { reject(new Error('no ctx')); return; }
      let settled = false;
      try {
        const p = this.ctx.decodeAudioData(arrayBuffer,
          (b) => { settled = true; resolve(b); },
          (e) => { settled = true; reject(e || new Error('decode')); });
        if (p && typeof p.then === 'function') {
          p.then((b) => { if (!settled) { settled = true; resolve(b); } })
            .catch((e) => { if (!settled) { settled = true; reject(e); } });
        }
      } catch (e) {
        reject(e);
      }
    });
  }

  /** 실패했던 요청을 다시 시도한다 (배지 탭) */
  retry() {
    this.failed.clear();
    this.errors = 0;
    this.enabled = true;
    this._changed();
  }

  /* ── 재생 ───────────────────────────────────────────── */
  /**
   * 샘플을 재생한다. 버퍼가 없으면 요청만 걸고 false 를 돌려준다(엔진이 신스로 대체).
   */
  play(bus, midi, time, dur, vel, dest, opts = {}) {
    if (!this.enabled) return false;
    const cur = Math.round(midi);
    const buf = this.get(bus, cur);
    if (!buf) { this.want(bus, cur); return false; }
    return this._voice(buf, time, dur, vel, dest, opts);
  }

  playDrum(kind, time, vel, dest, opts = {}) {
    if (!this.enabled) return false;
    const buf = this.buffers.get('drum:' + kind) || null;
    if (!buf) { this.wantDrum(kind); return false; }
    return this._voice(buf, time, opts.dur || durFor(kind), vel, dest, { release: 0, ...opts });
  }

  _voice(buf, time, dur, vel, dest, opts = {}) {
    const ctx = this.ctx;
    if (!ctx || !dest) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (opts.rate) src.playbackRate.value = opts.rate;
    if (opts.loop && buf.duration > 1.1) {
      src.loop = true;
      src.loopStart = buf.duration * 0.45;
      src.loopEnd = Math.min(buf.duration - 0.02, buf.duration * 0.92);
    }
    const g = ctx.createGain();
    const peak = Math.max(0.0008, Math.min(1.6, vel));
    const start = Math.max(time, ctx.currentTime + 0.001);
    const attack = opts.attack != null ? opts.attack : 0.006;
    const hold = Math.max(0.05, dur || buf.duration);
    const end = start + hold;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(peak, start + attack);
    if (opts.release === 0) {
      /* 타격음(드럼): 샘플 끝까지 그대로 */
      g.gain.setValueAtTime(peak, Math.max(start + attack, end - 0.02));
      g.gain.linearRampToValueAtTime(0.0001, end);
    } else {
      const rel = opts.release != null ? opts.release : Math.min(0.22, Math.max(0.05, hold * 0.25));
      g.gain.setValueAtTime(peak, Math.max(start + attack, end - rel));
      g.gain.linearRampToValueAtTime(0.0001, end);
    }
    src.connect(g);
    g.connect(dest);
    src.start(start);
    src.stop(end + 0.03);
    return true;
  }
}

function durFor(kind) {
  return kind === 'kick' ? 0.42 : kind === 'snare' ? 0.3 : 0.12;
}

export const SF_INSTRUMENTS = INSTRUMENTS;
