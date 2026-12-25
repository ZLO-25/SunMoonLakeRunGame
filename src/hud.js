// The panels over the picture. Text only goes in through textContent.
import { GLYCOGEN, ITEMS, LEVELS, clock, pace, wallClock } from './sim.js';
import { clamp } from './util.js';

export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter(Boolean));
  return n;
}
const press = (b, on) => b.setAttribute('aria-pressed', on);

export class Hud {
  constructor(root, act) {
    this.root = root; this.act = act;
    root.append(this.load = el('div', { id: 'load' }, el('strong', { text: '日月潭環湖路跑' }), this.barBox = el('div', {}, this.bar = el('u')), this.loadText = el('span', { text: '準備中' })));
  }
  progress(p, t) { this.bar.style.width = `${Math.round(p * 100)}%`; this.loadText.textContent = t; }

  fail(message) { this.loadText.textContent = message; this.barBox.hidden = true; }

  // ---------- start ----------
  menu(state) {
    this.load.remove();
    this.sheet?.remove();
    const group = (label, key, options) => {
      const f = el('fieldset', {}, el('legend', { text: label })), box = el('div', { className: 'picks' });
      for (const [v, name, note] of options) {
        const b = el('button', { type: 'button', onclick: () => { state[key] = v; for (const c of box.children) press(c, c === b); this.act.option?.(key, v); if (key === 'race') { const y = this.sheet.scrollTop; this.menu(state); this.sheet.scrollTop = y; } } }, name, note && el('small', { text: note }));
        press(b, state[key] === v);
        box.append(b);
      }
      f.append(box);
      return f;
    };
    const loop = state.race !== 'full';
    const keys = [['↑ ↓', '加減強度'], ['← →', '左右移動'], ['1–9', '補給站拿東西'], ['G', '吃自己帶的能量膠'], ['Z X', '減慢、加快時間'], ['N', '跳到下一個景點'], ['C', '切換第一人稱、第三人稱'], ['V', '頭部晃動多或少'], ['H', '只看風景，收起介面'], ['空白鍵', '暫停'], ['拖曳滑鼠', '四處看風景']];
    this.root.append(this.sheet = el('section', { className: 'sheet', id: 'menu' }, el('div', { className: 'in' },
      el('h1', { text: loop ? '日月潭 29 公里環湖' : '日月潭全程馬拉松' }),
      el('p', { text: loop ? '11 月的清晨 06:35 從向山起跑，繞湖一圈，沿路看湖景、文武廟、慈恩塔與頭社盆地，11:05 前回到終點。你控制「強度」，速度由坡度和身體狀況決定。' : '42.195 公里，06:30 從向山起跑，先環湖，再下到水里折返，13:00 關門。你控制「強度」，速度由坡度和身體狀況決定。' }),
      group('跑哪一組', 'race', [['loop', '29 公里環湖', '繞湖一圈，風景最多'], ['full', '全馬 42.195 公里', '環湖後再折返水里方向']]),
      group('你的跑者', 'runner', [['m', '男跑者'], ['f', '女跑者']]),
      group('你是哪種跑者', 'level', Object.entries(LEVELS).map(([k, l]) => [k, l.name, `目標 ${clock(loop ? l.loop : l.goal).slice(0, 4)}，${l.note}`])),
      group('時間流速', 'speed', [[1, '真實速度', '最像真的在跑，按 N 跳到下一個景點'], [5, '5 倍', loop ? '約 45 分鐘跑完' : '約 1 小時 10 分'], [12, '12 倍', loop ? '約 20 分鐘' : '約 30 分鐘'], [30, '30 倍', loop ? '約 10 分鐘' : '約 15 分鐘']]),
      group('畫質', 'quality', [['low', '低'], ['mid', '中'], ['high', '高']]),
      el('button', { className: 'cta', type: 'button', text: '站上起跑線', onclick: (e) => this.act.start(e.currentTarget) }),
      el('div', { className: 'keys' }, ...keys.map(([k, t]) => el('span', {}, el('kbd', { text: k }), t))),
      el('p', { className: 'credit', text: '路線、坡度與建物取自 OpenStreetMap／Overture Maps（ODbL）、Copernicus DEM、SRTM；地表顏色取自 2025 年 11 月 Copernicus Sentinel-2 影像。人物為 MakeHuman（CC0），跑姿取自 CMU 動作捕捉資料庫（mocap.cs.cmu.edu，NSF EIA-0196217 資助）。非主辦單位作品，補給站確切位置為推估。' }))));
  }

  // ---------- race ----------
  race(course, race) {
    this.sheet?.remove();
    this.course = course; this.plan = race;
    const $ = (this.n = {});
    const gauge = (k, name) => [el('span', { text: name }), $[k + 'Box'] = el('i', {}, $[k] = el('u')), $[k + 'T'] = el('em', { className: 'num' })];
    this.live = [
      el('div', { id: 'time', className: 'panel' }, $.clock = el('b', { className: 'num' }), $.wall = el('span', { className: 'num' }), $.cut = el('div', { id: 'cut', className: 'num' })),
      el('div', { id: 'tools' },
        $.speeds = el('div', { className: 'row' }, ...[1, 5, 12, 30].map((v) => el('button', { type: 'button', text: `${v}×`, title: `時間 ${v} 倍`, onclick: () => this.act.speed(v) }))),
        el('div', { className: 'row' },
          el('button', { type: 'button', text: '下一個景點', title: '快轉到下一個景點前，途中自動補給 (N)', onclick: () => this.act.skip() }),
          $.scenic = el('button', { type: 'button', text: '景點慢行', title: '接近景點和補給站時自動放慢時間', onclick: () => this.act.scenic() }),
          el('button', { type: 'button', text: '視角', title: '第三人稱／第一人稱 (C)', onclick: () => this.act.camera() }),
          $.sound = el('button', { type: 'button', text: '聲音', onclick: () => this.act.sound() }),
          $.pause = el('button', { type: 'button', text: '暫停', onclick: () => this.act.pause() }))),
      $.sight = el('div', { id: 'sight', className: 'panel' }, $.sightName = el('strong'), $.sightText = el('span')),
      $.say = el('div', { id: 'say', className: 'panel', role: 'status' }),
      $.mini = el('div', { id: 'mini', className: 'num' }),
      $.map = el('canvas', { id: 'map', width: 380, height: 460 }),
      $.station = el('div', { id: 'station', className: 'panel' }),
      el('div', { id: 'pads' }, el('button', { type: 'button', text: '←', onclick: () => this.act.side(-1) }), el('button', { type: 'button', text: '→', onclick: () => this.act.side(1) })),
      el('div', { id: 'dash' },
        el('div', { id: 'body' }, ...gauge('gly', '肝醣'), ...gauge('water', '水分'), ...gauge('salt', '鹽分'), ...gauge('legs', '雙腿'), ...gauge('heat', '散熱'), ...gauge('res', '爆發力')),
        el('div', { id: 'pace' }, el('div', { className: 'big num' }, $.pace = el('span'), el('small', { text: '分/公里' })), $.sub = el('div', { className: 'sub num' }),
          el('div', { id: 'effort' }, el('button', { type: 'button', text: '−', title: '放慢', onclick: () => this.act.effort(-0.02) }),
            $.effort = el('input', { type: 'range', min: 30, max: 115, step: 1, 'aria-label': '強度', oninput: (e) => this.act.setEffort(e.target.value / 100) }),
            el('button', { type: 'button', text: '＋', title: '加快', onclick: () => this.act.effort(0.02) }))),
        el('div', { id: 'stat', className: 'num' }, $.km = el('div'), $.rank = el('div'), $.gel = el('button', { type: 'button', onclick: () => this.act.gel() })),
        $.profile = el('canvas', { id: 'profile' })),
    ];
    this.root.append(...this.live);
    $.sight.style.opacity = 0; $.say.style.opacity = 0; $.station.hidden = true;
    this.#mapBase();
  }
  #gauge(k, v, label, good = 0.5, bad = 0.25) {
    const x = clamp(v, 0, 1);
    this.n[k].style.width = `${x * 100}%`;
    this.n[k + 'Box'].className = x < bad ? 'low' : x < good ? 'mid' : '';
    this.n[k + 'T'].textContent = label;
  }
  update(g) {
    const $ = this.n, b = g.body, km = b.s / 1000;
    $.clock.textContent = clock(b.t); $.wall.textContent = `現在 ${wallClock(b.t, this.plan.start)}`;
    if (g.cut) {
      const left = g.cut.limit - b.t, eta = ((g.cut.km - km) * 1000) / Math.max(g.avg, 0.5);
      $.cut.textContent = `${g.cut.at} ${g.cut.label} 關門，還有 ${(g.cut.km - km).toFixed(1)} 公里、${clock(left)}`;
      $.cut.className = 'num' + (eta > left ? ' late' : '');
    }
    $.pace.textContent = pace(b.v);
    const slope = g.grade * 100;
    $.sub.textContent = `強度 ${Math.round(g.effort * 100)}%　心率 ${Math.round(b.hr)}　${slope > 0.7 ? '上坡' : slope < -0.7 ? '下坡' : '平路'} ${Math.abs(slope).toFixed(1)}%`;
    if (document.activeElement !== $.effort || Math.abs($.effort.value / 100 - g.effort) > 0.011) $.effort.value = Math.round(g.effort * 100);
    $.mini.textContent = `${pace(b.v)} 分/公里　${km.toFixed(2)} 公里　心率 ${Math.round(b.hr)}`;
    this.#gauge('gly', b.gly / GLYCOGEN, `${Math.round(b.gly)} 克`, 0.4, 0.16);
    this.#gauge('water', 1 - b.dry / 0.05, `${b.loss >= 0.05 ? '−' : ''}${Math.abs(b.loss).toFixed(1)} 升`, 0.6, 0.4);
    this.#gauge('salt', 1 - b.na / 4, b.na > 2.4 ? '偏低' : b.na > 1.5 ? '普通' : '足夠', 0.6, 0.4);
    this.#gauge('legs', 1 - b.legs / 1.05, `${Math.round((1 - clamp(b.legs / 1.05, 0, 1)) * 100)}%`, 0.5, 0.28);
    this.#gauge('heat', 1 - b.heat / 3, `${(37 + b.heat).toFixed(1)}°C`, 0.5, 0.3);
    this.#gauge('res', b.reserve, `${Math.round(b.reserve * 100)}%`, 0.5, 0.25);
    $.km.replaceChildren(el('b', { text: km.toFixed(2) }), ` / ${this.plan.length} 公里`);
    $.rank.textContent = `${this.plan.short} 第 ${g.rank} 名，預估完賽 ${clock(g.eta)}`;
    $.gel.textContent = `吃能量膠 (G)，剩 ${g.gels} 包`; $.gel.disabled = !g.gels;
    for (const c of $.speeds.children) press(c, parseInt(c.textContent) === g.speed);
    press($.scenic, g.scenic); press($.sound, g.sound); press($.pause, g.paused);
    $.pause.textContent = g.paused ? '繼續' : '暫停';
    this.#profile(b.s); this.#map(g);
  }
  say(text, bad = false) {
    const n = this.n.say;
    n.textContent = text; n.className = 'panel' + (bad ? ' bad' : ''); n.style.opacity = 1;
    clearTimeout(this.sayT); this.sayT = setTimeout(() => (n.style.opacity = 0), 4200);
  }
  /** Eyes shut for a moment while the clock runs on; `work` happens in the dark. */
  blink(text, work) {
    const n = el('div', { id: 'veil' }, el('span', { text }));
    this.root.append(n);
    requestAnimationFrame(() => (n.style.opacity = 1));
    setTimeout(() => { try { work(); } finally { n.style.opacity = 0; setTimeout(() => n.remove(), 700); } }, 420);
  }
  sight(v) {
    this.n.sightName.textContent = v.name; this.n.sightText.textContent = v.text; this.n.sight.style.opacity = 1;
    clearTimeout(this.sightT); this.sightT = setTimeout(() => (this.n.sight.style.opacity = 0), 9000);
  }
  /** Table of food; `advice` lists what the body is short of. */
  station(st, advice, taken) {
    const box = this.n.station;
    this.n.map.style.visibility = st ? 'hidden' : '';
    if (!st) { box.hidden = true; box.key = null; return; }
    const key = st.km + JSON.stringify(taken) + advice.join();
    if (box.key === key) return;
    box.key = key; box.hidden = false;
    const what = (f) => [f.ml && `水 ${f.ml} 毫升`, f.carb > 1 && `醣 ${f.carb} 克`, f.na > 40 && `鈉 ${f.na} 毫克`, f.cool && '降溫'].filter(Boolean).join('、');
    box.replaceChildren(el('h2', { text: `補給站 ${st.no}　${st.at}` }), el('p', { text: advice.length ? `你現在最缺：${advice.map((a) => ({ water: '水', carb: '醣', na: '鹽', cool: '降溫' })[a]).join('、')}` : '狀況不錯，簡單喝一口就好' }),
      el('div', { className: 'grid' }, ...st.items.map((id, i) => {
        const f = ITEMS[id], good = (advice.includes('water') && f.ml > 60) || (advice.includes('carb') && f.carb > 12) || (advice.includes('na') && f.na > 150) || (advice.includes('cool') && f.cool);
        return el('button', { type: 'button', className: good ? 'good' : '', onclick: () => this.act.take(id) }, `${i + 1}　${f.name}${taken[id] ? ` ×${taken[id]}` : ''}`, el('small', { text: `${what(f)}，${f.sec} 秒` }));
      })), el('button', { type: 'button', className: 'go', text: '繼續跑 (Enter)', onclick: () => this.act.leave() }));
  }

  #profile(s) {
    const c = this.n.profile, w = c.clientWidth, h = c.clientHeight, px = Math.min(devicePixelRatio, 2);
    if (!w) return;
    if (this.pw !== w || !this.pBase) {
      this.pw = w; c.width = w * px; c.height = h * px;
      this.pBase = document.createElement('canvas'); this.pBase.width = c.width; this.pBase.height = c.height;
      const g = this.pBase.getContext('2d'), X = (k) => 8 + (k / this.course.total) * (w - 16);
      g.scale(px, px);
      const ys = Array.from({ length: 241 }, (_, i) => this.course.pose((i / 240) * this.course.total).y), lo = Math.min(...ys), hi = Math.max(...ys);
      this.pY = (y) => 14 + (1 - (y - lo) / (hi - lo)) * (h - 30);
      g.beginPath(); g.moveTo(X(0), h - 13);
      ys.forEach((y, i) => g.lineTo(X((i / 240) * this.course.total), this.pY(y)));
      g.lineTo(X(this.course.total), h - 13); g.closePath(); g.fillStyle = 'rgba(120,200,190,.42)'; g.fill();
      g.font = '12px "Noto Sans TC",sans-serif'; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.85)';
      for (let k = 0; k <= 40; k += w < 700 ? 10 : 5) g.fillText(k, X(k * 1000), h - 1);
      for (const st of this.plan.stations) { const x = X(st.km * 1000); g.fillStyle = '#f3c33c'; g.beginPath(); g.arc(x, h - 13, 3, 0, 7); g.fill(); }
      if (w > 760) for (const v of this.plan.sights) if (['文武廟', '日月潭纜車', '玄奘寺', '頭社盆地', '折返點', '水社隧道'].includes(v.name)) { g.fillStyle = 'rgba(255,255,255,.9)'; g.textAlign = v.km > this.plan.total / 1000 - 2 ? 'right' : 'center'; g.fillText(v.name, v.km > this.plan.total / 1000 - 2 ? w - 4 : X(v.km * 1000), Math.max(11, this.pY(this.course.pose(v.km * 1000).y) - 4)); }
    }
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(this.pBase, 0, 0); g.scale(px, px);
    const x = 8 + (s / this.course.total) * (w - 16), y = this.pY(this.course.pose(s).y);
    g.strokeStyle = '#ff7a4d'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x, h - 13); g.stroke();
    g.fillStyle = '#ff7a4d'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
  }
  #mapBase() {
    const c = this.n.map, all = Object.values(this.course.roads).filter((q) => q.id !== 'spur' || this.plan.id === 'full');
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const q of all) for (let i = 0; i < q.n; i += 8) { x0 = Math.min(x0, q.x[i]); x1 = Math.max(x1, q.x[i]); z0 = Math.min(z0, q.z[i]); z1 = Math.max(z1, q.z[i]); }
    const k = Math.min((c.width - 50) / (x1 - x0), (c.height - 50) / (z1 - z0));
    this.mx = (x) => c.width / 2 + (x - (x0 + x1) / 2) * k; this.mz = (z) => c.height / 2 + (z - (z0 + z1) / 2) * k;
    this.mBase = document.createElement('canvas'); this.mBase.width = c.width; this.mBase.height = c.height;
    const g = this.mBase.getContext('2d');
    g.fillStyle = 'rgba(64,170,190,.55)';
    for (const [i, ring] of (this.shore ?? []).entries()) { g.beginPath(); for (let j = 0; j < ring.length; j += 2) g.lineTo(this.mx(ring[j]), this.mz(-ring[j + 1])); g.closePath(); g.globalCompositeOperation = i ? 'destination-out' : 'source-over'; g.fill(); }
    g.globalCompositeOperation = 'source-over'; g.strokeStyle = '#fff'; g.lineWidth = 5; g.lineJoin = 'round';
    for (const q of all) { const end = q.id === 'spur' ? this.course.turn / q.step : q.n; g.beginPath(); for (let i = 0; i < end; i += 4) g.lineTo(this.mx(q.x[i]), this.mz(q.z[i])); g.stroke(); }
    g.fillStyle = '#f3c33c';
    for (const st of this.plan.stations) { const p = this.course.pose(st.km * 1000); g.beginPath(); g.arc(this.mx(p.x), this.mz(p.z), 6, 0, 7); g.fill(); }
  }
  #map(g0) {
    const c = this.n.map, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height); g.drawImage(this.mBase, 0, 0);
    g.fillStyle = '#ff7a4d'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(this.mx(g0.x), this.mz(g0.z), 10, 0, 7); g.fill(); g.stroke();
  }

  // ---------- finish ----------
  finish(r) {
    for (const n of this.live) n.remove();
    const rows = r.splits.map((s) => el('tr', {}, el('td', { text: s === r.splits.at(-1) && r.ok ? '終點' : `${s.km} 公里` }), el('td', { text: wallClock(s.t, this.plan.start) }), el('td', { text: clock(s.t) }), el('td', { text: pace(s.v) }), el('td', { text: `${Math.round(s.gly)} 克` })));
    const eaten = Object.entries(r.taken).map(([k, n]) => `${ITEMS[k].name} ${n}`).join('、') || '什麼都沒吃';
    this.root.append(this.sheet = el('section', { className: 'sheet', id: 'done' }, el('div', { className: 'in' },
      el('h1', { text: r.ok ? '完賽！' : r.title }), el('p', { text: r.line }),
      el('div', { className: 'top num' }, ...[['成績', clock(r.t)], ['距離', `${r.ok ? this.plan.length : (r.s / 1000).toFixed(2)} 公里`], [`${this.plan.short} 名次`, r.ok ? `${r.rank} / ${r.size}` : '未完賽'], ['消耗', `${Math.round(r.kcal)} 大卡`]].map(([a, b]) => el('div', {}, a, el('b', { text: b })))),
      el('table', { className: 'num' }, el('tr', {}, ...['分段', '時刻', '累計', '區間配速', '剩餘肝醣'].map((t) => el('th', { text: t }))), ...rows),
      el('p', { text: `一路上吃了：${eaten}` }),
      el('strong', { text: '這場可以學到的事' }), el('ul', {}, ...r.tips.map((t) => el('li', { text: t }))),
      el('button', { className: 'cta', type: 'button', text: '再跑一次', onclick: () => this.act.again() }))));
  }
}
