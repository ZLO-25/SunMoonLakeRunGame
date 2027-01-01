import * as THREE from 'three';
import { Sound } from './audio.js';
import { BASE } from './core.js';
import { Game } from './game.js';
import { Hud } from './hud.js';
import { clock } from './sim.js';
import './style.css';
import { World } from './world.js';

const params = new URLSearchParams(location.search);
const saved = (() => { try { return JSON.parse(localStorage.getItem('sml-run3')) ?? {}; } catch { return {}; } })();
const coarse = matchMedia('(pointer: coarse)').matches;
/** High on a real graphics card, middle on graphics built into the processor, low on phones. */
function guess() {
  if (coarse) return 'low';
  const gl = document.createElement('canvas').getContext('webgl2'), ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return /intel|uhd|iris|swiftshader|basic render|vega \d|radeon\(tm\) graphics/i.test(name) ? 'mid' : 'high';
}
const state = { race: 'loop', runner: 'm', level: 'city', speed: 1, cheat: false, coach: true, quality: guess(), ...saved, ...(params.get('q') && { quality: params.get('q') }) };
const keep = () => { try { localStorage.setItem('sml-run3', JSON.stringify({ race: state.race, runner: state.runner, level: state.level, speed: state.speed, cheat: state.cheat, coach: state.coach, quality: state.quality })); } catch { /* private window */ } };

let game;
const act = {
  start: (b) => { keep(); b.textContent = '前往起跑線…'; b.disabled = true; setTimeout(() => {
    if (state.cheat !== game.cheat.on) game.setCheat(state.cheat ? { on: true, pace: 120, tireless: true, open: true } : { on: false });
    game.start(state.level, state.speed, state.race, state.runner);
  }, 40); },
  again: () => game.again(),
  home: () => { game.home(); state.held = game.held && `第 ${(game.held.body.s / 1000).toFixed(1)} 公里，${clock(game.held.body.t)}`; state.speed = game.speed; state.cheat = game.cheat.on; hud.menu(state); },
  resume: () => game.resume(), cheat: () => game.cheat, setCheat: (v) => game.setCheat(v),
  jump: (s) => { if (game.cheat.on) game.jump(s); else hud.say('開啟外掛後，點坡度圖就能傳送到那裡'); },
  option: (k) => { keep(); if (k === 'quality') location.reload(); },
  learn: () => game.learn(), runner: () => game.self(), met: () => game.coach?.seen ?? [], coaching: () => game.coaching,
  setCoaching: (v) => { game.coaching = state.coach = v; if (!v) hud.hushCoach(); keep(); },
  skip: () => game.skip(), speed: (v) => game.setSpeed(v), scenic: () => (game.scenic = !game.scenic), camera: () => (game.first = !game.first),
  stow: () => game.stow(!game.stowed),
  sound: () => (game.sound.on = !game.sound.on), pause: () => game.pause(!game.paused),
  effort: (d) => game.setEffort(game.effort + d), setEffort: (v) => game.setEffort(v), side: (d) => (game.wantLane += d * 0.8 * game.dirSign()),
  take: (id) => game.take(id), leave: () => game.leave(), gel: () => game.gel(),
};
const hud = new Hud(document.getElementById('ui'), act);

try {
  const world = await World.create(document.getElementById('view'), state.quality, (p, t) => hud.progress(p, t));
  hud.shore = await fetch(`${BASE}data/shore.json`).then((r) => r.json());
  game = new Game(world, hud, new Sound()); game.coaching = state.coach;
  hud.progress(0.9, '日出前最後準備');
  await new Promise((r) => setTimeout(r, 30));
  game.preview();
  hud.menu(state);
  window.game = game;
  window.THREE = THREE;
  world.still = params.has('still');
  if (!world.still) game.loop();
  window.ready = true;
} catch (e) {
  console.error(e);
  hud.fail(/webgl/i.test(e.message) ? '這台裝置的瀏覽器沒有開啟 WebGL，請換 Chrome、Edge 或 Safari 再試。' : '載入失敗，請重新整理。若是直接開檔案，請改用網址開啟。');
}
