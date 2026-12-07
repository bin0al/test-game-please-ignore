// Things the party collects by walking near them.
// Gems: XP dropped by every enemy; nearby gems merge, and their color follows their value.
// Coins: gold, rolled per enemy (goldChance, gold in enemies.json) separately from item drops.
// Drops: rare item pickups (food, buffs, black hole) rolled from data/drops.json.
// All are pulled in once inside the party's pickup range (measured from the party's center).
import * as THREE from 'three';
import { SpatialHash } from './spatial.js';
import { okhsl } from './color.js';

const MAX_GEMS = 800;
const MAX_COINS = 300;
const COIN_FALL_SPEED = 9; // tiles per second for coins dropping from the sky
const PULL_ACCEL = 30; // flying pickups speed up so a Black Hole can reel in the whole map

/** Pickup range in world units, from the party's center (Collection Range upgrades widen it). */
export const pickupRange = g => (g.data.game.pickupRange ?? 2.6) * (1 + (g.party?.mods.pickupRange ?? 0));

/** Moves a flying pickup toward the party. Returns true once it is close enough to collect. */
function fly(g, o, dt) {
  const pl = g.party, cfg = g.data.game.gems;
  const dx = pl.x - o.x, dy = pl.y - o.y, d = Math.hypot(dx, dy);
  o.flyTime += dt;
  const step = Math.min(d, (cfg.flySpeed + PULL_ACCEL * o.flyTime) * dt);
  o.x += dx / (d || 1) * step; o.y += dy / (d || 1) * step;
  return d < cfg.collectRadius;
}

/**
 * Color table from smallColor to largeColor through OKHSL, going around the hue circle the way
 * that passes colorHueVia. Hue, saturation and lightness all move together.
 */
function gemColorRamp(data, steps = 64) {
  const cfg = data.game.gems;
  const a = data.colors[cfg.smallColor ?? 'xp'], b = data.colors[cfg.largeColor ?? 'xpLarge'];
  const out = [];
  if (!a?.spec?.okhsl || !b?.spec?.okhsl) {
    for (let i = 0; i <= steps; i++) out.push(a.three.clone().lerp(b.three, i / steps));
    return out;
  }
  const [h0, s0, l0] = a.spec.okhsl, [h1, s1, l1] = b.spec.okhsl;
  const up = ((h1 - h0) % 360 + 360) % 360; // degrees going up the hue circle
  let dh = up - 360;                        // otherwise go down
  if (cfg.colorHueVia != null) {
    if ((((cfg.colorHueVia - h0) % 360 + 360) % 360) <= up) dh = up;
  } else if (up <= 180) dh = up;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rgb = okhsl(((h0 + dh * t) % 360 + 360) % 360, s0 + (s1 - s0) * t, l0 + (l1 - l0) * t);
    out.push(new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace));
  }
  return out;
}

export class Gems {
  constructor(g) {
    this.g = g;
    this.list = [];
    this.hash = new SpatialHash(2);
    this.mergeTimer = 0;
    const geo = new THREE.OctahedronGeometry(0.13);
    geo.scale(1, 1.7, 1);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ flatShading: true }), MAX_GEMS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    g.scene.add(this.mesh);
    this.ramp = gemColorRamp(g.data);
    this.logLarge = Math.log(Math.max(2, g.data.game.gems.largeAtValue ?? 32));
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._y = new THREE.Vector3(0, 1, 0);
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
    this.list.push({ x, y, value, flying: false, flyTime: 0, dead: false, spin: this.g.rng() * 6 });
  }

  /** Pull every gem on the map toward the party. */
  collectAll() { for (const gem of this.list) gem.flying = true; }

  update(dt) {
    const g = this.g, pl = g.party;
    this.mergeTimer -= dt;
    if (this.mergeTimer <= 0) { this.mergeTimer = 0.5; this.merge(g.data.game.gems.mergeRadius); }
    const r2 = pickupRange(g) ** 2;
    for (const gem of this.list) {
      if (!gem.flying && (pl.x - gem.x) ** 2 + (pl.y - gem.y) ** 2 < r2) gem.flying = true;
      if (gem.flying && fly(g, gem, dt)) { gem.dead = true; g.gainXp(gem.value); }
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
    const t = this.g.time, last = this.ramp.length - 1;
    let n = 0;
    for (const gem of this.list) {
      const size = Math.min(2.6, 1 + Math.log2(gem.value) * 0.35);
      this._q.setFromAxisAngle(this._y, t * 2 + gem.spin);
      this._p.set(gem.x, 0.3 + Math.sin(t * 4 + gem.spin) * 0.05, gem.y);
      this._s.setScalar(size);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(n, this._m);
      const k = Math.min(1, Math.max(0, Math.log(gem.value) / this.logLarge));
      this.mesh.setColorAt(n, this.ramp[Math.round(k * last)]);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// ---------- Gold ----------

export class Coins {
  constructor(g) {
    this.g = g;
    this.list = [];
    const geo = new THREE.CylinderGeometry(0.15, 0.15, 0.05, 10);
    geo.rotateX(Math.PI / 2); // stand on edge, spin about the vertical axis
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: g.data.color('gold').three, flatShading: true }), MAX_COINS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    g.scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._y = new THREE.Vector3(0, 1, 0);
  }

  /** Rolls an enemy's gold. Enemy Strength raises the chance (past 100% it adds to the amount). */
  onEnemyKilled(e) {
    const g = this.g, base = e.def.goldChance ?? 0;
    if (!base || !e.def.gold) return;
    const chance = base * (1 + g.enemyBonus.rewards);
    const rolls = Math.floor(chance) + (g.rng() < chance % 1 ? 1 : 0);
    if (rolls) this.drop(e.x, e.y, e.def.gold * rolls);
  }

  /** fall: height it drops in from (Midas' Rain); it can't be picked up until it lands. */
  drop(x, y, value, { fall = 0 } = {}) {
    if (this.list.length >= MAX_COINS) { this.list[this.list.length - 1].value += value; return; }
    const a = this.g.rng() * Math.PI * 2;
    this.list.push({ x: x + Math.cos(a) * 0.2, y: y + Math.sin(a) * 0.2, value, flying: false, flyTime: 0, dead: false, spin: this.g.rng() * 6, fall });
  }

  collectAll() { for (const c of this.list) c.flying = true; }

  update(dt) {
    const g = this.g, pl = g.party, r2 = pickupRange(g) ** 2;
    for (const c of this.list) {
      if (c.fall > 0) { c.fall = Math.max(0, c.fall - COIN_FALL_SPEED * dt); continue; }
      if (!c.flying && (pl.x - c.x) ** 2 + (pl.y - c.y) ** 2 < r2) c.flying = true;
      if (c.flying && fly(g, c, dt)) { c.dead = true; g.gainGold(c.value); }
    }
    this.list = this.list.filter(c => !c.dead);
  }

  render() {
    const t = this.g.time;
    let n = 0;
    for (const c of this.list) {
      this._q.setFromAxisAngle(this._y, t * 3 + c.spin);
      this._p.set(c.x, 0.28 + Math.sin(t * 4 + c.spin) * 0.05 + c.fall, c.y);
      this._s.setScalar(Math.min(1.8, 1 + Math.log2(c.value) * 0.15));
      this.mesh.setMatrixAt(n++, this._m.compose(this._p, this._q, this._s));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------- Item drops ----------

/** Low-poly models for drops, built from shared geometry. `color` is the pickup's palette color. */
const MODELS = {
  burger(part, color, dark) {
    return [
      part(new THREE.CylinderGeometry(0.26, 0.24, 0.08, 10), color, 0, 0.04),
      part(new THREE.CylinderGeometry(0.28, 0.28, 0.07, 10), dark, 0, 0.115),
      part(new THREE.SphereGeometry(0.27, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), color, 0, 0.15, [1, 0.55, 1]),
    ];
  },
  blackHole(part, color, dark) {
    return [
      part(new THREE.IcosahedronGeometry(0.2, 1), dark, 0, 0.1),
      part(new THREE.TorusGeometry(0.3, 0.04, 4, 16), color, 0, 0.1, [1, 1, 1], [Math.PI / 2 - 0.35, 0, 0]),
    ];
  },
  can(part, color, dark) {
    return [
      part(new THREE.CylinderGeometry(0.14, 0.14, 0.36, 10), color, 0, 0.18),
      part(new THREE.CylinderGeometry(0.11, 0.14, 0.05, 10), dark, 0, 0.385),
    ];
  },
  mushroom(part, color, dark) {
    const spot = new THREE.Color(0xf2f0e6), stem = new THREE.Color(0xe8e0c8);
    const out = [
      part(new THREE.CylinderGeometry(0.09, 0.11, 0.2, 8), stem, 0, 0.1),
      part(new THREE.SphereGeometry(0.26, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), color, 0, 0.17, [1, 0.8, 1]),
    ];
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      out.push(part(new THREE.SphereGeometry(0.055, 6, 4), spot, Math.cos(a) * 0.17, 0.27, [1, 0.6, 1]));
      out[out.length - 1].position.z = Math.sin(a) * 0.17;
    }
    out.push(part(new THREE.SphereGeometry(0.06, 6, 4), spot, 0, 0.375, [1, 0.5, 1]));
    return out;
  },
  badge(part, color) {
    const shape = new THREE.Shape();
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.16 : 0.3;
      shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false });
    geo.translate(0, 0, -0.03);
    return [part(geo, color, 0, 0.3)];
  },
};

/** Player-facing text for a pickup's effects, used on level-up offers. */
export function describePickup(def) {
  return (def.effects ?? []).map(e => {
    switch (e.type) {
      case 'heal': return `Heals your most hurt unit ${e.amount} HP.`;
      case 'healPercent': return `Heals your most hurt unit ${Math.round(e.percent * 100)}% of its max HP.`;
      case 'healParty': return `Heals every unit ${e.amount} HP.`;
      case 'healPartyPercent': return `Heals every unit ${Math.round(e.percent * 100)}% of its max HP.`;
      case 'buff': return `+${Math.round(e.value * 100)}% ${e.stat === 'attackSpeed' ? 'attack speed' : e.stat} for the party, ${e.durationSeconds}s.`;
      case 'collectAll': return 'Pulls every XP gem, coin and item on the map to you, except other Black Holes.';
      default: return '';
    }
  }).join(' ');
}

export class Drops {
  constructor(g) {
    this.g = g;
    this.list = [];
    this.defs = g.data.drops;
    this.materials = new Map();
    this.shadowGeo = new THREE.CircleGeometry(0.4, 12);
    this.shadowMat = new THREE.MeshBasicMaterial({ color: g.data.color('shadow').three, transparent: true, opacity: 0.45, depthWrite: false });
    this.glowColor = g.data.color('drop.glow').three;
    this.templates = {};
  }

  material(color) {
    const key = color.getHexString();
    if (!this.materials.has(key)) this.materials.set(key, new THREE.MeshLambertMaterial({ color, flatShading: true }));
    return this.materials.get(key);
  }

  /** Builds the scene object for one pickup. Each pickup type is built once, then cloned (clones share geometry). */
  build(id, def) {
    let template = this.templates[id];
    if (!template) {
      const color = this.g.data.color(def.color).three;
      const dark = color.clone().multiplyScalar(0.35);
      const part = (geo, c, x, y, scale = [1, 1, 1], rot = [0, 0, 0]) => {
        const mesh = new THREE.Mesh(geo, this.material(c));
        mesh.position.set(x, y, 0); mesh.scale.set(...scale); mesh.rotation.set(...rot);
        return mesh;
      };
      template = this.templates[id] = new THREE.Group();
      for (const m of (MODELS[def.model] ?? MODELS.can)(part, color, dark)) template.add(m);
    }
    const group = new THREE.Group(), spinner = template.clone();
    spinner.scale.setScalar(1.4);
    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012;
    group.add(shadow, spinner);
    this.g.scene.add(group);
    return { group, spinner };
  }

  /**
   * The pickup an id actually becomes: with a Mushroom-Loving Red Plumber in the party, healing
   * items turn into green mushrooms that heal every unit by the same amount. Returns { id, def }.
   */
  resolve(id) {
    const def = this.defs.pickups[id];
    const heals = def?.effects?.some(e => e.type === 'heal' || e.type === 'healPercent');
    if (!heals || !this.g.party?.units.some(u => u.capstone?.mushrooms)) return { id, def };
    const mid = `mushroom:${id}`;
    this.mushrooms ??= {};
    this.mushrooms[mid] ??= {
      name: 'Green Mushroom', model: 'mushroom', color: 'drop.mushroom',
      effects: def.effects.map(e => e.type === 'heal' ? { type: 'healParty', amount: e.amount }
        : e.type === 'healPercent' ? { type: 'healPartyPercent', percent: e.percent } : e),
    };
    return { id: mid, def: this.mushrooms[mid] };
  }

  /**
   * Rolls the drop table for a dead enemy (Item Drop Chance, Enemy Strength and capstones with
   * `dropChance` raise the chance).
   */
  onEnemyKilled(e) {
    const s = this.g.shopBonus;
    let capBonus = 0;
    for (const u of this.g.party.units) capBonus += u.capstone?.dropChance ?? 0;
    const chance = (e.dropChance ?? e.def.dropChance ?? 0) * (1 + s.dropChance + this.g.enemyBonus.rewards + capBonus);
    if (!chance || this.g.rng() >= chance) return;
    let rolls = 1, made = 0;
    const max = this.defs.maxPerKill ?? 8;
    while (rolls > 0 && made < max) {
      rolls--;
      const entry = this.pick();
      if (entry.rollAgain) rolls += entry.rollAgain;
      else { this.spawn(entry.pickup, e.x, e.y, made); made++; }
    }
  }

  pick() {
    const table = this.defs.table;
    let r = this.g.rng() * table.reduce((s, t) => s + t.weight, 0);
    for (const t of table) { r -= t.weight; if (r < 0) return t; }
    return table[table.length - 1];
  }

  spawn(id, x, y, index = 0) {
    let def;
    ({ id, def } = this.resolve(id));
    if (!def || this.list.length >= (this.defs.maxOnMap ?? 80)) return;
    // Extra drops from one kill fan out so they don't stack on one spot.
    const o = { id, def, x, y, flying: false, flyTime: 0, dead: false, phase: this.g.rng() * 6 };
    if (index > 0) {
      const a = this.g.rng() * Math.PI * 2, r = 0.5 + 0.25 * Math.sqrt(index);
      o.x += Math.cos(a) * r; o.y += Math.sin(a) * r;
      this.g.map.collide(o, 0.2);
    }
    Object.assign(o, this.build(id, def));
    this.list.push(o);
  }

  /** Pull every drop on the map toward the party. */
  /** Pulls every drop except other collect-all drops (Black Holes), so those can be saved for later. */
  collectAll() { for (const o of this.list) if (!o.def.effects?.some(e => e.type === 'collectAll')) o.flying = true; }

  update(dt) {
    const g = this.g, pl = g.party;
    const r2 = pickupRange(g) ** 2;
    for (const o of this.list) {
      if (o.dead) continue;
      if (!o.flying && (pl.x - o.x) ** 2 + (pl.y - o.y) ** 2 < r2) o.flying = true;
      if (o.flying && fly(g, o, dt)) { o.dead = true; this.collect(o); }
    }
    for (const o of this.list) if (o.dead) g.scene.remove(o.group);
    this.list = this.list.filter(o => !o.dead);
  }

  collect(o) {
    this.applyPickup(o.id, o.def);
    this.g.fx.ring(this.g.party.x, this.g.party.y, 1.3, this.glowColor, 0.35);
  }

  /** Runs a pickup's effects (from the ground, or chosen on level-up). */
  applyPickup(id, def) {
    const g = this.g, pl = g.party;
    const lines = [];
    for (const e of def.effects ?? []) {
      switch (e.type) {
        // Healing drops go to the most hurt unit.
        case 'heal': { const u = pl.mostHurt(); if (u) g.combat.heal(u, e.amount); lines.push(`+${e.amount} HP`); break; }
        case 'healPercent': { const u = pl.mostHurt(); if (u) g.combat.heal(u, u.maxHp * e.percent); break; }
        case 'healParty': { for (const u of pl.units) g.combat.heal(u, e.amount); lines.push(`+${e.amount} HP to everyone`); break; }
        case 'healPartyPercent': { for (const u of pl.units) g.combat.heal(u, u.maxHp * e.percent); break; }
        // Buff drops affect the whole party.
        case 'buff':
          g.addPartyBuff({ key: `drop:${id}:${e.stat}`, stat: e.stat, value: e.value, duration: e.durationSeconds });
          lines.push(`+${Math.round(e.value * 100)}% ${e.stat === 'attackSpeed' ? 'attack speed' : e.stat} for ${e.durationSeconds}s`);
          break;
        case 'collectAll': g.gems.collectAll(); g.coins.collectAll(); this.collectAll(); break;
      }
    }
    g.hud.toast(lines.length ? `${def.name}: ${lines.join(', ')}` : def.name);
  }

  render() {
    const g = this.g, t = g.time, highlight = g.party.mods.highlightDrops;
    for (const o of this.list) {
      o.group.position.set(o.x, 0, o.y);
      o.spinner.position.y = 0.12 + Math.sin(t * 3 + o.phase) * 0.06;
      o.spinner.rotation.y = t * 1.6 + o.phase;
      // Occult synergy: a glowing ring under every drop.
      if (highlight && !o.glow) {
        o.glow = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 24), new THREE.MeshBasicMaterial({ color: this.glowColor, transparent: true, opacity: 0.8, depthWrite: false }));
        o.glow.rotation.x = -Math.PI / 2; o.glow.position.y = 0.03;
        o.group.add(o.glow);
      }
      if (o.glow) { o.glow.visible = highlight; o.glow.scale.setScalar(1 + Math.sin(t * 5) * 0.12); }
    }
    this.renderArrows(highlight);
  }

  /** Occult synergy: arrows at the screen edge pointing to off-screen drops. */
  renderArrows(show) {
    const layer = this.g.hud.arrowLayer;
    const arrows = this.arrows ??= [];
    let n = 0;
    if (show) {
      const v = this._v ??= new THREE.Vector3(), cam = this.g.camera;
      for (const o of this.list) {
        v.set(o.x, 0.3, o.y).project(cam);
        if (Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1) continue;
        const ang = Math.atan2(-v.y, v.x);
        const k = 0.92 / Math.max(Math.abs(v.x), Math.abs(v.y));
        const sx = (v.x * k * 0.5 + 0.5) * innerWidth, sy = (-v.y * k * 0.5 + 0.5) * innerHeight;
        let el = arrows[n];
        if (!el) { el = arrows[n] = document.createElement('div'); el.className = 'drop-arrow'; layer.appendChild(el); }
        el.style.display = 'block';
        el.style.transform = `translate(${sx}px, ${sy}px) rotate(${ang}rad)`;
        n++;
      }
    }
    for (let i = n; i < arrows.length; i++) arrows[i].style.display = 'none';
  }

  dispose() { for (const o of this.list) this.g.scene.remove(o.group); this.list = []; for (const a of this.arrows ?? []) a.style.display = 'none'; }
}
