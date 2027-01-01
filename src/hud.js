// The panels over the picture. Text only goes in through textContent.
import { GLYCOGEN, ITEMS, LEVELS, clock, pace, wallClock } from './sim.js';
import { BANDS, Relief, percent } from './relief.js';
import { clamp } from './util.js';
import { LESSONS, lesson } from './coach.js';
import { figure } from './figure.js';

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
/** New text on a button only when it differs: WebKit drops a click whose text was swapped between press and release. */
const put = (b, t) => { if (b.textContent !== t) b.textContent = t; };
const press = (b, on) => b.setAttribute('aria-pressed', on);
/** Every control in one place: the title page and the help sheet both read from here. */
export const KEYS = [
  ['跑步', [['↑ ↓', '加減強度，開外掛配速時改成加減速'], ['← →', '往左、往右移動'], ['1–9', '在補給站拿東西，Enter 繼續跑'], ['G', '吃一包自己帶的能量膠']]],
  ['看風景', [['拖曳滑鼠', '轉頭看四周'], ['N', '跳到下一個景點'], ['C', '換成自己的眼睛或後方視角'], ['V', '頭部晃動多或少'], ['H', '收起全部介面，再按一次回來']]],
  ['時間與系統', [['Z X', '時間變慢、變快'], ['空白鍵', '暫停、繼續'], ['M', '聲音開關'], ['B', '打開外掛面板'], ['?', '看這份操作說明'], ['K', '跑步教室：看現在這件事的原理'], ['Esc', '選單：繼續、重來、回首頁']]],
];
/** The same for a phone, where there are no keys. */
const TOUCH = [
  ['跑步', [['− ＋', '加減強度，也可以拉中間的滑桿'], ['← →', '往左、往右移動'], ['補給站', '點想拿的東西，再點「繼續跑」']]],
  ['看風景', [['收起面板', '只留風景，再點「打開面板」就回來'], ['點一下畫面', '和上面那顆按鈕一樣'], ['拖曳畫面', '轉頭看四周，不會叫出面板'], ['下一個景點', '快轉到下一個景點前']]],
  ['時間與系統', [['1× 5×', '時間變慢、變快'], ['選單', '繼續跑、跑步教室、操作說明、外掛、回首頁'], ['×', '關掉景點和教練的卡片']]],
];
export const touch = globalThis.matchMedia?.('(pointer: coarse)').matches;
const table = () => el('div', { className: 'keys' }, ...(touch ? TOUCH : KEYS).map(([t, list]) => el('div', {}, el('strong', { text: t }), ...list.map(([k, v]) => el('span', {}, el('kbd', { text: k }), v)))));
const PACES = [[0, '照體力跑'], [240, '4:00'], [180, '3:00'], [120, '2:00'], [60, '1:00'], [30, '0:30'], [10, '0:10']];
const HOURS = [[null, '跟著比賽'], [6.35, '日出 06:20'], [8.5, '早晨 08:30'], [12, '正午 12:00'], [16.9, '夕陽 16:55']];
const WEATHER = [[null, '跟著早晨'], ['clear', '大晴天'], ['cloudy', '多雲'], ['fog', '濃霧']];
// the pace slider runs evenly in ratio, 10:00 a kilometre on the left to 0:10 on the right
const toSlider = (p) => Math.round((Math.log(600 / p) / Math.log(60)) * 100), fromSlider = (v) => Math.round(600 / 60 ** (v / 100));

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
    this.root.append(this.sheet = el('section', { className: 'sheet', id: 'menu' }, el('div', { className: 'in' },
      el('h1', { text: loop ? '日月潭 29 公里環湖' : '日月潭全程馬拉松' }),
      el('p', { text: loop ? '11 月的清晨 06:35 從向山起跑，繞湖一圈，沿路看湖景、文武廟、慈恩塔與頭社盆地，11:05 前回到終點。你控制「強度」，速度由坡度和身體狀況決定。' : '42.195 公里，06:30 從向山起跑，先環湖，再下到水里折返，13:00 關門。你控制「強度」，速度由坡度和身體狀況決定。' }),
      group('跑哪一組', 'race', [['loop', '29 公里環湖', '繞湖一圈，風景最多'], ['full', '全馬 42.195 公里', '環湖後再折返水里方向']]),
      group('你的跑者', 'runner', [['m', '男跑者'], ['f', '女跑者']]),
      group('你是哪種跑者', 'level', Object.entries(LEVELS).map(([k, l]) => [k, l.name, `目標 ${clock(loop ? l.loop : l.goal).slice(0, 4)}，${l.note}`])),
      group('時間流速', 'speed', [[1, '真實速度', '最像真的在跑，按 N 跳到下一個景點'], [5, '5 倍', loop ? '約 45 分鐘跑完' : '約 1 小時 10 分'], [12, '12 倍', loop ? '約 20 分鐘' : '約 30 分鐘'], [30, '30 倍', loop ? '約 10 分鐘' : '約 15 分鐘']]),
      group('外掛', 'cheat', [[false, '關閉', '靠體力和補給完賽'], [true, '開啟', '每公里 2 分鐘、不會累、不關門，比賽中按 B 隨時調整']]),
      group('畫質', 'quality', [['low', '低'], ['mid', '中'], ['high', '高']]),
      el('div', { className: 'go' },
        state.held && el('button', { className: 'cta back', type: 'button', onclick: () => this.act.resume() }, '接著跑', el('small', { text: state.held })),
        el('button', { className: 'cta', type: 'button', text: state.held ? '重新起跑' : '站上起跑線', onclick: (e) => this.act.start(e.currentTarget) }),
        el('button', { className: 'school', type: 'button', onclick: () => this.school() }, '跑步教室', el('small', { text: `${LESSONS.length} 堂課，看懂身體在做什麼` }))),
      table(),
      el('p', { className: 'credit', text: '路線與建物取自 OpenStreetMap／Overture Maps（ODbL）。坡度取自 Copernicus DEM 與 SRTM 衛星高度，再用兩支參賽影片中跑錶顯示的海拔校正。地表顏色取自 2025 年 11 月 Copernicus Sentinel-2 影像。人物為 MakeHuman（CC0），跑姿取自 CMU 動作捕捉資料庫（mocap.cs.cmu.edu，NSF EIA-0196217 資助）。非主辦單位作品，補給站確切位置為推估。' }))));
  }

  // ---------- race ----------
  race(course, race) {
    this.sheet?.remove(); this.leave(); this.close(); this.sightUntil = 0;
    this.course = course; this.plan = race;
    const $ = (this.n = {});
    const gauge = (k, name) => [el('span', { text: name }), $[k + 'Box'] = el('i', {}, $[k] = el('u')), $[k + 'T'] = el('em', { className: 'num' })];
    const x = (title, off) => el('button', { type: 'button', className: 'x', text: '×', title, 'aria-label': title, onclick: off });
    this.live = [
      el('div', { id: 'time', className: 'panel' }, $.clock = el('b', { className: 'num' }), $.wall = el('span', { className: 'num' }), $.cut = el('div', { id: 'cut', className: 'num' })),
      // on a phone two buttons stay in the same corner all race long: the panels, and everything else
      touch ? el('div', { id: 'corner' }, $.stow = el('button', { type: 'button', onclick: () => this.act.stow() }), el('button', { type: 'button', text: '選單', onclick: () => this.pauseMenu() }))
      : el('div', { id: 'corner' },
        el('button', { type: 'button', text: '回首頁', title: '回到首頁，這場會保留，可以接著跑', onclick: () => this.act.home() }),
        el('button', { type: 'button', text: '跑步教室', title: '看現在這件事的原理 (K)', onclick: () => this.act.learn() }),
        el('button', { type: 'button', text: '操作說明', title: '看所有按鍵 (?)', onclick: () => this.help() }),
        $.cheat = el('button', { type: 'button', text: '外掛', title: '配速、體力、傳送、時刻、天氣 (B)', onclick: () => this.cheats() })),
      el('div', { id: 'tools' },
        $.speeds = el('div', { className: 'row' }, ...[1, 5, 12, 30].map((v) => el('button', { type: 'button', text: `${v}×`, title: `時間 ${v} 倍`, onclick: () => this.act.speed(v) }))),
        el('div', { className: 'row' },
          el('button', { type: 'button', text: '下一個景點', title: '快轉到下一個景點前，途中自動補給 (N)', onclick: () => this.act.skip() }),
          $.scenic = el('button', { type: 'button', text: '景點慢行', title: '接近景點和補給站時自動放慢時間', onclick: () => this.act.scenic() }),
          el('button', { type: 'button', text: '視角', title: '第三人稱／第一人稱 (C)', onclick: () => this.act.camera() }),
          $.sound = el('button', { type: 'button', text: '聲音', onclick: () => this.act.sound() }),
          $.pause = el('button', { type: 'button', text: '暫停', onclick: () => this.act.pause() }))),
      $.sight = el('div', { id: 'sight', className: 'panel' }, $.sightName = el('strong'), $.sightText = el('span'), x('關掉景點卡片', () => this.hushSight())),
      $.coach = el('div', { id: 'coach', className: 'panel' }, $.advice = el('button', { type: 'button', title: '看原理 (K)', onclick: () => this.act.learn() }), x('關掉教練提示', () => this.hushCoach())),
      $.resume = el('button', { id: 'resume', className: 'cta', type: 'button', onclick: () => this.act.pause() }, '繼續跑', el('small', { text: '現在暫停中' })),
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
        el('div', { id: 'relief' },
          el('div', { className: 'key num' }, $.climb = el('span'), el('span', { className: 'bands' }, ...BANDS.map(([m, c], i) => el('i', { style: `background:${c}`, title: i ? `${BANDS[i - 1][0]}% 到 ${m === 99 ? '更陡' : `${m}%`}` : '陡下坡，超過 −6%' })), el('em', { text: '下坡　平路　上坡' }))),
          $.profile = el('canvas', { id: 'profile', role: 'img', 'aria-label': '全程坡度圖' }), $.ahead = el('canvas', { id: 'ahead', role: 'img', 'aria-label': '前方兩公里坡度圖' }))),
    ];
    this.relief = new Relief($.profile, $.ahead); this.relief.use(course, race);
    const spot = (e) => this.relief.at(e.clientX - $.profile.getBoundingClientRect().left);
    $.profile.addEventListener('pointermove', (e) => (this.relief.hover = spot(e)));
    $.profile.addEventListener('pointerleave', () => (this.relief.hover = null));
    $.profile.addEventListener('click', (e) => this.act.jump(spot(e)));
    this.root.append(...this.live);
    $.say.style.opacity = 0; $.station.hidden = $.coach.hidden = $.resume.hidden = true;
    this.#mapBase();
  }
  leave() { for (const n of this.live ?? []) n.remove(); this.live = null; this.panel?.remove(); this.panel = null; }

  // ---------- sheets over the race; the race waits while one is open ----------
  #over(title, ...kids) {
    this.close();
    this.root.append(this.open = el('section', { id: 'over', role: 'dialog', 'aria-label': title, onclick: (e) => { if (e.target === this.open) this.close(); } }, el('div', { className: 'in' }, el('header', {}, el('h2', { text: title }), el('button', { type: 'button', className: 'x', text: '關閉', title: '關閉 (Esc)', onclick: () => this.close() })), ...kids)));
    this.open.querySelector('.cta')?.focus({ preventScroll: true });
  }
  /** Returns true when something was open. */
  close() { const was = this.open; was?.remove(); this.open = null; return !!was; }
  help() {
    if (this.open?.dataset.kind === 'help') { this.close(); return; }
    this.#over('操作說明', el('p', { text: '你控制的是「強度」，速度由強度、坡度和身體狀況決定。左下角任何一條變黃或變紅，就到下一個補給站補那一項。' }), table(),
      el('p', { text: '下方大圖是全程坡度，顏色越紅代表上坡越陡、越藍代表下坡越陡；滑鼠移上去看每一點的海拔與坡度，開外掛後點一下就能傳送過去。', hidden: touch }),
      el('button', { className: 'cta', type: 'button', text: this.live ? '繼續跑' : '關閉', onclick: () => this.close() }));
    this.open.dataset.kind = 'help';
  }
  pauseMenu() {
    this.#over('先休息一下', el('p', { text: '回首頁也不會丟掉這場，首頁會多一個「接著跑」。' }),
      el('div', { className: 'stack' }, el('button', { className: 'cta', type: 'button', text: '繼續跑', onclick: () => this.close() }),
        el('button', { type: 'button', text: '跑步教室', onclick: () => this.school() }),
        el('button', { type: 'button', text: '操作說明', onclick: () => this.help() }),
        el('button', { type: 'button', text: '外掛', onclick: () => { this.close(); this.cheats(true); } }),
        el('button', { type: 'button', text: '從起點重新跑', onclick: () => { this.close(); this.act.again(); } }),
        el('button', { type: 'button', text: '回首頁', onclick: () => { this.close(); this.act.home(); } })));
  }
  // ---------- the running school ----------
  /** Every lesson, the ones met in this race marked. */
  school() {
    const met = this.act.met(), on = this.act.coaching(), groups = [...new Set(LESSONS.map((q) => q.group))];
    this.#over('跑步教室', el('p', { text: `跑步時身體裡在發生什麼、為什麼、該怎麼做。跑到對的時候，教練會跳出一句話，${touch ? '點它' : '按 K '}就能暫停下來看原理。` }),
      ...groups.flatMap((t) => [el('h3', { text: t }), el('div', { className: 'lessons' }, ...LESSONS.filter((q) => q.group === t).map((q) => el('button', { type: 'button', onclick: () => this.lesson(q.id) }, q.title, met.includes(q.id) && el('small', { text: '這場遇到過' }))))]),
      el('p', { className: 'credit', text: '內容依論文與學會聲明整理，每一堂下面都有來源。這是教學，不是醫療建議；有慢性病、正在用藥或身體不舒服，請先問醫師。' }),
      el('div', { className: 'stack' }, el('button', { className: 'cta', type: 'button', text: this.live ? '繼續跑' : '關閉', onclick: () => this.close() }),
        (() => { const b = el('button', { type: 'button', text: `跑步時的教練提示：${on ? '開' : '關'}`, onclick: () => { this.act.setCoaching(!on); this.school(); } }); press(b, on); return b; })()));
    this.open.dataset.kind = 'school';
  }
  lesson(id) {
    const q = lesson(id), g = this.act.runner(), i = LESSONS.indexOf(q), go = (d) => this.lesson(LESSONS[(i + d + LESSONS.length) % LESSONS.length].id);
    const list = (items) => el('ul', {}, ...items.map((t) => el('li', { text: t })));
    this.#over(q.title,
      el('div', { className: 'lesson' },
        el('div', {},
          g && q.now && el('dl', { className: 'num' }, ...(g.fake ? [['外掛配速中', '身體數字先不算數']] : q.now(g)).map(([a, b]) => el('div', {}, el('dt', { text: a }), el('dd', { text: b })))),
          el('h3', { text: '為什麼' }), ...q.why.map((t) => el('p', { text: t })),
          el('h3', { text: '怎麼做' }), list(q.todo)),
        el('div', {}, figure(q.pic(g && !g.fake ? g : null)),
          el('blockquote', {}, el('small', { text: '一句話講給別人聽' }), q.teach),
          el('p', { className: 'credit' }, '來源：', ...q.src.flatMap(([t, url], k) => [k ? '、' : '', el('a', { href: url, target: '_blank', rel: 'noopener', text: t })])))),
      el('div', { className: 'stack' }, el('button', { className: 'cta', type: 'button', text: this.live ? '繼續跑' : '關閉', onclick: () => this.close() }),
        el('button', { type: 'button', text: '上一堂', onclick: () => go(-1) }), el('button', { type: 'button', text: '下一堂', onclick: () => go(1) }), el('button', { type: 'button', text: '全部課程', onclick: () => this.school() })));
    this.open.dataset.kind = 'lesson';
    this.hushCoach();
  }
  /** One sentence from the coach, for as long as it takes to read it. */
  coach(q) {
    const n = this.n.coach;
    this.n.advice.replaceChildren(el('small', { text: '教練' }), el('strong', { text: q.title }), el('span', { text: q.tip }), touch ? el('em', { text: '點這裡暫停，看原理' }) : el('em', {}, el('kbd', { text: 'K' }), ' 暫停，看原理'));
    n.hidden = false;
    clearTimeout(this.coachT); this.coachT = setTimeout(() => this.hushCoach(), 15000);
  }
  hushCoach() { clearTimeout(this.coachT); if (!this.n || this.n.coach.hidden) return; this.n.coach.hidden = true; this.cardGone = performance.now(); }
  hushSight() { clearTimeout(this.sightT); this.sightUntil = 0; if (!this.n?.sight.classList.contains('on')) return; this.n.sight.classList.remove('on'); this.cardGone = performance.now(); }
  /** Is a card from a sight or the coach up? */
  carded() { return !!this.n && (this.n.sight.classList.contains('on') || !this.n.coach.hidden); }
  /** Phones: say on the button what it will do next. */
  stowed(v) { if (this.n?.stow) { this.n.stow.textContent = v ? '打開面板' : '收起面板'; this.n.stow.setAttribute('aria-expanded', !v); } }
  /** The cheat panel stays beside the running picture, so every change can be seen at once. */
  cheats(show) {
    if (this.panel && !show) { this.panel.remove(); this.panel = null; return; }
    this.panel?.remove();
    const c = this.act.cheat(), set = (v) => { this.act.setCheat(v); this.cheats(true); };
    const row = (title, list, now, pick) => [el('h3', { text: title }), el('div', { className: 'picks' }, ...list.map(([v, t]) => { const b = el('button', { type: 'button', text: t, onclick: () => pick(v) }); press(b, v === now); return b; }))];
    const flag = (key, t) => { const b = el('button', { type: 'button', text: t, onclick: () => set({ [key]: !c[key] }) }); press(b, c[key]); return b; };
    this.root.append(this.panel = el('section', { id: 'cheat', className: 'panel' },
      el('header', {}, el('h2', { text: '外掛' }), (() => { const b = el('button', { type: 'button', text: c.on ? '已開啟' : '已關閉', onclick: () => set({ on: !c.on }) }); press(b, c.on); return b; })(), el('button', { type: 'button', text: '收起', title: '收起面板 (B)', onclick: () => this.cheats() })),
      ...row('配速（每公里）', PACES, c.pace, (v) => set({ pace: v })),
      this.dial = el('input', { type: 'range', min: 0, max: 100, step: 1, value: toSlider(c.pace || 400), 'aria-label': '外掛配速', oninput: (e) => { this.act.setCheat({ pace: fromSlider(e.target.value) }); this.#dialText(); } }),
      this.dialNote = el('p', { className: 'num' }),
      el('h3', { text: '身體與規則' }), el('div', { className: 'picks' }, flag('tireless', '不會累'), flag('open', '不關門')),
      ...row('傳送到', this.plan.sights.map((v) => [v.km, v.name]), null, (km) => this.act.jump(Math.max(0, km * 1000 - 120))),
      ...row('時刻', HOURS, c.hour, (v) => set({ hour: v })),
      ...row('天氣', WEATHER, c.sky, (v) => set({ sky: v }))));
    this.#dialText();
  }
  #dialText() {
    const p = this.act.cheat().pace;
    this.dialNote.textContent = p ? `${Math.floor(p / 60)}:${String(Math.round(p % 60)).padStart(2, '0')} 分/公里，時速 ${Math.round(3600 / p)} 公里。${touch ? '' : '↑ ↓ 也能調。'}` : '拉動滑桿，或按上面的配速。';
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
    $.pace.textContent = pace(b.v); if ($.cheat) press($.cheat, g.cheat.on);
    const slope = g.grade * 100;
    $.sub.textContent = `${g.cheat.on && g.cheat.pace ? `外掛配速，時速 ${(b.v * 3.6).toFixed(0)} 公里` : `強度 ${Math.round(g.effort * 100)}%`}　心率 ${Math.round(b.hr)}　${slope > 0.7 ? '上坡' : slope < -0.7 ? '下坡' : '平路'} ${Math.abs(slope).toFixed(1)}%`;
    if (document.activeElement !== $.effort || Math.abs($.effort.value / 100 - g.effort) > 0.011) $.effort.value = Math.round(g.effort * 100);
    $.mini.textContent = `${pace(b.v)} 分/公里　${km.toFixed(2)} 公里　坡度 ${percent(slope)}`;
    this.#gauge('gly', b.gly / GLYCOGEN, `${Math.round(b.gly)} 克`, 0.4, 0.16);
    this.#gauge('water', 1 - b.dry / 0.05, `${b.loss >= 0.05 ? '−' : ''}${Math.abs(b.loss).toFixed(1)} 升`, 0.6, 0.4);
    this.#gauge('salt', 1 - b.na / 4, b.na > 2.4 ? '偏低' : b.na > 1.5 ? '普通' : '足夠', 0.6, 0.4);
    this.#gauge('legs', 1 - b.legs / 1.05, `${Math.round((1 - clamp(b.legs / 1.05, 0, 1)) * 100)}%`, 0.5, 0.28);
    this.#gauge('heat', 1 - b.heat / 3, `${(37 + b.heat).toFixed(1)}°C`, 0.5, 0.3);
    this.#gauge('res', b.reserve, `${Math.round(b.reserve * 100)}%`, 0.5, 0.25);
    $.km.replaceChildren(el('b', { text: km.toFixed(2) }), ` / ${this.plan.length} 公里`);
    $.rank.textContent = `${this.plan.short} 第 ${g.rank} 名，預估完賽 ${clock(g.eta)}`;
    put($.gel, `吃能量膠${touch ? '' : ' (G)'}，剩 ${g.gels} 包`); $.gel.disabled = !g.gels;
    for (const c of $.speeds.children) press(c, parseInt(c.textContent) === g.speed);
    press($.scenic, g.scenic); press($.sound, g.sound); press($.pause, g.paused);
    put($.pause, g.paused ? '繼續' : '暫停'); $.resume.hidden = !g.paused;
    const R = this.course.relief, done = R.up[Math.min(R.n - 1, Math.floor(b.s / R.step))];
    $.climb.textContent = `海拔 ${Math.round(g.y)} m　坡度 ${percent(slope)}　已爬升 ${Math.round(done)} / ${Math.round(R.gain)} m`;
    this.relief.draw(b.s, slope); this.#map(g);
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
    this.n.sightName.textContent = v.name; this.n.sightText.textContent = v.text; this.n.sight.classList.add('on');
    this.sightUntil = performance.now() + 9500; this.hushCoach();
    clearTimeout(this.sightT); this.sightT = setTimeout(() => this.hushSight(), 9000);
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
      })), el('button', { type: 'button', className: 'go', text: touch ? '繼續跑' : '繼續跑 (Enter)', onclick: () => this.act.leave() }));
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
    this.leave(); this.close();
    const rows = r.splits.map((s) => el('tr', {}, el('td', { text: s === r.splits.at(-1) && r.ok ? '終點' : `${s.km} 公里` }), el('td', { text: wallClock(s.t, this.plan.start) }), el('td', { text: clock(s.t) }), el('td', { text: pace(s.v) }), el('td', { text: `${Math.round(s.gly)} 克` })));
    const eaten = Object.entries(r.taken).map(([k, n]) => `${ITEMS[k].name} ${n}`).join('、') || '什麼都沒吃';
    this.root.append(this.sheet = el('section', { className: 'sheet', id: 'done' }, el('div', { className: 'in' },
      el('h1', { text: r.ok ? (r.cheated ? '完賽！（外掛成績）' : '完賽！') : r.title }), el('p', { text: r.line }),
      el('div', { className: 'top num' }, ...[['成績', clock(r.t)], ['距離', `${r.ok ? this.plan.length : (r.s / 1000).toFixed(2)} 公里`], [`${this.plan.short} 名次`, r.ok ? `${r.rank} / ${r.size}` : '未完賽'], ['消耗', `${Math.round(r.kcal)} 大卡`]].map(([a, b]) => el('div', {}, a, el('b', { text: b })))),
      el('table', { className: 'num' }, el('tr', {}, ...['分段', '時刻', '累計', '區間配速', '剩餘肝醣'].map((t) => el('th', { text: t }))), ...rows),
      el('p', { text: `一路上吃了：${eaten}` }),
      el('strong', { text: '這場可以學到的事' }), el('ul', {}, ...r.tips.map(([t, id]) => el('li', {}, t, id && el('button', { type: 'button', className: 'why', text: `看原理：${lesson(id).title}`, onclick: () => this.lesson(id) })))),
      r.met.length && el('details', {}, el('summary', { text: `這場遇到的 ${r.met.length} 堂課` }), el('div', { className: 'lessons' }, ...r.met.map((id) => el('button', { type: 'button', text: lesson(id).title, onclick: () => this.lesson(id) })))),
      el('div', { className: 'stack' }, el('button', { className: 'cta', type: 'button', text: '再跑一次', onclick: () => { this.sheet.remove(); this.act.again(); } }), el('button', { type: 'button', text: '跑步教室', onclick: () => this.school() }), el('button', { type: 'button', text: '回首頁', onclick: () => this.act.home() })))));
  }
}
