// Rooms for procedurally built maps: reading a room's pixels, its connection points, rotating and
// mirroring it, attaching rooms by exact connector fit, and stitching a layout into one tile grid
// for TileMap. The generator that decides which rooms go where (critical path, side rooms) will
// sit on top of this; see docs/maps-and-modes.md. No Three.js or DOM here (node can test it).
//
// A room is any shape: transparent pixels are not part of it. Connection points are tiles whose
// def has `connector: "<key>"`. Connected pixels of one key form one connection point, and its
// exact pixel pattern is its shape (bumps and notches act like a key's teeth). Two connection
// points fit when key and shape match and they face opposite ways; the rooms are then placed so
// those pixels lie exactly on top of each other. Those shared pixels are the only overlap allowed:
// every other defined pixel of the new room must land on empty space. Edges may touch.
//
// Connector tile defs also say what they become: `joined` (a tile id, default "floor") when
// attached, `closed` (default "wall") when left unused. Gaps of void between different rooms, at
// most `maxGap` tiles across in a straight line, are filled from the tiles on either side
// (`gapFill`, `gapPriority`; see fillGaps).
import { VOID_TILE, UNKNOWN_TILE, tileKind } from './tiles.js';

export const DIRS = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const OPPOSITE = { N: 'S', S: 'N', E: 'W', W: 'E' };
const MIRROR = { N: 'N', S: 'S', E: 'W', W: 'E' };      // mirrored left-right
const ROTATE_CW = { N: 'E', E: 'S', S: 'W', W: 'N' };   // a quarter turn clockwise (y points down)
const UNKNOWN = '#unknown';

const hex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');

/**
 * Room cells from RGBA pixels and a legend (color -> tile id). Transparent pixels (alpha < 128)
 * are null. Unknown colors become walls and are listed in `unknown`.
 */
export function cellsFromPixels(rgba, w, h, legend) {
  const lower = Object.fromEntries(Object.entries(legend).map(([k, v]) => [k.toLowerCase(), v]));
  const cells = new Array(w * h), unknown = new Set();
  for (let i = 0; i < w * h; i++) {
    if (rgba[i * 4 + 3] < 128) { cells[i] = null; continue; }
    const c = hex(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    cells[i] = lower[c] ?? (unknown.add(c), UNKNOWN);
  }
  return { cells, unknown: [...unknown] };
}

/**
 * A room from its cells (tile ids, null = transparent): finds its connection points.
 * src: { id, w, h, cells, tiles, transform (default true), ...anything else (weight, tags) }.
 * Returns the room with `connectors` [{ key, pixels: [[x, y]], facing, shape, minX, minY }] and
 * `warnings`.
 */
export function makeRoom(src) {
  const { w, h, cells, tiles } = src;
  const warnings = [];
  const keyAt = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    const id = cells[y * w + x];
    return id == null ? null : tiles[id]?.connector ?? null;
  };
  const empty = (x, y) => x < 0 || y < 0 || x >= w || y >= h || cells[y * w + x] == null;
  const seen = new Uint8Array(w * h), connectors = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const key = keyAt(x, y);
    if (!key || seen[y * w + x]) continue;
    // Flood the connection point (8-connected, same key).
    const pixels = [], stack = [[x, y]];
    seen[y * w + x] = 1;
    while (stack.length) {
      const [px, py] = stack.pop();
      pixels.push([px, py]);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const nx = px + ox, ny = py + oy;
        if (keyAt(nx, ny) === key && !seen[ny * w + nx]) { seen[ny * w + nx] = 1; stack.push([nx, ny]); }
      }
    }
    // It faces the side where its pixels touch empty space the most.
    let facing = null, best = 0;
    for (const [d, [dx, dy]] of Object.entries(DIRS)) {
      const n = pixels.reduce((a, [px, py]) => a + (empty(px + dx, py + dy) ? 1 : 0), 0);
      if (n > best) { best = n; facing = d; }
    }
    if (!facing) warnings.push(`Room "${src.id}": connection point at ${x},${y} doesn't touch empty space, so it can't face anywhere.`);
    connectors.push(describe({ key, pixels, facing }));
  }
  return { transform: true, ...src, connectors, warnings };
}

/** Fills in a connector's shape (its pixels relative to their top-left corner) and corner. */
function describe(c) {
  const minX = Math.min(...c.pixels.map(p => p[0])), minY = Math.min(...c.pixels.map(p => p[1]));
  const rel = c.pixels.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return { ...c, minX, minY, shape: rel.map(p => p.join(',')).join(' ') };
}

/**
 * One of a room's 8 orientations: t = 0..3 quarter turns clockwise, plus 4 to mirror left-right
 * first. Returns a new room (same id, with `orientation: t`).
 */
export function orient(room, t) {
  if (!t) return { ...room, orientation: 0 };
  const turns = t % 4, mirror = t >= 4;
  let w = room.w, h = room.h;
  let point = (x, y) => [mirror ? room.w - 1 - x : x, y];
  let dir = d => (mirror ? MIRROR[d] : d);
  for (let i = 0; i < turns; i++) {
    const prevPoint = point, prevDir = dir, ph = h;
    point = (x, y) => { const [a, b] = prevPoint(x, y); return [ph - 1 - b, a]; };
    dir = d => ROTATE_CW[prevDir(d)];
    [w, h] = [h, w];
  }
  const cells = new Array(w * h).fill(null);
  for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) {
    const [nx, ny] = point(x, y);
    cells[ny * w + nx] = room.cells[y * room.w + x];
  }
  const connectors = room.connectors.map(c => describe({ key: c.key, facing: c.facing && dir(c.facing), pixels: c.pixels.map(([x, y]) => point(x, y)) }));
  return { ...room, w, h, cells, connectors, orientation: t };
}

/** Every distinct orientation the room allows (just itself when `transform` is false). */
export function orientations(room) {
  if (room.transform === false) return [orient(room, 0)];
  const out = [], seen = new Set();
  for (let t = 0; t < 8; t++) {
    const r = orient(room, t), sig = `${r.w}:${r.cells.join('|')}`;
    if (!seen.has(sig)) { seen.add(sig); out.push(r); }
  }
  return out;
}

const cellKey = (x, y) => (x + 32768) * 65536 + (y + 32768);

/** Rooms placed in one shared tile space, joined at connection points. */
export class Layout {
  constructor() {
    this.occ = new Map(); // cellKey -> { room: placed index, id: tile id, conn: connector index or -1 }
    this.placed = [];     // { room, x, y, used: [bool per connector] }
    this.links = [];      // { a, aConn, b, bConn }
  }

  /** Can `room` sit with its top-left at (x, y)? Cells in `shared` (cell keys) may already be taken. */
  fits(room, x, y, shared = null) {
    for (let ry = 0; ry < room.h; ry++) for (let rx = 0; rx < room.w; rx++) {
      if (room.cells[ry * room.w + rx] == null) continue;
      const k = cellKey(x + rx, y + ry);
      if (this.occ.has(k) && !shared?.has(k)) return false;
    }
    return true;
  }

  /** Places a room without checks (the first room, or after `attach` has checked). Returns its index. */
  place(room, x, y) {
    const index = this.placed.length;
    const connAt = new Map();
    room.connectors.forEach((c, i) => { for (const [px, py] of c.pixels) connAt.set(py * room.w + px, i); });
    for (let ry = 0; ry < room.h; ry++) for (let rx = 0; rx < room.w; rx++) {
      const id = room.cells[ry * room.w + rx];
      if (id == null) continue;
      const k = cellKey(x + rx, y + ry);
      if (!this.occ.has(k)) this.occ.set(k, { room: index, id, conn: connAt.get(ry * room.w + rx) ?? -1 });
    }
    this.placed.push({ room, x, y, used: room.connectors.map(() => false) });
    return index;
  }

  /**
   * Where `room` would go so its connector `bConn` lies exactly on placed room `a`'s connector
   * `aConn`, or null if they don't fit (in use, different key or shape, not facing each other,
   * or any other pixel overlapping something already placed).
   */
  fitTo(a, aConn, room, bConn) {
    const A = this.placed[a], ca = A.room.connectors[aConn], cb = room.connectors[bConn];
    if (A.used[aConn] || !ca.facing || ca.key !== cb.key || ca.shape !== cb.shape || OPPOSITE[ca.facing] !== cb.facing) return null;
    const x = A.x + ca.minX - cb.minX, y = A.y + ca.minY - cb.minY;
    const shared = new Set(ca.pixels.map(([px, py]) => cellKey(A.x + px, A.y + py)));
    return this.fits(room, x, y, shared) ? { x, y } : null;
  }

  /** Attaches `room` at connector `bConn` to placed room `a`'s connector `aConn`. Returns its index, or -1. */
  attach(a, aConn, room, bConn) {
    const at = this.fitTo(a, aConn, room, bConn);
    if (!at) return -1;
    const b = this.place(room, at.x, at.y);
    this.placed[a].used[aConn] = true;
    this.placed[b].used[bConn] = true;
    this.links.push({ a, aConn, b, bConn });
    return b;
  }

  /** Connection points nothing is attached to yet: [{ room: placed index, conn }]. */
  openConnectors() {
    const out = [];
    this.placed.forEach((p, room) => p.used.forEach((u, conn) => { if (!u && p.room.connectors[conn].facing) out.push({ room, conn }); }));
    return out;
  }

  /**
   * One tile grid for TileMap: { w, h, cells (tile defs), roomOf (placed index per cell, -1 for
   * void), rooms: [{ id, x, y, w, h, orientation }] in grid coordinates }. Connection points
   * become their `joined` or `closed` tile; void gaps between rooms are filled (fillGaps).
   */
  stitch({ maxGap = 3 } = {}) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of this.placed) {
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + p.room.w - 1); maxY = Math.max(maxY, p.y + p.room.h - 1);
    }
    const w = maxX - minX + 1, h = maxY - minY + 1;
    const cells = new Array(w * h).fill(null), roomOf = new Int32Array(w * h).fill(-1);
    for (const [k, o] of this.occ) {
      const x = Math.floor(k / 65536) - 32768 - minX, y = (k % 65536) - 32768 - minY, i = y * w + x;
      const p = this.placed[o.room], tiles = p.room.tiles;
      let def = o.id === UNKNOWN ? UNKNOWN_TILE : tiles[o.id] ?? UNKNOWN_TILE;
      if (o.conn >= 0) {
        const to = p.used[o.conn] ? def.joined ?? 'floor' : def.closed ?? 'wall';
        def = tiles[to] ?? (p.used[o.conn] ? { kind: 'floor' } : UNKNOWN_TILE);
      }
      cells[i] = def; roomOf[i] = o.room;
    }
    fillGaps(cells, roomOf, w, h, maxGap);
    for (let i = 0; i < cells.length; i++) cells[i] ??= VOID_TILE;
    const rooms = this.placed.map(p => ({ id: p.room.id, x: p.x - minX, y: p.y - minY, w: p.room.w, h: p.room.h, orientation: p.room.orientation ?? 0 }));
    return { w, h, cells, roomOf, rooms };
  }
}

// Which side wins when a gap has different tiles on its two sides (higher wins). Water against
// floor fills as water; floor only bridges to floor.
const GAP_PRIORITY = { void: 2, wall: 1, floor: 0 };
const fillCache = new WeakMap();

/** What a tile fills a gap with: its `gapFill` def if it names one, else itself minus markers. */
function gapTile(def) {
  if (def.gapFillDef) return def.gapFillDef;
  let f = fillCache.get(def);
  if (!f) {
    f = { ...def };
    delete f.marker; delete f.playerStart; delete f.connector;
    fillCache.set(def, f);
  }
  return f;
}
const priority = def => def.gapPriority ?? GAP_PRIORITY[tileKind(def)] ?? 0;

/**
 * Fills straight runs of empty cells (null) of at most `maxGap` between two different rooms, in
 * place. Matching sides fill with their tile (water between two water edges, or a floor bridge
 * between two floors facing each other: a new path); different sides use the higher priority.
 * A room's own empty space is never filled. Room-set tiles can set `gapFill` (resolved to
 * `gapFillDef` when the room set loads) and `gapPriority`.
 */
export function fillGaps(cells, roomOf, w, h, maxGap) {
  if (!(maxGap > 0)) return;
  const pick = new Array(w * h).fill(null);
  const offer = (i, def) => { if (!pick[i] || priority(def) > priority(pick[i])) pick[i] = def; };
  const scan = (count, len, at) => {
    for (let line = 0; line < count; line++) {
      let s = 0;
      while (s < len) {
        if (cells[at(line, s)] != null) { s++; continue; }
        let e = s;
        while (e < len && cells[at(line, e)] == null) e++;
        // Empty run s..e-1, bounded by cells on both sides from different rooms.
        if (s > 0 && e < len && e - s <= maxGap) {
          const i0 = at(line, s - 1), i1 = at(line, e);
          if (roomOf[i0] !== roomOf[i1]) {
            const a = gapTile(cells[i0]), b = gapTile(cells[i1]);
            const def = a === b || priority(a) >= priority(b) ? a : b;
            for (let k = s; k < e; k++) offer(at(line, k), def);
          }
        }
        s = e;
      }
    }
  };
  scan(h, w, (y, x) => y * w + x); // rows
  scan(w, h, (x, y) => y * w + x); // columns
  for (let i = 0; i < pick.length; i++) if (pick[i]) cells[i] = pick[i];
}
