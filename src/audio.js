/**
 * 全部音效与背景音乐都用浏览器内置的 Web Audio 实时合成，
 * 不加载任何外部音频文件。
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.ambGain = null;
    this.whiteBuffer = null;
    this.brownBuffer = null;
    this.muted = false;
    this.started = false;
    this.musicOn = false;
    this.musicTimer = null;
    this.step = 0;
    this.nextStepTime = 0;
    this.ambStarted = false;
  }

  ensure() {
    if (this.ctx) return this.ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.22;
      this.master.connect(comp);
      comp.connect(ctx.destination);

      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = 0.5;
      this.musicGain.connect(this.master);

      this.sfxGain = ctx.createGain();
      this.sfxGain.gain.value = 0.8;
      this.sfxGain.connect(this.master);

      this.ambGain = ctx.createGain();
      this.ambGain.gain.value = 0.5;
      this.ambGain.connect(this.master);

      const whiteLen = Math.floor(ctx.sampleRate * 1.5);
      const wb = ctx.createBuffer(1, whiteLen, ctx.sampleRate);
      const wd = wb.getChannelData(0);
      for (let i = 0; i < whiteLen; i++) wd[i] = Math.random() * 2 - 1;
      this.whiteBuffer = wb;

      const brownLen = Math.floor(ctx.sampleRate * 3.5);
      const bb = ctx.createBuffer(1, brownLen, ctx.sampleRate);
      const bd = bb.getChannelData(0);
      let last = 0;
      for (let i = 0; i < brownLen; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        bd[i] = last * 3.4;
      }
      this.brownBuffer = bb;
      return ctx;
    } catch (err) {
      console.warn('[audio] init failed', err);
      return null;
    }
  }

  /** 在点击「开始斩击」时调用（属于用户手势） */
  start() {
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (this.started) return;
    this.started = true;
    this.startAmbience();
    this.startMusic();
  }

  pause() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }

  // ------------------------------------------------------------------ 底层发声
  _tone({ type = 'sine', f0 = 440, f1 = f0, dur = 0.15, gain = 0.15, when = 0, attack = 0.006, dest = null }) {
    if (!this.ctx) return;
    try {
      const ctx = this.ctx;
      const t = ctx.currentTime + when;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(Math.max(1, f0), t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + Math.min(attack, dur * 0.5));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(dest || this.sfxGain);
      o.start(t);
      o.stop(t + dur + 0.03);
    } catch (err) {
      /* 忽略音频调度异常 */
    }
  }

  _noise({ dur = 0.2, gain = 0.15, type = 'bandpass', f0 = 1000, f1 = f0, q = 1, when = 0, attack = 0.005, dest = null, buffer = null }) {
    if (!this.ctx || !this.whiteBuffer) return;
    try {
      const ctx = this.ctx;
      const t = ctx.currentTime + when;
      const src = ctx.createBufferSource();
      src.buffer = buffer || this.whiteBuffer;
      const filt = ctx.createBiquadFilter();
      filt.type = type;
      filt.Q.value = q;
      filt.frequency.setValueAtTime(Math.max(20, f0), t);
      if (f1 !== f0) filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + Math.min(attack, dur * 0.4));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(dest || this.sfxGain);
      src.start(t);
      src.stop(t + dur + 0.03);
    } catch (err) {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------ 音效
  slash(step = 0) {
    const base = [850, 1150, 620][step % 3];
    const peak = [2600, 3400, 4200][step % 3];
    this._noise({ dur: 0.2, gain: 0.26, type: 'bandpass', f0: base, f1: peak, q: 1.4 });
    this._noise({ dur: 0.12, gain: 0.1, type: 'highpass', f0: 3000, f1: 5000, q: 0.7, when: 0.02 });
    this._tone({ type: 'triangle', f0: peak * 0.42, f1: base * 0.7, dur: 0.16, gain: 0.05 });
  }

  hit(heavy = false) {
    this._tone({ type: 'sine', f0: heavy ? 120 : 150, f1: 42, dur: heavy ? 0.28 : 0.18, gain: heavy ? 0.42 : 0.3 });
    this._noise({ dur: heavy ? 0.22 : 0.14, gain: 0.24, type: 'lowpass', f0: 1400, f1: 240, q: 0.8 });
    this._noise({ dur: 0.06, gain: 0.16, type: 'highpass', f0: 3800, f1: 6500, q: 0.7 });
  }

  hurt() {
    this._tone({ type: 'sawtooth', f0: 260, f1: 78, dur: 0.26, gain: 0.22 });
    this._noise({ dur: 0.16, gain: 0.18, type: 'lowpass', f0: 900, f1: 200, q: 0.8 });
  }

  jump() {
    this._tone({ type: 'sine', f0: 260, f1: 540, dur: 0.16, gain: 0.11 });
    this._noise({ dur: 0.1, gain: 0.05, type: 'bandpass', f0: 700, f1: 1800, q: 1.2 });
  }

  doubleJump() {
    this._tone({ type: 'sine', f0: 460, f1: 920, dur: 0.18, gain: 0.11 });
    this._tone({ type: 'triangle', f0: 920, f1: 1380, dur: 0.14, gain: 0.05, when: 0.03 });
  }

  land() {
    this._tone({ type: 'sine', f0: 100, f1: 44, dur: 0.12, gain: 0.2 });
    this._noise({ dur: 0.09, gain: 0.1, type: 'lowpass', f0: 700, f1: 160, q: 0.8 });
  }

  dash() {
    this._noise({ dur: 0.22, gain: 0.22, type: 'bandpass', f0: 2800, f1: 520, q: 1.6 });
    this._tone({ type: 'sine', f0: 900, f1: 320, dur: 0.16, gain: 0.05 });
  }

  spawn() {
    this._tone({ type: 'square', f0: 130, f1: 62, dur: 0.5, gain: 0.05 });
    this._noise({ dur: 0.45, gain: 0.07, type: 'highpass', f0: 2000, f1: 6000, q: 0.6 });
  }

  growl() {
    this._tone({ type: 'sawtooth', f0: 96, f1: 54, dur: 0.42, gain: 0.11 });
    this._tone({ type: 'square', f0: 140, f1: 70, dur: 0.3, gain: 0.04, when: 0.05 });
  }

  bossRoar() {
    this._tone({ type: 'sawtooth', f0: 82, f1: 34, dur: 1.25, gain: 0.32 });
    this._tone({ type: 'square', f0: 52, f1: 26, dur: 1.2, gain: 0.16, when: 0.08 });
    this._noise({ dur: 1.1, gain: 0.24, type: 'lowpass', f0: 900, f1: 140, q: 1.2 });
    this._tone({ type: 'sine', f0: 50, f1: 30, dur: 0.6, gain: 0.3, when: 0.45 });
  }

  slam() {
    this._tone({ type: 'sine', f0: 86, f1: 26, dur: 0.5, gain: 0.5 });
    this._noise({ dur: 0.46, gain: 0.4, type: 'lowpass', f0: 700, f1: 90, q: 0.8 });
    this._noise({ dur: 0.1, gain: 0.16, type: 'highpass', f0: 3000, f1: 1200, q: 0.8 });
  }

  death() {
    this._noise({ dur: 0.36, gain: 0.22, type: 'bandpass', f0: 1900, f1: 220, q: 1.1 });
    this._tone({ type: 'square', f0: 190, f1: 48, dur: 0.3, gain: 0.09 });
  }

  plungeImpact() {
    this._tone({ type: 'sine', f0: 100, f1: 24, dur: 0.65, gain: 0.55 });
    this._noise({ dur: 0.5, gain: 0.4, type: 'lowpass', f0: 1200, f1: 80, q: 0.8 });
    this._tone({ type: 'triangle', f0: 1400, f1: 300, dur: 0.25, gain: 0.08 });
  }

  comboBlip(n) {
    const f = 520 + Math.min(n, 20) * 28;
    this._tone({ type: 'triangle', f0: f, f1: f * 1.25, dur: 0.08, gain: 0.045 });
  }

  checkpoint() {
    this._tone({ type: 'sine', f0: 660, f1: 660, dur: 0.18, gain: 0.08 });
    this._tone({ type: 'sine', f0: 990, f1: 990, dur: 0.28, gain: 0.08, when: 0.12 });
    this._tone({ type: 'triangle', f0: 1320, f1: 1320, dur: 0.36, gain: 0.04, when: 0.2 });
  }

  waveClear() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._tone({ type: 'triangle', f0: f, f1: f, dur: 0.3, gain: 0.09, when: i * 0.085 });
    });
  }

  victory() {
    const notes = [293.66, 369.99, 440.0, 587.33, 739.99, 880.0];
    notes.forEach((f, i) => {
      this._tone({ type: 'triangle', f0: f, f1: f, dur: 1.4, gain: 0.08, when: i * 0.12, attack: 0.03 });
    });
    this._tone({ type: 'sine', f0: 73.42, f1: 73.42, dur: 2.4, gain: 0.14, when: 0.1, attack: 0.2 });
    this._tone({ type: 'sine', f0: 146.83, f1: 146.83, dur: 2.2, gain: 0.08, when: 0.25, attack: 0.2 });
  }

  defeat() {
    const notes = [293.66, 233.08, 196.0, 146.83];
    notes.forEach((f, i) => {
      this._tone({ type: 'sawtooth', f0: f, f1: f * 0.97, dur: 0.6, gain: 0.06, when: i * 0.18, attack: 0.03 });
    });
    this._tone({ type: 'sine', f0: 73.42, f1: 36.71, dur: 1.6, gain: 0.16 });
  }

  uiClick() {
    this._tone({ type: 'sine', f0: 720, f1: 960, dur: 0.07, gain: 0.06 });
  }

  // ------------------------------------------------------------------ 环境音
  startAmbience() {
    if (this.ambStarted || !this.ctx) return;
    this.ambStarted = true;
    try {
      const ctx = this.ctx;
      const wind = ctx.createBufferSource();
      wind.buffer = this.brownBuffer;
      wind.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 340;
      const g = ctx.createGain();
      g.gain.value = 0.34;
      wind.connect(lp);
      lp.connect(g);
      g.connect(this.ambGain);
      wind.start();

      const rain = ctx.createBufferSource();
      rain.buffer = this.whiteBuffer;
      rain.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2600;
      const rg = ctx.createGain();
      rg.gain.value = 0.055;
      rain.connect(hp);
      hp.connect(rg);
      rg.connect(this.ambGain);
      rain.start();
    } catch (err) {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------ 背景音乐
  startMusic() {
    const ctx = this.ensure();
    if (!ctx || this.musicOn) return;
    this.musicOn = true;
    this.step = 0;
    this.nextStepTime = ctx.currentTime + 0.12;
    this.musicTimer = setInterval(() => this._scheduleMusic(), 35);
  }

  _scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx || !this.musicOn) return;
    const stepDur = 60 / 96 / 4;
    while (this.nextStepTime < ctx.currentTime + 0.16) {
      const when = Math.max(0, this.nextStepTime - ctx.currentTime);
      this._scheduleStep(this.step, when);
      this.step++;
      this.nextStepTime += stepDur;
    }
  }

  _scheduleStep(globalStep, when) {
    const s = globalStep % 32;
    const i = s % 16;
    const bar = Math.floor(s / 16);
    const dest = this.musicGain;
    // 鼓：四拍底鼓 + 2/4 拍军鼓 + 八分踩镲
    if ([0, 4, 8, 12].includes(i)) {
      this._tone({ type: 'sine', f0: 138, f1: 44, dur: 0.2, gain: 0.3, when, dest });
      this._noise({ dur: 0.03, gain: 0.07, type: 'highpass', f0: 3000, f1: 2000, q: 0.8, when, dest });
    }
    if (i === 10 || i === 14) {
      this._tone({ type: 'sine', f0: 120, f1: 48, dur: 0.12, gain: 0.14, when, dest });
    }
    if (i === 4 || i === 12) {
      this._noise({ dur: 0.13, gain: 0.15, type: 'bandpass', f0: 1800, f1: 1200, q: 0.9, when, dest });
      this._tone({ type: 'triangle', f0: 190, f1: 120, dur: 0.08, gain: 0.06, when, dest });
    }
    if (i % 2 === 0) {
      this._noise({ dur: 0.035, gain: i % 4 === 2 ? 0.055 : 0.032, type: 'highpass', f0: 8200, f1: 7600, q: 0.8, when, dest });
    }
    // 低音：D 小调走向
    const bassPattern = [73.42, 73.42, 87.31, 73.42, 65.41, 65.41, 110.0, 65.41, 73.42, 73.42, 87.31, 110.0, 98.0, 98.0, 87.31, 82.41];
    if (i % 2 === 0) {
      const f = bassPattern[i];
      this._tone({ type: 'sawtooth', f0: f, f1: f, dur: 0.24, gain: 0.065, when, dest, attack: 0.01 });
      this._tone({ type: 'sine', f0: f / 2, f1: f / 2, dur: 0.26, gain: 0.055, when, dest });
    }
    // 琶音
    const arpPattern = [587.33, 698.46, 880.0, 1046.5, 880.0, 698.46, 659.25, 523.25, 587.33, 698.46, 880.0, 1174.66, 1046.5, 880.0, 783.99, 698.46];
    if (i % 2 === 1) {
      const f = arpPattern[i];
      this._tone({ type: 'triangle', f0: f, f1: f, dur: 0.17, gain: 0.022, when, dest, attack: 0.004 });
    }
    // 铺底和弦
    if (i === 0) {
      const chord = bar === 0 ? [146.83, 220.0, 349.23] : [130.81, 196.0, 329.63];
      chord.forEach((f) => {
        this._tone({ type: 'triangle', f0: f, f1: f, dur: 2.5, gain: 0.025, when, dest, attack: 0.6 });
      });
    }
  }
}
