// Sound made on the spot: footfalls, breath, birds, wind and people at the tables.
export class Sound {
  constructor() { this.on = true; }
  start() {
    if (this.ctx) return;
    const A = window.AudioContext ?? window.webkitAudioContext;
    if (!A) return;
    const c = (this.ctx = new A());
    this.out = c.createGain(); this.out.gain.value = 0.55; this.out.connect(c.destination);
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const loop = (type, f, q) => {
      const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
      s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0;
      s.connect(b).connect(g).connect(this.out); s.start();
      return { b, g };
    };
    this.wind = loop('lowpass', 420, 0.4);
    this.people = loop('bandpass', 900, 0.8);
    this.nextBird = c.currentTime + 1;
  }
  #hit(freq, dur, gain, q = 1.2, at = 0) {
    const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + at;
    s.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = freq; b.Q.value = q;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(b).connect(g).connect(this.out); s.start(t, Math.random() * 1.5, dur + 0.05);
  }
  step(hard) { if (this.ctx && this.on) { this.#hit(150, 0.09, 0.5 * hard, 0.9); this.#hit(1700, 0.045, 0.09 * hard, 0.7); } }
  breath(depth, out) { if (this.ctx && this.on) this.#hit(out ? 780 : 1250, 0.34, 0.035 * depth, 1.6); }
  cup() { if (this.ctx && this.on) { this.#hit(2600, 0.06, 0.2, 3); this.#hit(1900, 0.09, 0.12, 3, 0.08); } }
  chime(up = true) {
    if (!this.ctx || !this.on) return;
    [0, 0.13].forEach((d, i) => {
      const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + d;
      o.type = 'sine'; o.frequency.value = (up ? [660, 990] : [520, 390])[i];
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.13, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.7);
      o.connect(g).connect(this.out); o.start(t); o.stop(t + 0.75);
    });
  }
  ambient(forest, crowd, speed) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, on = this.on ? 1 : 0;
    this.out.gain.setTargetAtTime(on * 0.55, t, 0.1);
    this.wind.g.gain.setTargetAtTime(0.035 + 0.02 * speed, t, 0.5);
    this.people.g.gain.setTargetAtTime(0.05 * crowd, t, 0.4);
    this.people.b.frequency.setTargetAtTime(760 + 380 * Math.sin(t * 2.3) * Math.sin(t * 0.7), t, 0.2);
    if (t > this.nextBird && on) {
      this.nextBird = t + 0.7 + Math.random() * 4 / Math.max(0.15, forest);
      const base = 2100 + Math.random() * 2400, n = 2 + Math.floor(Math.random() * 5);
      for (let i = 0; i < n; i++) {
        const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner?.(), at = t + i * (0.09 + Math.random() * 0.08);
        o.frequency.setValueAtTime(base * (1 + Math.random() * 0.25), at); o.frequency.exponentialRampToValueAtTime(base * (0.8 + Math.random() * 0.5), at + 0.07);
        g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.022 * forest, at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
        if (p) { p.pan.value = Math.random() * 1.6 - 0.8; o.connect(g).connect(p).connect(this.out); } else o.connect(g).connect(this.out);
        o.start(at); o.stop(at + 0.1);
      }
    }
  }
}
