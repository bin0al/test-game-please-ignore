// Tile map: a grid of tiles (1x1 world units). Game logic uses x (right) and y (down the image);
// rendering maps y to world z.
//
// A TileMap is built from a plain grid ({ w, h, cells, wrap }), so any source can feed it:
// a level's bitmap PNG read through its color legend (TileMap.fromImage), or later a procedural
// generator that stitches rooms together (see docs/maps-and-modes.md).
//
// Wrapping maps tile endlessly. Positions stay in unbounded world coordinates (so distances and
// directions never jump at a seam); only tile lookups wrap. Things far from the party are moved
// by whole map widths to the copy nearest it (rewrap), and the walls are drawn as a 3x3 block of
// copies around the party. Non-wrapping maps treat everything past the edge as solid.
import * as THREE from 'three';

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load map image ${src}`));
    img.src = src;
  });
}

const hex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');

// Shown for colors missing from the legend: a plain wall.
const UNKNOWN_TILE = { walkable: false, height: 1 };
// Transparent pixels: nothing there. Not walkable, no floor or wall drawn, and shots fly over it,
// so a room's edge can be any shape instead of a hard grid edge.
export const VOID_TILE = { walkable: false, void: true };

export class TileMap {
  /** Reads a level's map block: `image` is a PNG, one pixel per tile, read through `legend` -> `tiles`. */
  static async fromImage(levelId, spec, data) {
    const img = await loadImage(spec.image);
    const canvas = document.createElement('canvas');
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    const legend = Object.fromEntries(Object.entries(spec.legend).map(([k, v]) => [k.toLowerCase(), v]));
    const w = img.width, h = img.height, cells = new Array(w * h), unknown = new Set();
    for (let i = 0; i < w * h; i++) {
      if (px[i * 4 + 3] < 128) { cells[i] = VOID_TILE; continue; }
      const c = hex(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
      const tile = spec.tiles[legend[c]];
      if (!tile) unknown.add(c);
      cells[i] = tile ?? UNKNOWN_TILE;
    }
    for (const c of unknown) console.warn(`[content] Map color ${c} is not in the legend of level "${levelId}"; treated as wall.`);
    return new TileMap({ w, h, cells, wrap: !!spec.wrap }, data);
  }

  /**
   * grid: { w, h, cells: tile defs row by row, wrap }. A tile def is { walkable, height,
   * playerStart, marker, void }: `void` is empty space (see VOID_TILE); `marker` names a spot list in `this.markers` (tile centers), for
   * modes to place things (enemy spawns, chests, bosses, exits).
   */
  constructor(grid, data) {
    const { w, h, cells } = grid;
    this.w = w; this.h = h;
    this.wrap = !!grid.wrap;
    this.solid = new Uint8Array(w * h);
    this.heights = new Float32Array(w * h);
    this.voids = new Uint8Array(w * h);
    this.start = { x: w / 2, y: h / 2 };
    this.markers = {};
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, tile = cells[i];
      this.solid[i] = tile.walkable ? 0 : 1;
      this.voids[i] = tile.void ? 1 : 0;
      this.heights[i] = tile.walkable || tile.void ? 0 : (tile.height ?? 1);
      if (tile.playerStart) this.start = { x: x + 0.5, y: y + 0.5 };
      if (tile.marker) (this.markers[tile.marker] ??= []).push({ x: x + 0.5, y: y + 0.5 });
    }
    this.dist = new Int32Array(w * h);
    this.queue = new Int32Array(w * h);
    this.flowFrom = -1;
    this.data = data;
    this.copies = [];
  }

  /** Tile index for tile coordinates, or -1 off a non-wrapping map. */
  index(tx, ty) {
    if (this.wrap) {
      tx %= this.w; if (tx < 0) tx += this.w;
      ty %= this.h; if (ty < 0) ty += this.h;
    } else if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return -1;
    return ty * this.w + tx;
  }

  isSolid(tx, ty) { const i = this.index(tx, ty); return i < 0 || this.solid[i] === 1; }
  isSolidAt(x, y) { return this.isSolid(Math.floor(x), Math.floor(y)); }

  /** Do shots stop here? Walls yes; void and past a non-wrapping map's edge no (shots expire on their own). */
  blocksShotAt(x, y) { const i = this.index(Math.floor(x), Math.floor(y)); return i >= 0 && this.solid[i] === 1 && !this.voids[i]; }

  /**
   * Wrapping maps: moves each thing in `lists` by whole map sizes to the copy nearest (cx, cy),
   * so nothing drifts more than half a map from the party. No-op on non-wrapping maps.
   */
  rewrap(lists, cx, cy) {
    if (!this.wrap) return;
    const { w, h } = this;
    for (const list of lists) for (const o of list) {
      const dx = o.x - cx, dy = o.y - cy;
      if (dx > w / 2 || dx < -w / 2) o.x -= Math.round(dx / w) * w;
      if (dy > h / 2 || dy < -h / 2) o.y -= Math.round(dy / h) * h;
    }
  }

  /** Pushes a circle entity out of solid tiles. */
  collide(e, r) {
    const x0 = Math.floor(e.x - r), x1 = Math.floor(e.x + r);
    const y0 = Math.floor(e.y - r), y1 = Math.floor(e.y + r);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (!this.isSolid(tx, ty)) continue;
      const cx = Math.max(tx, Math.min(e.x, tx + 1));
      const cy = Math.max(ty, Math.min(e.y, ty + 1));
      let dx = e.x - cx, dy = e.y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2), push = r - d;
        e.x += dx / d * push; e.y += dy / d * push;
      } else {
        // Center inside the tile: push out along the shallowest axis.
        const left = e.x - tx, right = tx + 1 - e.x, up = e.y - ty, down = ty + 1 - e.y;
        const m = Math.min(left, right, up, down);
        if (m === left) e.x = tx - r; else if (m === right) e.x = tx + 1 + r;
        else if (m === up) e.y = ty - r; else e.y = ty + 1 + r;
      }
    }
  }

  /** Does a straight line between two points stay off solid tiles? (sampled) */
  lineClear(x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.ceil(d / 0.4);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.isSolidAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
    }
    return true;
  }

  /** Breadth-first distance field from the target tile; enemies walk downhill. Wraps on wrapping maps. */
  updateFlow(x, y) {
    const start = this.index(Math.floor(x), Math.floor(y));
    if (start < 0 || start === this.flowFrom || this.solid[start]) return;
    this.flowFrom = start;
    const { w, h, dist, solid, queue, wrap } = this;
    dist.fill(-1);
    let head = 0, tail = 0;
    dist[start] = 0; queue[tail++] = start;
    while (head < tail) {
      const i = queue[head++];
      const cx = i % w, cy = (i / w) | 0, nd = dist[i] + 1;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        let nx = cx + ox, ny = cy + oy;
        if (wrap) { nx = (nx + w) % w; ny = (ny + h) % h; }
        else if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (solid[n] || dist[n] !== -1) continue;
        if (ox && oy && (solid[cy * w + nx] || solid[ny * w + cx])) continue; // no corner cutting
        dist[n] = nd; queue[tail++] = n;
      }
    }
  }

  distanceAt(x, y) {
    const i = this.index(Math.floor(x), Math.floor(y));
    return i < 0 ? -1 : this.dist[i];
  }

  /** Unit direction toward the next tile on the path, or null when close enough to go direct. */
  flowDirection(x, y, out) {
    const tx = Math.floor(x), ty = Math.floor(y);
    const here = this.distanceAt(x, y);
    if (here <= 1) return null;
    let best = here, bx = 0, by = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const nx = tx + ox, ny = ty + oy;
      if (this.isSolid(nx, ny)) continue;
      if (ox && oy && (this.isSolid(tx + ox, ty) || this.isSolid(tx, ty + oy))) continue;
      const d = this.dist[this.index(nx, ny)];
      if (d >= 0 && d < best) { best = d; bx = nx; by = ny; }
    }
    if (best === here) return null;
    const dx = bx + 0.5 - x, dy = by + 0.5 - y, len = Math.hypot(dx, dy) || 1;
    out.x = dx / len; out.y = dy / len;
    return out;
  }

  buildMeshes(scene) {
    const { color } = this.data;
    const group = new THREE.Group();
    // Floor: one plane with a subtle checker texture, one texel per tile.
    const tex = new Uint8Array(this.w * this.h * 4);
    const a = color('floor').rgb, b = color('floorAlt').rgb;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const c = (x + y) % 2 ? a : b;
      const i = ((this.h - 1 - y) * this.w + x) * 4;
      tex[i] = c[0] * 255; tex[i + 1] = c[1] * 255; tex[i + 2] = c[2] * 255; tex[i + 3] = this.voids[y * this.w + x] ? 0 : 255;
    }
    const texture = new THREE.DataTexture(tex, this.w, this.h);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.needsUpdate = true;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(this.w, this.h), new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.5 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(this.w / 2, 0, this.h / 2);
    group.add(floor);

    let n = 0;
    for (let i = 0; i < this.solid.length; i++) n += this.solid[i] && !this.voids[i] ? 1 : 0;
    if (n) {
      const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: color('wall').three }), n);
      const m = new THREE.Matrix4();
      let k = 0;
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x;
        if (!this.solid[i] || this.voids[i]) continue;
        const hgt = this.heights[i];
        m.makeScale(1, hgt, 1).setPosition(x + 0.5, hgt / 2, y + 0.5);
        walls.setMatrixAt(k++, m);
      }
      group.add(walls);
    }
    // A wrapping map draws a 3x3 block of copies (sharing geometry) around the party's copy.
    this.copies = this.wrap ? Array.from({ length: 9 }, (_, i) => (i ? group.clone() : group)) : [group];
    for (const c of this.copies) scene.add(c);
    this.copyAt = null;
  }

  /** Per frame: keeps the wrap copies centered on the map copy the party stands in. */
  render(cx, cy) {
    if (!this.wrap) return;
    const px = Math.floor(cx / this.w), py = Math.floor(cy / this.h), key = `${px},${py}`;
    if (key === this.copyAt) return;
    this.copyAt = key;
    this.copies.forEach((c, i) => c.position.set((px + (i % 3) - 1) * this.w, 0, (py + Math.floor(i / 3) - 1) * this.h));
  }

  /** A walkable, reachable point roughly `radius` away from (cx, cy). */
  spawnPoint(cx, cy, minR, maxR, rng) {
    for (let attempt = 0; attempt < 16; attempt++) {
      const ang = rng() * Math.PI * 2, r = minR + rng() * (maxR - minR);
      const x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r;
      if (this.isSolidAt(x, y) || this.distanceAt(x, y) < 0) continue;
      return { x, y };
    }
    return null;
  }

  /** A marker spot (see constructor) chosen at random, or null if the map has none. */
  randomMarker(name, rng) {
    const list = this.markers[name];
    return list?.length ? list[Math.floor(rng() * list.length)] : null;
  }
}
