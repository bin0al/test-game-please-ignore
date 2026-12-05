// Tile map read from a bitmap PNG (one pixel = one 1x1 tile) using the level's color legend.
// Game logic uses x (right) and y (down the image); rendering maps y to world z.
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

export class TileMap {
  static async load(level, data) {
    const img = await loadImage(level.map);
    const canvas = document.createElement('canvas');
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    return new TileMap(level, data, img.width, img.height, px);
  }

  constructor(level, data, w, h, px) {
    this.w = w; this.h = h;
    this.solid = new Uint8Array(w * h);
    this.heights = new Float32Array(w * h);
    this.start = { x: w / 2, y: h / 2 };
    const legend = Object.fromEntries(Object.entries(level.legend).map(([k, v]) => [k.toLowerCase(), v]));
    const unknown = new Set();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const c = hex(px[i], px[i + 1], px[i + 2]);
      const tileId = legend[c];
      const tile = level.tiles[tileId];
      if (!tile) { unknown.add(c); this.solid[y * w + x] = 1; this.heights[y * w + x] = 1; continue; }
      this.solid[y * w + x] = tile.walkable ? 0 : 1;
      this.heights[y * w + x] = tile.walkable ? 0 : (tile.height ?? 1);
      if (tile.playerStart) this.start = { x: x + 0.5, y: y + 0.5 };
    }
    for (const c of unknown) console.warn(`[content] Map color ${c} is not in the legend of level "${level.id}"; treated as wall.`);
    this.dist = new Int32Array(w * h);
    this.flowFrom = -1;
    this.data = data;
  }

  isSolid(tx, ty) { return tx < 0 || ty < 0 || tx >= this.w || ty >= this.h || this.solid[ty * this.w + tx] === 1; }
  isSolidAt(x, y) { return this.isSolid(Math.floor(x), Math.floor(y)); }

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

  /** Breadth-first distance field from the target tile; enemies walk downhill. */
  updateFlow(x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    const start = ty * this.w + tx;
    if (start === this.flowFrom || this.isSolid(tx, ty)) return;
    this.flowFrom = start;
    const { w, h, dist, solid } = this;
    dist.fill(-1);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;
    dist[start] = 0; queue[tail++] = start;
    while (head < tail) {
      const i = queue[head++];
      const cx = i % w, cy = (i / w) | 0, nd = dist[i] + 1;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = cx + ox, ny = cy + oy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (solid[n] || dist[n] !== -1) continue;
        if (ox && oy && (solid[cy * w + nx] || solid[ny * w + cx])) continue; // no corner cutting
        dist[n] = nd; queue[tail++] = n;
      }
    }
  }

  distanceAt(x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return -1;
    return this.dist[ty * this.w + tx];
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
      const d = this.dist[ny * this.w + nx];
      if (d >= 0 && d < best) { best = d; bx = nx; by = ny; }
    }
    if (best === here) return null;
    const dx = bx + 0.5 - x, dy = by + 0.5 - y, len = Math.hypot(dx, dy) || 1;
    out.x = dx / len; out.y = dy / len;
    return out;
  }

  buildMeshes(scene) {
    const { color } = this.data;
    // Floor: one plane with a subtle checker texture, one texel per tile.
    const tex = new Uint8Array(this.w * this.h * 4);
    const a = color('floor').rgb, b = color('floorAlt').rgb;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const c = (x + y) % 2 ? a : b;
      const i = ((this.h - 1 - y) * this.w + x) * 4;
      tex[i] = c[0] * 255; tex[i + 1] = c[1] * 255; tex[i + 2] = c[2] * 255; tex[i + 3] = 255;
    }
    const texture = new THREE.DataTexture(tex, this.w, this.h);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.needsUpdate = true;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(this.w, this.h), new THREE.MeshLambertMaterial({ map: texture }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(this.w / 2, 0, this.h / 2);
    scene.add(floor);

    let n = 0;
    for (let i = 0; i < this.solid.length; i++) n += this.solid[i];
    const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: color('wall').three }), n);
    const m = new THREE.Matrix4();
    let k = 0;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const i = y * this.w + x;
      if (!this.solid[i]) continue;
      const hgt = this.heights[i];
      m.makeScale(1, hgt, 1).setPosition(x + 0.5, hgt / 2, y + 0.5);
      walls.setMatrixAt(k++, m);
    }
    scene.add(walls);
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
}
