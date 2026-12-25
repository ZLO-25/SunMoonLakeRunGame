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
    this.nextBird = this.nextMate = c.currentTime + 1;
    // the ring of a tunnel: a second and a half of fading noise
    const n = Math.floor(c.sampleRate * 1.5), ir = c.createBuffer(2, n, c.sampleRate), v = c.createConvolver();
    for (let k = 0; k < 2; k++) { const q = ir.getChannelData(k); for (let i = 0; i < n; i++) q[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3; }
    v.buffer = ir; this.echo = c.createGain(); this.echo.gain.value = 0;
    this.out.connect(v).connect(this.echo).connect(c.destination);
  }
  #pan(x) {
    const p = this.ctx.createStereoPanner?.();
    if (!p) return this.out;
    p.pan.value = x; p.connect(this.out);
    return p;
  }
  #hit(freq, dur, gain, q = 1.2, at = 0, to = this.out) {
    const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + at;
    s.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = freq; b.Q.value = q;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(b).connect(g).connect(to); s.start(t, Math.random() * 1.5, dur + 0.05);
  }
  /** side: -1 left foot, 1 right foot. A heel on tarmac: a dull thump, the slap of the sole, a little grit. */
  step(hard, side = 0, near = 1) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = c.currentTime + 0.002, p = this.#pan(Math.max(-1, Math.min(1, side * 0.28))), o = c.createOscillator(), g = c.createGain(), r = 0.88 + Math.random() * 0.24;
    o.frequency.setValueAtTime(118 * r, t); o.frequency.exponentialRampToValueAtTime(52, t + 0.07);
    g.gain.setValueAtTime(0.34 * hard * near, t); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.10);
    o.connect(g).connect(p); o.start(t); o.stop(t + 0.12);
    this.#hit(820 * r, 0.055, 0.20 * hard * near, 0.8, 0.004, p);
    this.#hit(3600 * r, 0.05, 0.045 * hard * near, 0.6, 0.012, p);
    this.#hit(2300 * r, 0.09, 0.028 * hard * near, 0.7, 0.10, p); // toe-off
  }
  breath(depth, out) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = c.currentTime, len = out ? 0.46 : 0.38;
    for (const [f, q, v] of out ? [[520, 1.4, 0.055], [1350, 2.2, 0.022]] : [[1500, 1.6, 0.026], [2700, 2.4, 0.012]]) {
      const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise; b.type = 'bandpass'; b.Q.value = q;
      b.frequency.setValueAtTime(f * (out ? 1.15 : 0.85), t); b.frequency.linearRampToValueAtTime(f * (out ? 0.8 : 1.2), t + len);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v * depth, t + len * 0.35); g.gain.linearRampToValueAtTime(0.0001, t + len);
      s.connect(b).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + len + 0.02);
    }
  }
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
  hush() { if (this.ctx) this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2); }
  ambient(forest, crowd, speed, { near = 0, tunnel = false } = {}) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, on = this.on ? 1 : 0;
    this.out.gain.setTargetAtTime(on * 0.55, t, 0.1);
    this.wind.g.gain.setTargetAtTime(Math.min(0.42, 0.035 + 0.02 * speed), t, 0.5);
    this.people.g.gain.setTargetAtTime(0.05 * crowd, t, 0.4);
    this.people.b.frequency.setTargetAtTime(760 + 380 * Math.sin(t * 2.3) * Math.sin(t * 0.7), t, 0.2);
    this.echo.gain.setTargetAtTime(tunnel ? 0.5 : 0, t, 0.3);
    if (tunnel) forest = 0.02;
    if (near > 0 && on && t > this.nextMate) { // the patter of the people around you
      this.nextMate = t + (0.36 + Math.random() * 0.12) / Math.min(near, 5);
      this.step(0.8, (Math.random() - 0.5) * 6, 0.10 + 0.14 * Math.random());
    }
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
