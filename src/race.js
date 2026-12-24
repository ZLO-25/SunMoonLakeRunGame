// The event: stations, cut-offs, landmarks and the other runners.
import { clamp, rng } from './util.js';

// The organiser publishes 14 stations (two used twice) but only as a picture, so positions here are
// placed at the published landmarks and spaced evenly between. `sure` marks food reported at that spot.
const B = ['water', 'sport', 'banana', 'salt', 'cookie'];
export const STATIONS = [
  { no: 1, km: 3.1, at: '水社', items: ['water', 'sport'] },
  { no: 2, km: 6.3, at: '文武廟', items: [...B] },
  { no: 3, km: 8.8, at: '環湖公路東北段', items: ['water', 'sport', 'marsh', 'sponge'] },
  { no: 4, km: 11.1, at: '纜車站', items: [...B, 'gel'] },
  { no: 5, km: 12.7, at: '伊達邵', items: ['water', 'sport', 'mochi', 'fish', 'salt'] },
  { no: 6, km: 15.75, at: '玄奘寺', items: [...B, 'gel', 'sponge'] },
  { no: 7, km: 18.3, at: '玄光寺', items: ['water', 'sport', 'egg', 'tofu', 'sponge'] },
  { no: 8, km: 20.3, at: '環湖公路南段', items: [...B, 'gel'] },
  { no: 9, km: 22.5, at: '環湖公路南段', items: ['water', 'sport', 'marsh', 'cookie', 'sponge'] },
  { no: 10, km: 24.5, at: 'Walami 冰店', items: ['water', 'sport', 'ice', 'egg', 'salt'] },
  { no: 11, km: 28.95, at: '武登村', items: [...B, 'gel', 'sponge'] },
  { no: 12, km: 30.5, at: '台21線', items: ['water', 'sport', 'banana', 'salt', 'soup'] },
  { no: 13, km: 32.3, at: '折返點', items: [...B, 'gel', 'ice'] },
  { no: 12, km: 34.2, at: '台21線（回程）', items: ['water', 'sport', 'banana', 'salt', 'soup'], back: true },
  { no: 11, km: 35.76, at: '武登村（回程）', items: [...B, 'gel', 'sponge'], back: true },
  { no: 14, km: 40.4, at: '水社隧道前', items: ['water', 'sport', 'gel', 'salt', 'sponge', 'ice'] },
];

const CUTOFFS = [
  { km: 11.1, at: '纜車站', limit: 2.5 * 3600, label: '09:00' },
  { km: 26, at: '26 公里', limit: 5 * 3600, label: '11:30' },
  { km: 42.195, at: '終點', limit: 6.5 * 3600, label: '13:00' },
];

export const SIGHTS = [
  { km: 0, name: '向山遊客中心', text: '起點也是終點。清水模曲面與草皮屋頂由日本建築師團紀彥設計。' },
  { km: 3.3, name: '水社碼頭', text: '日月潭最熱鬧的遊湖碼頭，前 5 公里緩坡多，先別跟著人群衝。' },
  { km: 6.45, name: '文武廟', text: '北岸高處的大廟，前殿祀孔子、關公與岳飛，門口有一對朱紅大石獅。' },
  { km: 11.1, name: '日月潭纜車', text: '連接九族文化村，紅、黃、藍三色車廂。這裡是第一個關門點，09:00 前要通過。' },
  { km: 12.4, name: '伊達邵', text: '邵族部落所在地。過了這裡準備連續爬坡約 2 公里。' },
  { km: 15.5, name: '玄奘寺', text: '全程最高點，海拔約 850 公尺。過了這裡一路下坡，別讓大腿煞車太多。' },
  { km: 16.55, name: '慈恩塔', text: '步道往上是二龍山頂的慈恩塔，塔高 46 公尺，環湖一圈幾乎都看得到它。' },
  { km: 18.3, name: '玄光寺', text: '面對拉魯島，是看日潭與月潭分界的好位置。' },
  { km: 24.5, name: '頭社盆地', text: '泥炭土形成的「活盆地」。26 公里處 29K 組直行回終點，全馬左轉往水里。', loop: '泥炭土形成的「活盆地」，也是環湖組的最低點。接下來 3 公里要爬升約 150 公尺回向山。' },
  { km: 32.35, name: '折返點', text: '全程最低點，海拔約 430 公尺。回程約 9 公里幾乎都在爬坡，跑者叫它魔王坡。' },
  { km: 41.65, name: '水社隧道', text: '出了隧道就是下坡，終點在前面。' },
];

/** The two races on the same morning, each with distances measured from its own start line. */
export function makeRace(course, id = 'loop') {
  if (id === 'full') {
    return { id, name: '全程馬拉松', short: '全馬', length: '42.195', total: course.full, start: 6.5, stations: STATIONS, cutoffs: CUTOFFS, sights: SIGHTS };
  }
  // the loop leaves the marathon at the split and rejoins it for the last three kilometres
  const split = course.split / 1000, skip = (course.full - course.total29) / 1000, total = course.total29 / 1000;
  const move = (list) => list.filter((q) => q.km < split || q.km > split + skip).map((q) => ({ ...q, km: q.km < split ? q.km : q.km - skip, text: q.loop ?? q.text }));
  return {
    id: 'loop', name: '29 公里環湖', short: '29K', length: total.toFixed(2), total: course.total29, start: 6 + 35 / 60, stations: move(STATIONS), sights: move(SIGHTS),
    cutoffs: [{ km: 11.1, at: '纜車站', limit: (2 * 60 + 25) * 60, label: '09:00' }, { km: total, at: '終點', limit: 4.5 * 3600, label: '11:05' }],
  };
}

export class Field {
  /** 1,000 marathon runners at 06:30 and 4,000 on the 29K loop at 06:35; `race` sets whose gun is time zero. */
  constructor(course, race = 'full', seed = 11, n42 = 1000, n29 = 4000) {
    const r = rng(seed), g = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2832 * r());
    this.course = course; this.loop = race === 'loop';
    this.people = [];
    const gun = this.loop ? -300 : 0, E = course.eq42.at(-1), E29 = course.eq29.at(-1);
    for (let i = 0; i < n42 + n29; i++) {
      const half = i >= n42;
      const T = half ? clamp(3.7 + g() * 0.55, 1.9, 5.2) * 3600 : clamp(5.15 + g() * 0.72, 2.75, 7.2) * 3600;
      const fade = clamp(0.10 + g() * 0.09, -0.02, 0.4); // how much slower the second half gets
      this.people.push({ id: i + 1, half, T, fade, E: half ? E29 : E, start: gun + (half ? 300 : 0) + r() * 60 * clamp(T / 18000, 0.3, 1.2), lane: 0.6 + r() * 2.9, ph: r(), s: 0, v: (half ? course.total29 : course.full) / T, cad: 2.55 + r() * 0.4 });
    }
  }
  at(p, t) {
    const x = (t - p.start) / p.T;
    if (x <= 0) return x * 0.001;
    const y = x >= 1 ? 1 : x * (1 + p.fade * (1 - x)); // eases off as the race goes on
    return this.course.fromEq(y * p.E, p.half ? this.course.eq29 : this.course.eq42);
  }
  update(t) {
    this.t = t;
    for (const p of this.people) p.s = this.at(p, t);
  }
  rank(s) {
    let k = 1;
    for (const p of this.people) if (p.half === this.loop && p.s > s) k++;
    return k;
  }
  get size() { return this.people.filter((p) => p.half === this.loop).length + 1; }
}
