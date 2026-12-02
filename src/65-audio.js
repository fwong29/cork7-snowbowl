/* ============================================================
   Cork7 AZ — audio. Everything is synthesised; no assets to load.
   ============================================================ */
(function (C7) {
  const { clamp, lerp } = C7.util;

  class Audio {
    constructor() { this.ctx = null; this.enabled = true; this.ready = false; }

    /** must be called from a user gesture */
    start() {
      if (this.ready || !this.enabled) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      if (ctx.state === 'suspended') ctx.resume();

      // one second of pink-ish noise, looped, drives both wind and snow
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.0990460;
        b1 = 0.96300 * b1 + w * 0.2965164;
        b2 = 0.57000 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
      }
      this.master = ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(ctx.destination);

      const mk = (type, freq, q, gain) => {
        const src = ctx.createBufferSource();
        src.buffer = buf; src.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = type; f.frequency.value = freq; f.Q.value = q;
        const g = ctx.createGain(); g.gain.value = gain;
        src.connect(f); f.connect(g); g.connect(this.master);
        src.start();
        return { src, f, g };
      };
      this.wind = mk('bandpass', 420, 0.7, 0);
      this.carve = mk('bandpass', 1750, 1.1, 0);
      this.ready = true;
    }

    update(dt, skier, airborne) {
      if (!this.ready) return;
      const t = this.ctx.currentTime;
      const spd = skier.speed;
      const windG = clamp(spd / 44, 0, 1) * (airborne ? 0.5 : 0.34);
      this.wind.g.gain.setTargetAtTime(windG, t, 0.12);
      this.wind.f.frequency.setTargetAtTime(lerp(300, 900, clamp(spd / 40, 0, 1)), t, 0.2);
      const carveG = airborne ? 0 : clamp(skier.sprayRate / 26, 0, 1) * 0.30;
      this.carve.g.gain.setTargetAtTime(carveG, t, 0.06);
      this.carve.f.frequency.setTargetAtTime(lerp(1200, 3000, clamp(spd / 34, 0, 1)), t, 0.2);
    }

    /** short synthesised one-shots */
    blip(kind, intensity = 1) {
      if (!this.ready) return;
      const ctx = this.ctx, t = ctx.currentTime;
      const g = ctx.createGain();
      g.connect(this.master);
      if (kind === 'land' || kind === 'crash') {
        const src = ctx.createBufferSource();
        const n = ctx.sampleRate * 0.4;
        const b = ctx.createBuffer(1, n, ctx.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.4);
        src.buffer = b;
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = kind === 'crash' ? 700 : 1400;
        src.connect(f); f.connect(g);
        g.gain.setValueAtTime(clamp(intensity, 0.2, 1) * (kind === 'crash' ? 0.75 : 0.42), t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
        src.start(t); src.stop(t + 0.42);
      } else {
        const o = ctx.createOscillator();
        o.type = kind === 'score' ? 'triangle' : 'sine';
        const base = kind === 'score' ? 620 : 300;
        o.frequency.setValueAtTime(base, t);
        o.frequency.exponentialRampToValueAtTime(base * (kind === 'score' ? 2.2 : 1.6), t + 0.16);
        o.connect(g);
        g.gain.setValueAtTime(0.16 * intensity, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
        o.start(t); o.stop(t + 0.3);
      }
    }

    setEnabled(on) {
      this.enabled = on;
      if (this.master) this.master.gain.value = on ? 0.55 : 0;
    }
  }

  C7.Audio = Audio;
})(window.C7);
