// What stands along each stretch of the course, noted from looking at the real road kilometre by kilometre.
// Left is the hill side and right the lake side when running the loop.
//
//   face   what holds back the hill: moss (blocks grown over), rubble (mortared stone), stain (old concrete), bank (bare slope)
//   guard  what stands where the ground falls away: cable, post (cable on brown posts), pipe, parapet, blocks, railing,
//          red (bridge railing), hedge, blue (one pipe on stone blocks), beam, none
//   must   guard stands even on level ground
//   lines  colour of the edge lines, left and right: w white, r red, y yellow, b white beside blue (cycle lane)
//   open   metres beside the road kept clear of trees, left and right
const D = { face: ['stain', 'stain'], guard: ['cable', 'cable'], must: '', lines: 'ww', open: [0, 0] };
const z = (km, o) => ({ ...D, ...o, u: km * 1000 });
const RING = [
  z(0, { face: ['bank', 'bank'], guard: ['none', 'railing'], must: 'R', open: [16, 0], lines: 'yy' }),
  z(0.2, { face: ['bank', 'bank'], guard: ['red', 'red'], must: 'LR', open: [10, 30], lines: 'ww' }),
  z(0.45, { face: ['moss', 'stain'], guard: ['none', 'blocks'], must: 'R', lines: 'wy' }),
  z(1.25, { face: ['bank', 'bank'], guard: ['blue', 'pipe'], must: 'LR', lines: 'rr', open: [34, 40] }),
  z(1.76, { face: ['bank', 'bank'], guard: ['none', 'railing'], must: 'R', lines: 'yy', open: [0, 9] }),
  z(2.35, { guard: ['none', 'none'] }),
  z(3.42, { face: ['rubble', 'stain'], guard: ['none', 'hedge'], must: 'R', lines: 'yy', open: [0, 26] }),
  z(4.0, { face: ['bank', 'bank'], guard: ['none', 'railing'], must: 'R', lines: 'yy', open: [0, 8] }),
  z(4.9, { face: ['rubble', 'rubble'], lines: 'rr' }),
  z(7.0, { face: ['bank', 'bank'], guard: ['railing', 'railing'] }),
  z(8.0, { guard: ['post', 'post'] }),
  z(9.6, { face: ['moss', 'stain'], lines: 'wr' }),
  z(10.4, { face: ['moss', 'moss'], guard: ['post', 'cable'] }),
  z(11.8, { face: ['stain', 'rubble'], guard: ['blocks', 'blocks'], lines: 'rr' }),
  z(12.8, { face: ['moss', 'bank'], guard: ['pipe', 'pipe'] }),
  z(14.0, { face: ['bank', 'bank'], guard: ['pipe', 'pipe'] }),
  z(17.4, { face: ['moss', 'moss'], guard: ['parapet', 'parapet'] }),
  z(21.0, { face: ['bank', 'bank'], guard: ['none', 'cable'] }),
  z(23.3, { guard: ['beam', 'beam'], open: [10, 10] }),
  z(25.2, { guard: ['beam', 'beam'], open: [10, 10], lines: 'wb' }),
];
const ZONES = {
  ring: RING,
  spur: [z(0, { guard: ['beam', 'beam'] }), z(1.2, { face: ['moss', 'stain'], guard: ['parapet', 'beam'] }), z(4, { face: ['stain', 'rubble'], guard: ['pipe', 'beam'] })],
  home: [z(0, { face: ['bank', 'moss'], guard: ['parapet', 'beam'], lines: 'wb' }), z(1.6, { face: ['bank', 'moss'], guard: ['pipe', 'pipe'], lines: 'wb' }), z(2.35, { face: ['bank', 'moss'], guard: ['none', 'cable'], lines: 'wb' })],
};
/** Highest wall each kind of face reaches; above it the hill goes on as a planted slope. */
export const TOP = { moss: 2.3, rubble: 1.7, stain: 1.8, bank: 0 };

export function zone(id, u) {
  const list = ZONES[id];
  let k = 0;
  while (k < list.length - 1 && u >= list[k + 1].u) k++;
  return list[k];
}
export const must = (q, side) => q.must.includes(side ? 'R' : 'L');
