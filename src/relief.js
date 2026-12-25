// The slope charts: the whole race in profile, and the next two kilometres close up.
// Heights are the real ones in route.json; only the vertical scale is stretched, and the axis says so.
import { clamp } from './util.js';

const FONT = '"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';
/** Blue falls, grey is level, orange to red climbs. Limits in percent. */
export const BANDS = [[-6, '#2f7bff'], [-3, '#5ba4ee'], [-1, '#9cc4de'], [1, '#98a5a8'], [3, '#e8b48e'], [6, '#f58242'], [99, '#ff3d24']];
export const tone = (pct) => BANDS.find(([m]) => pct <= m)[1];
export const percent = (v) => `${v > 0.05 ? '+' : v < -0.05 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;

export class Relief {
  constructor(wide, near) { this.wide = wide; this.near = near; this.hover = null; }
  use(course, plan) { this.course = course; this.plan = plan; this.base = null; }

  #fit(c) {
    const w = c.clientWidth, h = c.clientHeight, px = Math.min(devicePixelRatio, 2);
    if (c.width !== Math.round(w * px) || c.height !== Math.round(h * px)) { c.width = Math.round(w * px); c.height = Math.round(h * px); if (c === this.wide) this.base = null; }
    const g = c.getContext('2d');
    g.setTransform(px, 0, 0, px, 0, 0); g.clearRect(0, 0, w, h);
    g.font = `12px ${FONT}`; g.textBaseline = 'alphabetic';
    return [g, w, h, px];
  }
  /** Metres along the race under this pixel of the big chart. */
  at(px) { return clamp((px - this.l) / (this.w - this.l - this.r), 0, 1) * this.course.total; }

  #backdrop(w, h, px) {
    const c = this.base = document.createElement('canvas'), R = this.course.relief, total = this.course.total, plan = this.plan;
    c.width = w * px; c.height = h * px;
    const g = c.getContext('2d');
    g.scale(px, px); g.font = `12px ${FONT}`;
    this.w = w; this.l = 44; this.r = 10;
    const lo = Math.floor((R.y[R.lo] - 8) / 50) * 50, hi = R.y[R.hi], top = 34, foot = h - 18;
    const X = this.X = (s) => this.l + (s / total) * (w - this.l - this.r), Y = this.Y = (y) => foot - ((y - lo) / (hi - lo)) * (foot - top);
    // altitude lines
    g.textAlign = 'right';
    for (let y = lo, st = hi - lo > 300 ? 100 : 50; y <= hi; y += st) {
      g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(this.l, Y(y), w - this.l - this.r, 1);
      g.fillStyle = 'rgba(255,255,255,.72)'; g.fillText(y === lo ? `${y} m` : y, this.l - 6, Y(y) + 4);
    }
    // the hill itself, coloured by how steep it is over each 100 m
    const every = 100;
    for (let s = 0; s < total; s += every) {
      const e = Math.min(total, s + every);
      g.beginPath(); g.moveTo(X(s), foot);
      for (let q = s; q <= e; q += 20) g.lineTo(X(q), Y(this.course.pose(q).y));
      g.lineTo(X(e) + 0.5, Y(this.course.pose(e).y)); g.lineTo(X(e) + 0.5, foot); g.closePath();
      const k = g.createLinearGradient(0, top, 0, foot), t = tone(this.course.slope(s, e) * 100);
      k.addColorStop(0, t); k.addColorStop(1, t + '66');
      g.fillStyle = k; g.fill();
    }
    g.beginPath();
    for (let i = 0; i < R.n; i++) g.lineTo(X(i * R.step), Y(R.y[i]));
    g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.lineJoin = 'round'; g.stroke();
    // kilometres, and the average slope of each one that is not level
    g.textAlign = 'center';
    const kmw = X(1000) - X(0), gap = kmw > 26 ? 1 : kmw > 13 ? 2 : 5;
    for (let k = 0; k * 1000 <= total; k += gap) { g.fillStyle = k % 5 ? 'rgba(255,255,255,.62)' : '#fff'; g.fillText(k, X(k * 1000), h - 4); }
    for (const st of plan.stations) { g.fillStyle = '#f3c33c'; g.beginPath(); g.arc(X(st.km * 1000), foot, 3.5, 0, 7); g.fill(); }
    // names of places, on two shelves so that they never touch
    const put = [];
    const shelf = (text, s, strong) => {
      const m = g.measureText(text).width / 2 + 6, x = clamp(X(s), this.l + m, w - this.r - m);
      for (const y of [12, 27]) if (!put.some((p) => p.y === y && Math.abs(p.x - x) < p.m + m)) {
        put.push({ x, y, m });
        g.fillStyle = strong ? '#fff' : 'rgba(255,255,255,.85)'; g.textAlign = 'center'; g.fillText(text, x, y);
        g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(s), y + 4); g.lineTo(X(s), Y(this.course.pose(s).y) - 2); g.stroke();
        return;
      }
    };
    g.font = `700 12px ${FONT}`;
    shelf(`最高 ${Math.round(R.y[R.hi])} m`, R.hi * R.step, true); shelf(`最低 ${Math.round(R.y[R.lo])} m`, R.lo * R.step, true);
    g.font = `12px ${FONT}`;
    for (const v of plan.sights) if (v.km > 0.5 && !/玄奘寺|折返點/.test(v.name)) shelf(v.name, v.km * 1000);
  }

  draw(s, slope) {
    const { course } = this;
    let [g, w, h, px] = this.#fit(this.wide);
    if (!w) return;
    if (!this.base) this.#backdrop(w, h, px);
    g.drawImage(this.base, 0, 0, w, h);
    const { X, Y } = this, foot = h - 18;
    g.fillStyle = 'rgba(4,20,28,.45)'; g.fillRect(this.l, 32, X(s) - this.l, foot - 32); // what is behind you
    const mark = (at, colour, text) => {
      const x = X(at), y = Y(course.pose(at).y);
      g.strokeStyle = colour; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x, foot); g.stroke();
      g.fillStyle = colour; g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, y, 5.5, 0, 7); g.fill(); g.stroke();
      if (!text) return;
      g.font = `700 13px ${FONT}`;
      const m = g.measureText(text).width + 16, bx = clamp(x - m / 2, 2, w - m - 2), by = clamp(y - 34, 30, foot);
      g.fillStyle = 'rgba(4,20,28,.92)'; g.beginPath(); g.roundRect(bx, by, m, 24, 6); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(text, bx + 8, by + 17);
    };
    mark(s, '#ffd23c');
    if (this.hover != null) { const q = this.hover; mark(q, '#ffffff', `${(q / 1000).toFixed(1)} 公里　海拔 ${Math.round(course.pose(q).y)} m　坡度 ${percent(course.slope(q - 50, q + 50) * 100)}`); }

    // the next two kilometres, 100 m to a block
    [g, w, h] = this.#fit(this.near);
    if (!w) return;
    const a = Math.min(s, course.total - 2000), b = a + 2000, l = 4, r = 40, x = (q) => l + ((q - a) / 2000) * (w - l - r), ys = [];
    for (let q = a; q <= b; q += 25) ys.push(course.pose(q).y);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    const span = Math.max(30, hi - lo), base = h - 18, top = 42, y = (v) => base - 6 - ((v - lo) / span) * (base - top - 6);
    const from = Math.ceil(a / 100) * 100, cut = [a];
    for (let q = from; q < b; q += 100) if (q > a) cut.push(q);
    cut.push(b);
    for (let i = 0; i < cut.length - 1; i++) {
      const [q0, q1] = [cut[i], cut[i + 1]], pct = course.slope(Math.floor(q0 / 100) * 100, Math.floor(q0 / 100) * 100 + 100) * 100;
      g.beginPath(); g.moveTo(x(q0), base);
      for (let q = q0; q < q1; q += 20) g.lineTo(x(q), y(course.pose(q).y));
      g.lineTo(x(q1) - 1, y(course.pose(q1).y)); g.lineTo(x(q1) - 1, base); g.closePath();
      g.fillStyle = tone(pct); g.fill();
    }
    g.beginPath(); ys.forEach((v, i) => g.lineTo(x(a + i * 25), y(v))); g.strokeStyle = '#fff'; g.lineWidth = 2.2; g.stroke();
    g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = `700 13px ${FONT}`;
    g.fillText('前方 2 公里', l, 13);
    // the steepest 200 m ahead, in words and on the slope
    let worst = 0, where = a;
    for (let q = a; q <= b - 200; q += 50) { const v = course.slope(q, q + 200); if (Math.abs(v) > Math.abs(worst)) { worst = v; where = q; } }
    g.font = `12px ${FONT}`; g.fillStyle = 'rgba(255,255,255,.85)';
    const rise = course.relief, sum = rise.up[Math.min(rise.n - 1, Math.round(b / 20))] - rise.up[Math.round(a / 20)];
    g.fillText(`爬升 ${Math.round(sum)} m，最陡 ${percent(worst * 100)}`, l + 78, 13);
    if (Math.abs(worst) > 0.02) {
      const cx = x(where + 100), cy = y(course.pose(where + 100).y);
      const t = percent(worst * 100), tx = clamp(cx, 30, w - r - 26), ty = Math.max(32, cy - 12);
      g.font = `700 13px ${FONT}`; g.textAlign = 'center';
      const m = g.measureText(t).width / 2 + 6;
      g.fillStyle = 'rgba(4,20,28,.9)'; g.beginPath(); g.roundRect(tx - m, ty - 14, m * 2, 19, 5); g.fill();
      g.fillStyle = '#fff'; g.fillText(t, tx, ty);
    }
    g.font = `12px ${FONT}`; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.8)';
    for (let q = Math.ceil(a / 500) * 500; q <= b; q += 500) if (x(q) < w - r - 4) { g.fillStyle = 'rgba(255,255,255,.8)'; g.fillText((q / 1000).toFixed(1), clamp(x(q), 12, w - 12), h - 4); }
    g.textAlign = 'left'; g.fillText(`${Math.round(ys.at(-1))} m`, w - r + 3, clamp(y(ys.at(-1)) + 4, 24, base));
    g.fillStyle = '#ffd23c'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(clamp(x(s), 7, w), y(course.pose(s).y), 6, 0, 7); g.fill(); g.stroke();
  }
}
