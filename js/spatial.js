// Uniform-grid spatial hash for circle entities ({x, y, radius}). Rebuilt every frame.
export class SpatialHash {
  constructor(cellSize = 2) {
    this.cell = cellSize;
    this.buckets = new Map();
    this.used = [];
  }
  // Room for about a million cells each way (wrapping maps let the party walk forever).
  key(cx, cy) { return (cx + 1048576) * 2097152 + (cy + 1048576); }
  clear() {
    for (const b of this.used) b.length = 0;
    this.used.length = 0;
  }
  insert(e) {
    const k = this.key(Math.floor(e.x / this.cell), Math.floor(e.y / this.cell));
    let b = this.buckets.get(k);
    if (!b) { b = []; this.buckets.set(k, b); }
    if (b.length === 0) this.used.push(b);
    b.push(e);
  }
  /** Calls fn(e) for every entity whose cell overlaps the query circle (caller does exact tests). */
  query(x, y, r, fn) {
    const c = this.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const b = this.buckets.get(this.key(cx, cy));
      if (b) for (let i = 0; i < b.length; i++) fn(b[i]);
    }
  }
  /** Entities whose circle overlaps the query circle. */
  within(x, y, r, out = []) {
    out.length = 0;
    this.query(x, y, r + 1.2, e => {
      const d = r + e.radius;
      const dx = e.x - x, dy = e.y - y;
      if (dx * dx + dy * dy <= d * d) out.push(e);
    });
    return out;
  }
}
