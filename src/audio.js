/*
  Small procedural WebAudio soundscape. No files, no external dependencies.
  The context is created lazily on the first user gesture, per browser policy.
*/

const MUTE_KEY = "g0848-muted";

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.windGain = null;
    this.windFilter = null;
    this.droneGain = null;
    this.muted = this.readMuted();
    this.windState = 0;
    this.ambientState = false;
    this._crankAccumulator = 0;
    this._boundGesture = () => this.unlock();
    document.addEventListener("pointerdown", this._boundGesture, { once: true });
    document.addEventListener("keydown", this._boundGesture, { once: true });
  }

  readMuted() {
    try {
      return localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      return false;
    }
  }

  writeMuted() {
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? "1" : "0");
    } catch {
      // Storage can be unavailable in private contexts; sound still works.
    }
  }

  async unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.42;
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      this.master.connect(compressor);
      compressor.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer();
      this.buildWind();
      this.buildDrone();
    }
    if (this.ctx.state === "suspended") {
      try {
        await this.ctx.resume();
      } catch {
        // A suspended context is not fatal; later gestures can resume it.
      }
    }
  }

  createNoiseBuffer() {
    const length = Math.floor(this.ctx.sampleRate * 2);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[index] = last * 1.8;
    }
    return buffer;
  }

  buildWind() {
    if (!this.ctx) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 430;
    filter.Q.value = 0.7;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();

    this.windGain = gain;
    this.windFilter = filter;
  }

  buildDrone() {
    if (!this.ctx) return;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);
    this.droneGain = gain;

    const frequencies = [55, 82.5, 110.3];
    for (const [index, frequency] of frequencies.entries()) {
      const oscillator = this.ctx.createOscillator();
      oscillator.type = index === 0 ? "sine" : "triangle";
      oscillator.frequency.value = frequency;
      oscillator.detune.value = index * 4 - 4;
      const partial = this.ctx.createGain();
      partial.gain.value = index === 0 ? 0.15 : 0.035;
      oscillator.connect(partial);
      partial.connect(gain);
      oscillator.start();
    }
  }

  get ready() {
    return Boolean(this.ctx && this.master);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.writeMuted();
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.42, now, 0.04);
    }
    return this.muted;
  }

  toggleMuted() {
    return this.setMuted(!this.muted);
  }

  setAmbient(active) {
    this.ambientState = Boolean(active);
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    this.droneGain.gain.setTargetAtTime(active ? 0.055 : 0, now, 0.5);
  }

  setWind(phase, intensity = 0) {
    if (!this.ready) return;
    const target =
      phase === "lull"
        ? 0.15 + intensity * 0.16
        : phase === "warning"
          ? 0.045 + intensity * 0.07
          : 0.012;
    if (Math.abs(target - this.windState) < 0.006) return;
    this.windState = target;
    const now = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(target, now, 0.22);
    this.windFilter.frequency.setTargetAtTime(phase === "lull" ? 680 : 360, now, 0.3);
  }

  tone({ frequency, frequencyEnd = null, type = "sine", duration = 0.2, gain = 0.08, delay = 0, attack = 0.01 }) {
    if (!this.ready || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const oscillator = this.ctx.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, now);
    if (frequencyEnd) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, frequencyEnd), now + duration);
    }
    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(envelope);
    envelope.connect(this.master);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.03);
  }

  noiseBurst({ duration = 0.4, gain = 0.06, frequency = 900, delay = 0 }) {
    if (!this.ready || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(frequency, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, frequency * 0.35), now + duration);
    filter.Q.value = 0.9;
    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(gain, now + 0.02);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.master);
    source.start(now);
    source.stop(now + duration + 0.05);
  }

  click() {
    this.tone({ frequency: 540, frequencyEnd: 360, type: "triangle", duration: 0.08, gain: 0.035 });
  }

  select() {
    this.tone({ frequency: 780, type: "sine", duration: 0.12, gain: 0.028 });
    this.tone({ frequency: 1170, type: "sine", duration: 0.09, gain: 0.012, delay: 0.02 });
  }

  crankTick(speedRatio = 0.5) {
    if (!this.ready || this.muted) return;
    this._crankAccumulator += 1;
    if (this._crankAccumulator % 4 !== 0) return;
    this.noiseBurst({ duration: 0.035, gain: 0.012 + speedRatio * 0.02, frequency: 1500 });
    this.tone({
      frequency: 150 + speedRatio * 180,
      type: "square",
      duration: 0.025,
      gain: 0.008 + speedRatio * 0.008
    });
  }

  latchSuccess(precision = 0.6) {
    const root = 392;
    const notes = [1, 1.25, 1.5, 2];
    notes.forEach((ratio, index) => {
      this.tone({
        frequency: root * ratio,
        type: index === 3 ? "triangle" : "sine",
        duration: 0.7 - index * 0.06,
        gain: 0.035 + precision * 0.02,
        delay: index * 0.055
      });
    });
    this.noiseBurst({ duration: 0.35, gain: 0.02, frequency: 2400 });
  }

  latchFail() {
    this.tone({ frequency: 150, frequencyEnd: 82, type: "triangle", duration: 0.22, gain: 0.05 });
    this.noiseBurst({ duration: 0.12, gain: 0.018, frequency: 240 });
  }

  gustWarning() {
    this.noiseBurst({ duration: 1.2, gain: 0.024, frequency: 700 });
    this.tone({ frequency: 196, frequencyEnd: 174, type: "sine", duration: 1.1, gain: 0.02 });
  }

  gustLull() {
    this.noiseBurst({ duration: 1.5, gain: 0.05, frequency: 420 });
    this.tone({ frequency: 98, frequencyEnd: 72, type: "sine", duration: 1.6, gain: 0.035 });
  }

  gustClear() {
    this.tone({ frequency: 330, frequencyEnd: 440, type: "sine", duration: 0.5, gain: 0.024 });
  }

  stallAlarm() {
    this.tone({ frequency: 110, type: "sawtooth", duration: 0.16, gain: 0.025 });
    this.tone({ frequency: 110, type: "sawtooth", duration: 0.16, gain: 0.025, delay: 0.22 });
  }

  win() {
    const notes = [392, 494, 587, 784, 988];
    notes.forEach((frequency, index) => {
      this.tone({
        frequency,
        type: "triangle",
        duration: 0.85,
        gain: 0.045,
        delay: index * 0.11
      });
    });
    this.tone({ frequency: 196, type: "sine", duration: 2.2, gain: 0.02, delay: 0.2 });
  }

  lose() {
    const notes = [330, 262, 208, 156];
    notes.forEach((frequency, index) => {
      this.tone({
        frequency,
        frequencyEnd: frequency * 0.9,
        type: "triangle",
        duration: 0.55,
        gain: 0.04,
        delay: index * 0.13
      });
    });
  }
}
