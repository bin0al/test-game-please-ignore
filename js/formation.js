// Formations: where each unit stands relative to the party's steering point.
// A formation is { id, name, layout, positions: [cellKey, ...] }; positions[i] is where unit i+1
// (in party order) stands. Layouts are grids of candidate cells in formation space: x is to the
// party's right, y is forward (up in the editor). Saves refer to layouts by id and cells by key.

export const SPACING = 1.05; // world distance between neighboring cells
const H = SPACING * Math.sqrt(3) / 2;
const R = 3; // grid radius: hex rings / square half-size (enough room for a 10-unit party)

function hexCells(pointForward) {
  const out = [];
  for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) {
    if (Math.abs(q + r) > R) continue;
    const a = H * q, b = SPACING * (r + q / 2);
    out.push(pointForward ? { key: `${q},${r}`, x: a, y: b } : { key: `${q},${r}`, x: b, y: a });
  }
  return out;
}

function squareCells(diamond) {
  const out = [];
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
    const x = SPACING * i, y = SPACING * j;
    out.push(diamond ? { key: `${i},${j}`, x: (x - y) / Math.SQRT2, y: (x + y) / Math.SQRT2 } : { key: `${i},${j}`, x, y });
  }
  return out;
}

/** Layout styles. Same spacing everywhere; only the arrangement and its angle change. */
export const LAYOUTS = [
  { id: 'honeycomb', name: 'Honeycomb', note: 'Hex grid with a point facing forward', cells: hexCells(true) },
  { id: 'staggered', name: 'Staggered', note: 'Hex grid with a flat row facing forward', cells: hexCells(false) },
  { id: 'ranks', name: 'Ranks', note: 'Square grid in straight rows and columns', cells: squareCells(false) },
  { id: 'diamond', name: 'Diamond', note: 'Square grid turned 45°, a corner facing forward', cells: squareCells(true) },
];
export const LAYOUT_BY_ID = Object.fromEntries(LAYOUTS.map(l => [l.id, l]));
const layoutOf = f => LAYOUT_BY_ID[f.layout] ?? LAYOUTS[0];
/** Half-width of the square that holds every cell of a layout (for pictures). */
export const layoutExtent = l => (l.extent ??= Math.max(...l.cells.map(c => Math.max(Math.abs(c.x), Math.abs(c.y)))) + 0.55);
const cellMap = l => (l.byKey ??= Object.fromEntries(l.cells.map(c => [c.key, c])));
export const cellOf = (f, key) => cellMap(layoutOf(f))[key];

/** Nearest cell of a layout to a point. */
function nearestCell(layout, x, y, skip) {
  let best = null, bd = Infinity;
  for (const c of layout.cells) {
    if (skip?.has(c.key)) continue;
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

/** Builds a formation from points (x right, y forward), snapped to a layout's cells. */
function fromPoints(id, name, layoutId, pts) {
  const layout = LAYOUT_BY_ID[layoutId], used = new Set();
  const positions = pts.map(([x, y]) => { const c = nearestCell(layout, x, y, used); used.add(c.key); return c.key; });
  return { id, name, layout: layoutId, positions };
}

/** Starting formations for a new save: the classic wedge, and a two-row line. */
export function defaultFormations() {
  const S = SPACING;
  const wedge = fromPoints('wedge', 'Wedge', 'honeycomb', [[0, S], [0, 0], [H, S / 2], [-H, S / 2], [H, -S / 2], [-H, -S / 2], [0, -S]]);
  const line = fromPoints('line', 'Line', 'staggered', [[0, 0], [-S, 0], [S, 0], [-0.5 * S, -H], [0.5 * S, -H], [-1.5 * S, -H], [1.5 * S, -H]]);
  return { list: [wedge, line], slots: ['wedge', 'line'] };
}

/** Moves a formation to another layout, keeping each position as close to where it was as possible. */
export function changeLayout(f, layoutId) {
  const to = LAYOUT_BY_ID[layoutId], used = new Set();
  const positions = f.positions.map(k => {
    const c = cellOf(f, k), n = nearestCell(to, c.x, c.y, used);
    used.add(n.key);
    return n.key;
  });
  return { ...f, layout: layoutId, positions };
}

/**
 * Cell keys for the first n units. A formation saved for a smaller party gets its extra units
 * placed in the nearest free spots behind it until the player edits it.
 */
export function fillPositions(f, n) {
  const keys = f.positions.filter(k => cellOf(f, k)).slice(0, n);
  const layout = layoutOf(f), taken = new Set(keys);
  if (!keys.length && n) keys.push(nearestCell(layout, 0, 0).key), taken.add(keys[0]);
  while (keys.length < n) {
    let best = null, bs = Infinity;
    for (const c of layout.cells) {
      if (taken.has(c.key)) continue;
      let near = Infinity, touching = 0;
      for (const k of keys) {
        const o = cellOf(f, k), d = Math.hypot(o.x - c.x, o.y - c.y);
        near = Math.min(near, d);
        if (d < SPACING * 1.05) touching++;
      }
      // Touching the formation (the more neighbors the better), then furthest back, then central.
      const score = (touching ? -1.5 * touching : 100 + near) + c.y / SPACING + Math.abs(c.x) * 0.1 / SPACING;
      if (score < bs) { bs = score; best = c; }
    }
    if (!best) break;
    keys.push(best.key); taken.add(best.key);
  }
  return keys;
}

/** World offsets [forward, right] for n units, centered on the middle of the occupied spots. */
export function formationOffsets(f, n) {
  const cells = fillPositions(f, n).map(k => cellOf(f, k));
  if (!cells.length) return [];
  const cx = cells.reduce((a, c) => a + c.x, 0) / cells.length, cy = cells.reduce((a, c) => a + c.y, 0) / cells.length;
  return cells.map(c => [c.y - cy, c.x - cx]);
}

/** Small SVG picture of a formation (front up), with unit numbers. */
export function formationSvg(f, { size = 120, numbers = true, count = f.positions.length } = {}) {
  const layout = layoutOf(f), ext = layoutExtent(layout) + 0.3;
  const active = new Map(fillPositions(f, count).map((k, i) => [k, i + 1]));
  const dots = layout.cells.map(c => {
    const n = active.get(c.key), cx = c.x.toFixed(2), cy = (-c.y).toFixed(2);
    return n ? `<circle cx="${cx}" cy="${cy}" r="0.42" class="on"/>${numbers ? `<text x="${cx}" y="${cy}">${n}</text>` : ''}`
      : `<circle cx="${cx}" cy="${cy}" r="0.16" class="off"/>`;
  }).join('');
  return `<svg class="formation-svg" width="${size}" height="${size}" viewBox="${-ext} ${-ext} ${ext * 2} ${ext * 2}"><path class="front" d="M -0.5 ${-ext + 0.55} L 0 ${-ext + 0.1} L 0.5 ${-ext + 0.55}"/>${dots}</svg>`;
}
