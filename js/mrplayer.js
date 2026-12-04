/* 내 MR 파일 플레이어: 파형 · 재생속도 · A-B 반복 · 보컬/반주 EQ */
import { forcePlaybackSession, unlockIOSAudio } from './audio.js';

export class MRPlayer {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.setAttribute('playsinline', '');
    this.audio.setAttribute('webkit-playsinline', '');
    this.url = null;
    this.name = '';
    this.duration = 0;
    this.peaks = null;
    this.ctx = null;
    this.source = null;
    this.filter = null;
    this.gain = null;
    this.a = null;
    this.b = null;
    this.abLoop = false;
    this.rate = 1;
    this.onUpdate = null;
    this.onLoaded = null;
    this.onSide = null;

    this.audio.addEventListener('timeupdate', () => this.handleTime());
    this.audio.addEventListener('play', () => this.onSide && this.onSide('play'));
    this.audio.addEventListener('pause', () => this.onSide && this.onSide('pause'));
    this.audio.addEventListener('loadedmetadata', () => {
      this.duration = this.audio.duration || 0;
      if (this.onLoaded) this.onLoaded();
    });
    this.audio.addEventListener('ended', () => {
      if (this.onSide) this.onSide('ended');
    });
  }

  ensureAudio() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') { try { this.ctx.resume(); } catch (e) { /* noop */ } }
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.source = this.ctx.createMediaElementSource(this.audio);
    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'peaking';
    this.filter.frequency.value = 2600;
    this.filter.Q.value = 0.9;
    this.filter.gain.value = 0;
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 1;
    this.source.connect(this.filter);
    this.filter.connect(this.gain);
    this.gain.connect(this.ctx.destination);
    if (this.ctx.state !== 'running') { try { this.ctx.resume(); } catch (e) { /* noop */ } }
    return this.ctx;
  }

  async load(file) {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(file);
    this.name = file.name;
    this.a = null;
    this.b = null;
    this.abLoop = false;
    this.peaks = null;
    this.duration = 0;
    this.ensureAudio();
    this.audio.src = this.url;
    try {
      const buf = await file.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(buf.slice(0));
      this.duration = decoded.duration;
      this.peaks = this.computePeaks(decoded, 1000);
    } catch (e) {
      this.peaks = null;
    }
    if (this.onLoaded) this.onLoaded();
    return { duration: this.duration, peaks: this.peaks };
  }

  computePeaks(buffer, buckets) {
    const data = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / buckets));
    const out = new Float32Array(buckets);
    let max = 0.0001;
    for (let i = 0; i < buckets; i++) {
      let peak = 0;
      const start = i * step;
      const end = Math.min(data.length, start + step);
      for (let j = start; j < end; j += 3) {
        const v = Math.abs(data[j]);
        if (v > peak) peak = v;
      }
      out[i] = peak;
      if (peak > max) max = peak;
    }
    for (let i = 0; i < buckets; i++) out[i] = out[i] / max;
    return out;
  }

  async play() {
    /* MediaElementSource를 거치면 WebAudio로 출력되므로 무음 스위치 대응이 필요하다 */
    try { forcePlaybackSession(); unlockIOSAudio(); } catch (e) { /* noop */ }
    this.ensureAudio();
    try { await this.audio.play(); } catch (e) { /* 사용자 탭 필요 */ }
  }

  pause() { this.audio.pause(); }

  toggle() {
    if (this.audio.paused) this.play();
    else this.pause();
  }

  seek(t) {
    if (!this.duration) return;
    this.audio.currentTime = Math.max(0, Math.min(this.duration, t));
    if (this.onUpdate) this.onUpdate();
  }

  setRate(v) {
    this.rate = Math.max(0.5, Math.min(1.5, v));
    this.audio.playbackRate = this.rate;
  }

  setEQ(v) {
    if (!this.filter) return;
    this.filter.gain.value = Math.max(-14, Math.min(14, v * 1.3));
  }

  setVolume(v) {
    this.audio.volume = Math.max(0, Math.min(1, v));
  }

  markA() { this.a = this.audio.currentTime; if (this.b != null && this.b <= this.a) this.b = null; }
  markB() { this.b = this.audio.currentTime; if (this.a != null && this.a >= this.b) this.a = null; }
  clearAB() { this.a = null; this.b = null; }
  setABLoop(on) { this.abLoop = !!on; }

  handleTime() {
    if (this.abLoop && this.a != null && this.b != null && this.audio.currentTime >= this.b) {
      this.audio.currentTime = this.a;
    }
    if (this.onUpdate) this.onUpdate();
  }

  get current() { return this.audio.currentTime || 0; }
  get playing() { return !this.audio.paused; }
  get hasFile() { return !!this.url; }
}

export function fmtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return m + ':' + String(r).padStart(2, '0');
}
