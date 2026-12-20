// Procedural sound, no audio files: a puttering radial engine (sawtooth +
// sub oscillator through a lowpass), wind noise that follows airspeed,
// rain hiss, and small honest noises for rings, warnings and arrivals.
// Starts on the first user gesture, as browsers require.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws + a sine sub, lowpassed, gain by throttle.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
    this.oscSub = ctx.createOscillator(); this.oscSub.type = 'sine';
    const gB = ctx.createGain(); gB.gain.value = 0.35;
    const gSub = ctx.createGain(); gSub.gain.value = 0.8;
    this.oscA.connect(this.engineFilter);
    this.oscB.connect(gB).connect(this.engineFilter);
    this.oscSub.connect(gSub).connect(this.engineFilter);
    this.oscA.start(); this.oscB.start(); this.oscSub.start();

    // Wind + rain: looped white noise through bandpass / highpass.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const mkNoise = (type, freq) => {
      const src = ctx.createBufferSource();
      src.buffer = noise; src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type; filter.frequency.value = freq;
      const gain = ctx.createGain(); gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
      return gain;
    };
    this.windGain = mkNoise('bandpass', 700);
    this.rainGain = mkNoise('highpass', 2400);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  // Called every frame with the flight state.
  update(plane, weather, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 0.25 + plane.throttle * 0.95 : 0;
    const base = 46 + rpm * 74;
    this.oscA.frequency.setTargetAtTime(base, t, 0.08);
    this.oscB.frequency.setTargetAtTime(base * 1.007, t, 0.08);
    this.oscSub.frequency.setTargetAtTime(base / 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(320 + plane.throttle * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying ? 0.05 + plane.throttle * 0.13 : 0, t, 0.12);
    const wind = flying ? Math.min(0.22, Math.max(0, (plane.speed - 18)) * 0.004 + plane.buffet * 0.08) : 0;
    this.windGain.gain.setTargetAtTime(wind, t, 0.15);
    this.rainGain.gain.setTargetAtTime(flying && weather.rain ? 0.045 : 0, t, 0.3);
  }

  blip(freq, dur = 0.14, type = 'sine', gain = 0.16, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(g).connect(this.master);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  ring() { this.blip(880, 0.16, 'sine', 0.18); setTimeout(() => this.blip(1318, 0.22, 'sine', 0.15), 70); }
  warning() { this.blip(1560, 0.09, 'square', 0.05); }
  click() { this.blip(620, 0.05, 'triangle', 0.1); }
  clunk() { this.blip(120, 0.16, 'sine', 0.28, 52); }
  splash() { this.blip(300, 0.4, 'sine', 0.2, 90); }
  crash() {
    this.blip(90, 0.7, 'sawtooth', 0.3, 34);
    this.blip(240, 0.35, 'square', 0.14, 60);
  }
  fanfare() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.blip(f, 0.3, 'triangle', 0.16), i * 115));
  }
}
