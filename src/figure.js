// The pictures in the lessons: five plain forms, drawn as SVG with every number written beside its mark.
const NS = 'http://www.w3.org/2000/svg', W = 460;
const TONE = ['#1fa0b0', '#d9773c'], INK = '#f4f7f6', SOFT = 'rgba(244,247,246,.74)', GRID = 'rgba(255,255,255,.16)', GOLD = '#f3c33c';
const ZONE = { ok: '#1fa0b0', mid: '#c79a2e', bad: '#c9532f' };

function svg(tag, props = {}, ...kids) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(props)) if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
  n.append(...kids.filter(Boolean));
  return n;
}
const label = (x, y, text, at = 'start', fill = INK, size = 14, more = {}) => svg('text', { x, y, text, fill, 'font-size': size, 'text-anchor': at, ...more });
const sheet = (h, name, kids) => svg('svg', { viewBox: `0 0 ${W} ${h}`, role: 'img', 'aria-label': name }, ...kids);
/** A bar square at its foot and rounded at its far end. */
const bar = (x, y, w, h, fill) => { const r = Math.min(4, w / 2); return svg('path', { d: `M${x} ${y}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${r - w}z`, fill }); };

const forms = {
  bars({ title, rows, unit, max }) {
    const out = [], room = W - 70;
    rows.forEach(([name, v], i) => {
      const y = i * 54;
      out.push(label(0, y + 15, name, 'start', SOFT), bar(0, y + 22, Math.max(6, (v / max) * room), 20, TONE[0]), label(Math.max(6, (v / max) * room) + 8, y + 38, `${v}${unit}`, 'start', INK, 16, { 'font-weight': 700 }));
    });
    return sheet(rows.length * 54 - 6, title, out);
  },
  stack({ title, keys, rows }) {
    const out = keys.map((k, i) => [svg('rect', { x: i * 190, y: 2, width: 13, height: 13, rx: 3, fill: TONE[i] }), label(i * 190 + 20, 14, k, 'start', SOFT)]).flat();
    rows.forEach(([name, [a, b]], i) => {
      const y = 30 + i * 58, x = (a / 100) * (W - 2);
      if (name) out.push(label(0, y + 13, name, 'start', SOFT));
      const top = name ? y + 20 : y;
      out.push(svg('rect', { x: 0, y: top, width: x, height: 28, fill: TONE[0] }), svg('rect', { x: x + 2, y: top, width: W - 2 - x, height: 28, fill: TONE[1] }),
        label(8, top + 20, `${a}%`, 'start', '#04161c', 16, { 'font-weight': 700 }), label(W - 8, top + 20, `${b}%`, 'end', '#04161c', 16, { 'font-weight': 700 }));
    });
    return sheet(rows[0][0] ? 30 + rows.length * 58 - 6 : 60, title, out);
  },
  line({ title, x: [x0, x1, xName], at, y: [y0, y1], ticks, series, mark, rule, cut }) {
    const H = 236, l = 40, r = W - 14, t = 24, b = H - 40, X = (v) => l + ((v - x0) / (x1 - x0)) * (r - l), Y = (v) => b - ((v - y0) / (y1 - y0)) * (b - t);
    const out = ticks.map((v) => [svg('line', { x1: l, x2: r, y1: Y(v), y2: Y(v), stroke: GRID }), label(l - 7, Y(v) + 5, v, 'end', SOFT, 13)]).flat();
    for (const v of at) { out.push(label(X(v), b + 19, String(v).replace('-', '−'), 'middle', SOFT, 13)); }
    out.push(label(r, H - 4, xName, 'end', SOFT, 13));
    if (rule) out.push(svg('line', { x1: l, x2: r, y1: Y(rule[0]), y2: Y(rule[0]), stroke: SOFT, 'stroke-dasharray': '5 5' }), label(l + 6, Y(rule[0]) - 6, rule[1], 'start', SOFT, 13));
    if (cut) out.push(svg('line', { x1: X(cut[0]), x2: X(cut[0]), y1: t - 6, y2: b, stroke: SOFT, 'stroke-dasharray': '5 5' }), label(X(cut[0]) - 6, t + 4, cut[1], 'end', SOFT, 13));
    series.forEach(([name, pts], i) => {
      out.push(svg('polyline', { points: pts.map(([a, v]) => `${X(a).toFixed(1)},${Y(Math.max(y0, Math.min(y1, v))).toFixed(1)}`).join(' '), fill: 'none', stroke: TONE[i], 'stroke-width': 3, 'stroke-linejoin': 'round' }));
      if (name) { const q = pts[Math.floor(pts.length * 0.7)]; out.push(label(X(q[0]), Y(q[1]) - 12, name, 'middle', INK, 14, { 'font-weight': 700, stroke: '#0b2c39', 'stroke-width': 4, 'paint-order': 'stroke' })); }
    });
    if (mark) {
      const px = X(Math.max(x0, Math.min(x1, mark[0]))), py = Y(Math.max(y0, Math.min(y1, mark[1]))), left = px > W * 0.75;
      out.push(svg('circle', { cx: px, cy: py, r: 8, fill: GOLD, stroke: '#0b2c39', 'stroke-width': 2 }), label(px + (left ? -13 : 13), py - 9, mark[2], left ? 'end' : 'start', GOLD, 16, { 'font-weight': 800, stroke: '#0b2c39', 'stroke-width': 4, 'paint-order': 'stroke' }));
    }
    return sheet(H, title, out);
  },
  scale({ title, range: [a, b], zones, ticks, mark }) {
    const X = (v) => ((Math.max(Math.min(v, Math.max(a, b)), Math.min(a, b)) - a) / (b - a)) * W, out = [];
    for (const [from, to, name, tone] of zones) out.push(svg('rect', { x: X(from) + 1, y: 40, width: X(to) - X(from) - 2, height: 26, fill: ZONE[tone] }), label((X(from) + X(to)) / 2, 112, name, 'middle', INK, 14));
    for (const [v, name] of ticks) out.push(label(X(v), 86, name, v === a ? 'start' : v === b ? 'end' : 'middle', SOFT, 13));
    if (mark) { const x = Math.max(9, Math.min(W - 9, X(mark[0]))); out.push(svg('path', { d: `M${x} 40l-8 -13h16z`, fill: GOLD }), label(Math.max(16, Math.min(W - 16, x)), 20, mark[1], 'middle', GOLD, 16, { 'font-weight': 800 })); }
    return sheet(118, title, out);
  },
  steps({ title, items }) {
    const out = [];
    items.forEach(([head, text, or], i) => {
      const y = i * 66;
      out.push(svg('rect', { x: 0, y, width: W, height: 48, rx: 8, fill: 'rgba(255,255,255,.1)' }), label(16, y + 30, head, 'start', INK, 16, { 'font-weight': 700 }), label(W - 16, y + 30, text, 'end', SOFT, 15));
      if (or) out.push(label(W / 2, y - 4, or, 'middle', SOFT, 14)); // the other branch, not the next step
      else if (i) out.push(svg('path', { d: `M${W / 2 - 8} ${y - 14}h16l-8 9z`, fill: SOFT }));
    });
    return sheet(items.length * 66 - 18, title, out);
  },
};

/** An element holding the picture, its title and its note. */
export function figure(p) {
  const n = document.createElement('figure'), t = document.createElement('figcaption');
  t.textContent = p.title;
  n.append(t, forms[p.kind](p));
  if (p.note) { const s = document.createElement('small'); s.textContent = p.note; n.append(s); }
  return n;
}
