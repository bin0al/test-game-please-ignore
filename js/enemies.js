// Enemies: spawning (the run's mode decides what and when), flow-field movement, contact damage, rendering.
// One InstancedMesh per enemy type, plus one shared InstancedMesh for all fake shadows.
import * as THREE from 'three';
import { SpatialHash } from './spatial.js';
import { makeTesseract } from './tesseract.js';
import { esc } from './ui.js';

const GEOMETRY = {
  octahedron: () => new THREE.OctahedronGeometry(1),
  cube: () => new THREE.BoxGeometry(1.25, 1.25, 1.25),
  torus: () => new THREE.TorusGeometry(0.75, 0.3, 6, 12),
};
// Shapes built as their own animated model per enemy instead of an InstancedMesh (bosses: few at once).
const MODELS = { tesseract: makeTesseract };

export class Enemies {
  constructor(g) {
    this.g = g;
    this.list = [];
    this.hash = new SpatialHash(2);
    this.nextId = 1;
    const cap = g.mode.maxEnemies;
    this.meshes = {};
    for (const def of Object.values(g.data.enemyById)) {
      if (MODELS[def.shape]) continue;
      const make = GEOMETRY[def.shape];
      if (!make) console.warn(`[content] Enemy "${def.id}": unknown shape "${def.shape}".`);
      const mesh = new THREE.InstancedMesh((make ?? GEOMETRY.cube)(), new THREE.MeshLambertMaterial({ flatShading: true }), cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color());
      mesh.count = 0;
      mesh.frustumCulled = false;
      g.scene.add(mesh);
      this.meshes[def.id] = { mesh, base: g.data.color(def.color).three, n: 0 };
    }
    this.shadows = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16), new THREE.MeshBasicMaterial({ color: g.data.color('shadow').three, transparent: true, opacity: 0.45, depthWrite: false }), cap);
    this.shadows.frustumCulled = false;
    this.shadows.count = 0;
    g.scene.add(this.shadows);
    // Health bars for damaged enemies: flat quads facing the camera, drawn on top of everything.
    const bar = (color, order) => {
      const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false }), cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; m.renderOrder = order; m.count = 0;
      g.scene.add(m);
      return m;
    };
    this.barBack = bar(g.data.color('enemyHpBarBack').three, 10);
    this.barFill = bar(g.data.color('enemyHpBar').three, 11);
    this.flashColor = g.data.color('enemyHit').three;
    this.poisonColor = g.data.color('fx.poison').three;
    this.burnColor = g.data.color('fx.fire').three;
    this.holyFireColor = g.data.color('fx.holyFire').three;
    this.chillColor = g.data.color('fx.chill').three;
    this.paralyzeColor = g.data.color('fx.lightning').three;
    this.charmColor = g.data.color('fx.charm').three;
    this.stuckColor = g.data.color('fx.time').three;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color();
    this._flow = { x: 0, y: 0 };
    this._near = [];
  }

  reset() { this.list = []; this.hash.clear(); }

  spawn(def, x, y) {
    const g = this.g;
    // Enemy Strength upgrade and run rules: more HP and damage. The mode adds HP growth over time.
    const hp = def.hp * g.mode.enemyHpGrowth() * (1 + g.enemyBonus.hp);
    const e = {
      id: this.nextId++, def, x, y, hp, maxHp: hp, radius: def.size, speed: def.moveSpeed, armor: def.armor,
      damage: def.damage * (1 + g.enemyBonus.damage), xp: def.xp, flash: 0, dead: false, phase: g.rng() * 10,
      // statuses (see combat.js)
      dots: { burn: null, poison: null }, holyFire: [], chill: null, paralyzed: 0, speedMultiplier: 1,
      // Shaman effects: permanent multipliers and timed behaviors
      speedPerm: 1, powerPerm: 1, powerTaken: 0, haste: 0, empower: 0, taunt: 0, charm: 0, fear: 0, statusSrc: null,
      lastContact: -99,
    };
    if (MODELS[def.shape]) { e.model = MODELS[def.shape](g.data.color(def.color).three); g.scene.add(e.model.group); }
    if (def.boss) g.hud.toast(`${def.name} approaches!`);
    this.list.push(e);
    return e;
  }

  kill(e, src = null) {
    if (e.dead) return;
    e.dead = true;
    if (e.model) { this.g.scene.remove(e.model.group); e.model.dispose(); }
    this.g.onEnemyKilled(e, src);
  }

  /** Damage an enemy deals on contact (Shaman can raise or lower it). */
  contactDamage(e) { return e.damage * e.powerPerm * (e.empower > 0 ? 1.5 : 1); }

  /**
   * Enemies that call others (def.summon, the Tesseract): every `every` seconds, `count` enemies
   * from `enemies` appear around it, keeping at most `maxAlive` of its own alive. `dropChance`
   * replaces theirs, so a boss fight also feeds items.
   */
  summonTick(e, dt) {
    const s = e.def.summon, g = this.g;
    e.summonTimer = (e.summonTimer ?? s.first ?? s.every) - dt;
    if (e.summonTimer > 0) return;
    e.summonTimer = s.every;
    e.minions = (e.minions ?? []).filter(m => !m.dead);
    const n = Math.min(s.count, (s.maxAlive ?? Infinity) - e.minions.length, g.mode.maxEnemies - this.list.length);
    let made = 0;
    for (let i = 0; i < n; i++) {
      const def = g.data.enemyById[s.enemies[Math.floor(g.rng() * s.enemies.length)]];
      const pt = def && g.map.spawnPoint(e.x, e.y, e.radius + 0.6, e.radius + 2.2, g.rng);
      if (!pt) continue;
      const m = this.spawn(def, pt.x, pt.y);
      if (s.dropChance != null) m.dropChance = s.dropChance;
      e.minions.push(m);
      made++;
    }
    if (made) g.fx.ring(e.x, e.y, e.radius + 2, g.data.color(e.def.color).three, 0.5, 0.3);
  }

  /** Spawns one enemy just outside the visible area, at a walkable spot the party can reach. */
  spawnOffscreen(def) {
    const g = this.g, view = g.viewRadius();
    const pt = g.map.spawnPoint(g.party.x, g.party.y, view + 1, view + 4, g.rng);
    return pt ? this.spawn(def, pt.x, pt.y) : null;
  }

  update(dt) {
    const g = this.g, party = g.party, map = g.map, k = g.combat;
    map.updateFlow(party.x, party.y);

    // Statuses first (they can kill)
    for (const e of this.list) if (!e.dead) k.tickEnemy(e, dt);
    this.list = this.list.filter(e => !e.dead);

    this.hash.clear();
    for (const e of this.list) this.hash.insert(e);
    const taunters = this.list.filter(e => e.taunt > 0);
    const units = party.units;

    for (const e of this.list) {
      if (e.dead) continue;
      if (e.def.summon) this.summonTick(e, dt);
      // Pick a target: a charmed enemy hunts other enemies, a taunting enemy draws nearby ones,
      // otherwise the nearest unit (pathing toward the party around walls when far).
      let target = null, isEnemy = false;
      if (e.charm > 0) { target = k.nearest(e.x, e.y, 8, o => o !== e); isEnemy = !!target; }
      else if (taunters.length) {
        for (const t of taunters) if (t !== e && (t.x - e.x) ** 2 + (t.y - e.y) ** 2 < 16) { target = t; isEnemy = true; break; }
      }
      if (!target) {
        let bd = Infinity;
        for (const u of units) { const d = (u.x - e.x) ** 2 + (u.y - e.y) ** 2; if (d < bd) { bd = d; target = u; } }
      }
      const tx = target ? target.x : party.x, ty = target ? target.y : party.y;
      let dx = tx - e.x, dy = ty - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      dx /= dist; dy /= dist;
      if (e.fear > 0) { dx = -(party.x - e.x); dy = -(party.y - e.y); const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; }
      else if (!isEnemy && dist > 2) {
        const f = map.flowDirection(e.x, e.y, this._flow);
        if (f && !map.lineClear(e.x, e.y, tx, ty)) { dx = f.x; dy = f.y; }
      }
      // Separation from neighbors
      let sx = 0, sy = 0;
      this.hash.query(e.x, e.y, e.radius + 1, o => {
        if (o === e) return;
        const ox = e.x - o.x, oy = e.y - o.y, d2 = ox * ox + oy * oy, rr = e.radius + o.radius;
        if (d2 < rr * rr && d2 > 1e-6) { const d = Math.sqrt(d2), push = (rr - d) / rr; sx += ox / d * push; sy += oy / d * push; }
      });
      const speed = e.speed * e.speedMultiplier, push = e.stuck > 0 ? 0 : 2.5; // stuck: not even shoved
      e.x += (dx * speed + sx * push) * dt;
      e.y += (dy * speed + sy * push) * dt;
      map.collide(e, e.radius * 0.9);

      if (e.stuck > 0) { /* stuck outside of time: harmless */ }
      else if (isEnemy) {
        // Charmed or taunted: hurts the enemy it is chasing.
        const rr = e.radius + target.radius + 0.1;
        if ((e.x - target.x) ** 2 + (e.y - target.y) ** 2 < rr * rr && g.time - e.lastContact > 0.6) {
          e.lastContact = g.time;
          k.hit(target, this.contactDamage(e), (e.charm > 0 ? e : target).statusSrc);
        }
      } else if (e.charm <= 0 && e.fear <= 0) {
        for (const u of units) {
          const rr = e.radius + u.radius;
          if ((e.x - u.x) ** 2 + (e.y - u.y) ** 2 < rr * rr) u.takeDamage(this.contactDamage(e), { source: e });
        }
      }
      e.flash -= dt;
    }
    this.list = this.list.filter(e => !e.dead);
    this.hash.clear();
    for (const e of this.list) this.hash.insert(e);
  }

  render() {
    const t = this.g.time;
    for (const m of Object.values(this.meshes)) m.n = 0;
    let sh = 0;
    for (const e of this.list) {
      const m = this.meshes[e.def.id];
      const bob = Math.sin(t * 3 + e.phase) * 0.12;
      if (e.model) {
        e.model.group.position.set(e.x, 0.2 + bob, e.y); // models lift themselves clear of the floor
        e.model.update(t + e.phase, e.radius * 2);
        e.model.setFlash(this.flashColor, e.flash > 0 ? 0.8 : 0);
      } else {
      this._e.set(t * 0.9 + e.phase, t * 1.4 + e.phase, 0);
      this._q.setFromEuler(this._e);
      this._p.set(e.x, e.radius + 0.25 + bob, e.y);
      this._s.setScalar(e.radius);
      this._m.compose(this._p, this._q, this._s);
      m.mesh.setMatrixAt(m.n, this._m);
      const c = this._c.copy(m.base);
      if (e.dots.poison) c.lerp(this.poisonColor, 0.5);
      else if (e.dots.burn) c.lerp(this.burnColor, 0.5);
      if (e.holyFire?.length) c.lerp(this.holyFireColor, 0.55);
      if (e.chill) c.lerp(this.chillColor, 0.45 + 0.08 * e.chill.stacks);
      if (e.paralyzed > 0) c.lerp(this.paralyzeColor, 0.6);
      if (e.charm > 0) c.lerp(this.charmColor, 0.6);
      if (e.stuck > 0) c.lerp(this.stuckColor, 0.7);
      if (e.flash > 0) c.lerp(this.flashColor, 0.8);
      m.mesh.setColorAt(m.n, c);
      m.n++;
      }
      this._q.setFromAxisAngle(this._axis ??= new THREE.Vector3(1, 0, 0), -Math.PI / 2);
      this._p.set(e.x, 0.011, e.y);
      this._s.setScalar(e.radius * (0.9 - bob * 0.5));
      this._m.compose(this._p, this._q, this._s);
      this.shadows.setMatrixAt(sh++, this._m);
    }
    this.renderBars();
    this.renderBossUi();
    for (const m of Object.values(this.meshes)) {
      m.mesh.count = m.n;
      m.mesh.instanceMatrix.needsUpdate = true;
      if (m.mesh.instanceColor) m.mesh.instanceColor.needsUpdate = true;
    }
    this.shadows.count = sh;
    this.shadows.instanceMatrix.needsUpdate = true;
  }

  /**
   * Bosses: a big health bar at the top of the screen for each, and a red arrow at the screen
   * edge pointing to any that are off screen.
   */
  renderBossUi() {
    const g = this.g, bosses = this.list.filter(e => e.def.boss && !e.dead);
    const bars = g.hud.bossBars;
    const key = bosses.map(e => `${e.id}:${e.def.name}`).join('|');
    if (bars.dataset.key !== key) {
      bars.dataset.key = key;
      bars.innerHTML = bosses.map(e => `<div class="boss-bar"><div class="boss-name">${esc(e.def.name)}</div><div class="boss-hp"><div class="boss-fill"></div></div></div>`).join('');
    }
    const fills = bars.querySelectorAll('.boss-fill');
    bosses.forEach((e, i) => { fills[i].style.width = `${Math.max(0, e.hp / e.maxHp) * 100}%`; });
    const arrows = this.bossArrows ??= [], v = this._v ??= new THREE.Vector3();
    let n = 0;
    for (const e of bosses) {
      v.set(e.x, e.radius, e.y).project(g.camera);
      if (Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1) continue;
      const k = 0.9 / Math.max(Math.abs(v.x), Math.abs(v.y));
      const sx = (v.x * k * 0.5 + 0.5) * innerWidth, sy = (-v.y * k * 0.5 + 0.5) * innerHeight;
      let el = arrows[n];
      if (!el) { el = arrows[n] = document.createElement('div'); el.className = 'boss-arrow'; g.hud.arrowLayer.appendChild(el); }
      el.style.display = 'block';
      el.style.transform = `translate(${sx}px, ${sy}px) rotate(${Math.atan2(-v.y, v.x)}rad)`;
      n++;
    }
    for (let i = n; i < arrows.length; i++) arrows[i].style.display = 'none';
  }

  /** Removes boss models and the boss HUD (a run ending). */
  dispose() {
    for (const e of this.list) if (e.model) { this.g.scene.remove(e.model.group); e.model.dispose(); }
    for (const a of this.bossArrows ?? []) a.remove();
    this.g.hud.bossBars.innerHTML = ''; delete this.g.hud.bossBars.dataset.key;
  }

  renderBars() {
    const q = this.g.camera.quaternion, rx = Math.cos(this.g.yaw), ry = -Math.sin(this.g.yaw); // face the camera; offsets run along screen-right
    let n = 0;
    for (const e of this.list) {
      if (e.hp >= e.maxHp || e.def.boss) continue; // bosses use the big bar at the top
      const w = Math.max(0.7, e.radius * 1.8), f = Math.max(0, e.hp / e.maxHp);
      const y = e.radius * 2 + 0.55;
      this._p.set(e.x, y, e.y);
      this._s.set(w + 0.08, 0.16, 1);
      this._m.compose(this._p, q, this._s);
      this.barBack.setMatrixAt(n, this._m);
      const off = -w / 2 + w * f / 2;
      this._p.set(e.x + off * rx, y, e.y + off * ry);
      this._s.set(Math.max(0.001, w * f), 0.09, 1);
      this._m.compose(this._p, q, this._s);
      this.barFill.setMatrixAt(n, this._m);
      n++;
    }
    for (const m of [this.barBack, this.barFill]) { m.count = n; m.instanceMatrix.needsUpdate = true; }
  }
}
