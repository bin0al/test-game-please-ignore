// Room connector and stitching checks (js/rooms.js). Run: node tests/rooms.mjs
// Cases 1-3 follow Travis's connection diagram: an exact fit, a hook overlapping the other room,
// and a connector one pixel too long. Rooms are drawn as text: '.' transparent, '#' floor,
// 'M' connector, 'X' wall, '~' water (colored void), 'F' a floor that only bridges short gaps.
import { makeRoom, Layout, orient, orientations } from '../js/rooms.js';

const tiles = {
  '#': { kind: 'floor' }, 'X': { kind: 'wall' }, '~': { kind: 'void', color: 'water' },
  'F': { kind: 'floor', gapMax: 3 },
  'M': { kind: 'floor', connector: 'door', joined: '#', closed: 'X' },
};
const room = (id, rows, extra = {}) => makeRoom({ id, w: rows[0].length, h: rows.length, cells: rows.join('').split('').map(c => (c === '.' ? null : c)), tiles, ...extra });
const show = g => { const out = []; for (let y = 0; y < g.h; y++) { let s = ''; for (let x = 0; x < g.w; x++) { const d = g.cells[y * g.w + x]; s += d.kind === 'void' ? (d.color ? '~' : '.') : d.kind === 'wall' ? 'X' : '#'; } out.push(s); } return out.join('\n'); };
let fails = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) fails++; };

const A = room('A', ['####M.', '####MM', '###MM.', '####MM', '####M.']);
const B = room('B', ['.M####', '.MM###', 'MM####', '.MM###', '.M####']);

// 1. Exact fit (the check mark)
let L = new Layout(); L.place(A, 0, 0);
check('case 1: matching shapes attach', L.attach(0, 0, B, 0) === 1);

// 2. Hook overlaps the other room's tiles (first X)
const Bhook = room('Bhook', ['.M####', '.MM###', 'MM####', '.MM###', '.M####', '#.....']);
const Atall = room('Atall', ['####M.', '####MM', '###MM.', '####MM', '####M.', '####..']);
L = new Layout(); L.place(Atall, 0, 0);
check('case 2: overlapping tiles are rejected', L.attach(0, 0, Bhook, 0) === -1);

// 3. One connector has an extra pixel (second X)
const Along = room('Along', ['####M.', '####M.', '####MM', '###MM.', '####MM', '####M.']);
L = new Layout(); L.place(Along, 0, 0);
check('case 3: mismatched connector shapes are rejected', L.attach(0, 0, B, 0) === -1);

// A corner connector: C's body sits inside the L, D wraps around it from outside.
const C = room('C', ['##M', '##M', 'MMM']);
const D = room('D', ['..M##', '..M##', 'MMM##', '#####']);
L = new Layout(); L.place(C, 0, 0);
check('corner connector fits (no facing needed)', L.attach(0, 0, D, 0) === 1);

// Orientation: B drawn turned a quarter still finds a fitting orientation; locked rooms don't turn.
const Bturned = orient(B, 1);
L = new Layout(); L.place(A, 0, 0);
check('turned room: one of its orientations fits', orientations(Bturned).some(o => L.fitTo(0, 0, o, 0)));
check('locked room keeps one orientation', orientations({ ...Bturned, transform: false }).length === 1);

// Unused connector closes as wall
L = new Layout(); L.place(A, 0, 0);
check('unused connector becomes wall', L.stitch().cells[4].kind === 'wall');

// Gap fill. P and Q join at a door; row 3 has water facing water across 3 tiles, row 4 floor
// facing floor, row 5 water facing floor, row 6 'F' floors (gapMax 3) 3 apart.
const P = room('P', ['~~~~~M.', '####MM.', '~~~~~M.', '~~~~~..', '#####..', '~~~~~..', 'FFFFF..']);
const Q = room('Q', ['.M~~~~', 'MM####', '.M~~~~', '....~~', '....##', '....##', '....FF']);
L = new Layout(); L.place(P, 0, 0);
check('gap test rooms attach', L.attach(0, 0, Q, 0) === 1);
let g = L.stitch();
console.log(show(g));
let at = (x, y) => g.cells[y * g.w + x];
check('water gap between rooms fills as water', [5, 6, 7].every(x => at(x, 3).color === 'water'));
check('floor gap between rooms bridges as floor', [5, 6, 7].every(x => at(x, 4).kind === 'floor'));
check('different tiles on each side leave the gap empty', [5, 6, 7].every(x => at(x, 5).kind === 'void' && !at(x, 5).color));
check('short-bridge floor fills within its gapMax', [5, 6, 7].every(x => at(x, 6).kind === 'floor'));

// A wide sea: two islands 20 tiles apart along a row fill with water (default max ~ a screen).
const isle = id => room(id, ['~~~', '~#~', '~~~']);
L = new Layout(); L.place(isle('I1'), 0, 0); L.place(isle('I2'), 23, 0);
g = L.stitch(); at = (x, y) => g.cells[y * g.w + x];
check('20-tile water gap fills', at(13, 1).color === 'water');
check('floors farther apart than gapMax stay apart', (() => {
  const L2 = new Layout(); L2.place(room('F1', ['F']), 0, 0); L2.place(room('F2', ['F']), 5, 0);
  const g2 = L2.stitch(); return g2.cells[2].kind === 'void';
})());

// A room's own empty space is never filled.
L = new Layout(); L.place(room('R', ['#M.', '#..', '###']), 0, 0);
g = L.stitch();
check('void inside one room stays empty', g.cells[4].kind === 'void' && !g.cells[4].color);

process.exit(fails ? 1 : 0);
