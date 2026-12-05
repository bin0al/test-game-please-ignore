// XP gems: dropped by enemies, merge with nearby gems, fly to the player inside pickup range.
import * as THREE from 'three';
import { SpatialHash } from './spatial.js';

const MAX_GEMS = 800;

export class Gems {
  constructor(g) {
    this.g = g;
    this.list = [];
    this.hash = new SpatialHash(2);
    this.mergeTimer = 0;
    const geo = new THREE.OctahedronGeometry(0.13);
    geo.scale(1, 1.7, 1);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ emissive: 0x111111 }), MAX_GEMS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    g.scene.add(this.mesh);
    this.small = g.data.color('xp').three;
    this.large = g.data.color('xpLarge').three;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color(); this._y = new THREE.Vector3(0, 1, 0);
  }

  reset() { this.list = []; }

  drop(x, y, value) {
    if (this.list.length >= MAX_GEMS) {
      // Fold into the nearest gem instead of dropping more.
      let best = this.list[0], bd = Infinity;
      for (const gem of this.list) { const d = (gem.x - x) ** 2 + (gem.y - y) ** 2; if (d < bd) { bd = d; best = gem; } }
      best.value += value;
      return;
    }
    this.list.push({ x, y, value, radius: 0.15, flying: false, dead: false, spin: this.g.rng() * 6 });
  }

  update(dt) {
    const g = this.g, pl = g.player, cfg = g.data.game.gems;
    this.mergeTimer -= dt;
    if (this.mergeTimer <= 0) { this.mergeTimer = 0.5; this.merge(cfg.mergeRadius); }
    const range = pl.stats.pickupRange;
    for (const gem of this.list) {
      const dx = pl.x - gem.x, dy = pl.y - gem.y, d = Math.hypot(dx, dy);
      if (!gem.flying && d < range) gem.flying = true;
      if (gem.flying) {
        const step = Math.min(d, cfg.flySpeed * dt);
        gem.x += dx / (d || 1) * step; gem.y += dy / (d || 1) * step;
        if (d < cfg.collectRadius) { gem.dead = true; g.gainXp(gem.value); }
      }
    }
    this.list = this.list.filter(gem => !gem.dead);
  }

  merge(radius) {
    this.hash.clear();
    for (const gem of this.list) if (!gem.flying) this.hash.insert(gem);
    for (const gem of this.list) {
      if (gem.dead || gem.flying) continue;
      this.hash.query(gem.x, gem.y, radius, o => {
        if (o === gem || o.dead || o.flying) return;
        if ((o.x - gem.x) ** 2 + (o.y - gem.y) ** 2 > radius * radius) return;
        const total = gem.value + o.value;
        gem.x = (gem.x * gem.value + o.x * o.value) / total;
        gem.y = (gem.y * gem.value + o.y * o.value) / total;
        gem.value = total;
        o.dead = true;
      });
    }
    this.list = this.list.filter(gem => !gem.dead);
  }

  render() {
    const t = this.g.time;
    let n = 0;
    for (const gem of this.list) {
      const size = Math.min(2.6, 1 + Math.log2(gem.value) * 0.35);
      this._q.setFromAxisAngle(this._y, t * 2 + gem.spin);
      this._p.set(gem.x, 0.3 + Math.sin(t * 4 + gem.spin) * 0.05, gem.y);
      this._s.setScalar(size);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(n, this._m);
      this.mesh.setColorAt(n, this._c.copy(this.small).lerp(this.large, Math.min(1, Math.log2(gem.value) / 5)));
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
