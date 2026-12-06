// Room connector and stitching checks (js/rooms.js). Run: node tests/rooms.mjs
// Cases 1-3 follow Travis's connection diagram: an exact fit, a hook overlapping the other room,
// and a connector one pixel too long.
import { makeRoom, Layout, orient, orientations } from '../js/rooms.js';
const tiles = { '#': { kind: 'floor' }, 'M': { kind: 'floor', connector: 'door', joined: '#', closed: 'X' }, 'X': { kind: 'wall' },
  '~': { kind: 'void', color: 'water' }, 'S': { kind: 'floor', playerStart: true } };
const room = (id, rows, extra = {}) => makeRoom({ id, w: rows[0].length, h: rows.length, cells: rows.join('').split('').map(c => (c === '.' ? null : c)), tiles, ...extra });
const show = g => { const out = []; for (let y = 0; y < g.h; y++) { let s = ''; for (let x = 0; x < g.w; x++) { const d = g.cells[y * g.w + x]; s += d.kind === 'void' ? (d.color ? '~' : '.') : d.kind === 'wall' ? 'X' : d.connector ? 'M' : '#'; } out.push(s); } return out.join('\n'); };
let fails = 0; const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) fails++; };

const A = room('A', ['####M.', '####MM', '###MM.', '####MM', '####M.']);
const B = room('B', ['.M####', '.MM###', 'MM####', '.MM###', '.M####']);
check('A faces E, B faces W', A.connectors[0].facing === 'E' && B.connectors[0].facing === 'W');

// 1. Exact fit (the check mark)
let L = new Layout(); L.place(A, 0, 0);
check('case 1: matching shapes attach', L.attach(0, 0, B, 0) === 1);
console.log(show(L.stitch()));

// 2. Hook overlaps the other room's tiles (first X)
const Bhook = room('Bhook', ['.M####', '.MM###', 'MM####', '.MM###', '.M####', '#.....']);
const Atall = room('Atall', ['####M.', '####MM', '###MM.', '####MM', '####M.', '####..']);
L = new Layout(); L.place(Atall, 0, 0);
check('case 2: overlapping tiles are rejected', L.attach(0, 0, Bhook, 0) === -1);

// 3. One connector has an extra pixel (second X)
const Along = room('Along', ['####M.', '####M.', '####MM', '###MM.', '####MM', '####M.']);
L = new Layout(); L.place(Along, 0, 0);
check('case 3: mismatched connector shapes are rejected', L.attach(0, 0, B, 0) === -1);

// Touching edges are fine: a room whose edge touches A's without overlapping.
// Orientation: B drawn turned a quarter (connector facing N) still finds a fitting orientation.
const Bturned = orient(B, 1);
L = new Layout(); L.place(A, 0, 0);
const fit = orientations(Bturned).find(o => L.fitTo(0, 0, o, 0));
check(`turned room: ${orientations(Bturned).length} orientations, one fits`, !!fit);
check('locked room keeps one orientation', orientations({ ...Bturned, transform: false }).length === 1);

// Unused connector closes as wall
L = new Layout(); L.place(A, 0, 0);
const g1 = L.stitch();
check('unused connector becomes wall', g1.cells[4].kind === 'wall');

// Gap fill: rooms joined at a door, with water edges and floors facing across a 2-tile gap.
const P = room('P', ['~~~~~M.', '####MM.', '~~~~~M.', '~~~~~..', '#####..']);
const Q = room('Q', ['.M~~~~', 'MM####', '.M~~~~', '....~~', '....##']);
L = new Layout(); L.place(P, 0, 0);
const q = L.attach(0, 0, Q, 0);
check('gap test rooms attach', q === 1);
const g2 = L.stitch({ maxGap: 3 });
console.log(show(g2));
const at = (x, y) => g2.cells[y * g2.w + x];
check('floor gap between rooms bridges as floor', [5, 6, 7].every(x => at(x, 4).kind === 'floor'));
check('water gap between rooms fills as water', [5, 6, 7].every(x => at(x, 3).color === 'water'));
const R = room('R', ['#M.', '#..', '###']);
L = new Layout(); L.place(R, 0, 0);
const g3 = L.stitch({ maxGap: 3 });
check('void inside one room stays empty', g3.cells[4].kind === 'void' && !g3.cells[4].color);
process.exit(fails ? 1 : 0);
