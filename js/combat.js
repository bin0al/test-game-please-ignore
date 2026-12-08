// Shared combat toolkit that unit attacks are written against: targeting, the damage pipeline,
// enemy statuses (DoTs, chill, paralysis and the Shaman's oddities), chains, blasts, zones,
// projectiles and healing/buffs on units.
//
// Every hit carries `src` = { unit } (the unit that caused it, or null). Tag synergies are read
// from g.party.mods (see tags.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Demolitionist 4-tag split: each of the 5 blasts has this fraction of the radius. At 0.6 the
// scattered blasts cover about 15% more ground than the original, with some overlap and gaps.
const SPLIT_RADIUS = 0.6;

const TAU = Math.PI * 2;
const DOT_TICK = 0.5;
const MAX_PROJECTILES = 900;

// Projectile shapes; long axis is +x so they can be yawed toward their heading.
const SHAPES = {
  orb:     () => new THREE.IcosahedronGeometry(0.18, 1),
  dart:    () => new THREE.BoxGeometry(0.34, 0.05, 0.05),
  bolt:    () => new THREE.BoxGeometry(0.3, 0.12, 0.12),
  bullet:  () => new THREE.BoxGeometry(0.24, 0.07, 0.07),
  missile: () => new THREE.CylinderGeometry(0.06, 0.08, 0.42, 6).rotateZ(Math.PI / 2),
  flask:   () => new THREE.OctahedronGeometry(0.14),
  ring:    () => new THREE.TorusGeometry(0.34, 0.06, 4, 18).rotateX(Math.PI / 2),
  glyph:   () => new THREE.BoxGeometry(0.26, 0.26, 0.03),
  rock:    () => new THREE.DodecahedronGeometry(0.5),
  shell:   () => new THREE.CapsuleGeometry(0.1, 0.22, 2, 6).rotateZ(Math.PI / 2),
  // Head along z (across the flight path) so it tumbles end over end with spin.
  hammer:  () => mergeGeometries([new THREE.BoxGeometry(0.4, 0.05, 0.05).translate(-0.1, 0, 0), new THREE.BoxGeometry(0.14, 0.14, 0.3).translate(0.12, 0, 0)]),
};

/** Adds to a unit's run stats (damage, enabled, healing). */
const credit = (unit, kind, amount) => { if (unit?.stats && amount > 0) unit.stats[kind] += amount; };

export class Combat {
  constructor(g) {
    this.g = g;
    this.projectiles = [];
    this.zones = [];
    this.timers = [];
    this.meshes = {};
    for (const [shape, make] of Object.entries(SHAPES)) {
      const mesh = new THREE.InstancedMesh(make(), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x333333, flatShading: true }), MAX_PROJECTILES);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color());
      mesh.count = 0;
      mesh.frustumCulled = false;
      g.scene.add(mesh);
      this.meshes[shape] = mesh;
    }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    this._yAxis = new THREE.Vector3(0, 1, 0); this._xAxis = new THREE.Vector3(1, 0, 0); this._zAxis = new THREE.Vector3(0, 0, 1);
    this.colors = {
      burn: g.data.color('fx.fire').three, poison: g.data.color('fx.poison').three, chill: g.data.color('fx.chill').three,
      lightning: g.data.color('fx.lightning').three, heal: g.data.color('fx.heal').three, buff: g.data.color('fx.buff').three,
      holyFire: g.data.color('fx.holyFire').three,
    };
  }

  get mods() { return this.g.party.mods; }

  update(dt) {
    this.updateProjectiles(dt);
    this.updateZones(dt);
    for (const t of this.timers) if ((t.left -= dt) <= 0) t.fn();
    this.timers = this.timers.filter(t => t.left > 0);
  }

  /** Runs fn after `seconds` of game time (for staged effects, like a wave of circles). */
  later(seconds, fn) { this.timers.push({ left: seconds, fn }); }

  // ---------- Targeting ----------

  enemiesNear(x, y, r) {
    if (r === Infinity) return this.g.enemies.list.filter(e => !e.dead);
    return this.g.enemies.hash.within(x, y, r, []).filter(e => !e.dead);
  }

  nearest(x, y, r, filter = null) {
    let best = null, bd = Infinity;
    for (const e of this.enemiesNear(x, y, r)) {
      if (filter && !filter(e)) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /** The n nearest enemies, nearest first. */
  nearestN(x, y, r, n, filter = null) {
    const list = this.enemiesNear(x, y, r).filter(e => !filter || filter(e));
    list.sort((a, b) => ((a.x - x) ** 2 + (a.y - y) ** 2) - ((b.x - x) ** 2 + (b.y - y) ** 2));
    return list.slice(0, n);
  }

  random(x, y, r, filter = null) {
    const list = this.enemiesNear(x, y, r).filter(e => !filter || filter(e));
    return list.length ? list[Math.floor(this.g.rng() * list.length)] : null;
  }

  strongest(x, y, r, score = e => e.hp) {
    let best = null, bs = -Infinity;
    for (const e of this.enemiesNear(x, y, r)) { const s = score(e); if (s > bs) { bs = s; best = e; } }
    return best;
  }

  /** The enemy with the most other enemies within clusterR of it. */
  densest(x, y, r, clusterR = 2.5) {
    let list = this.enemiesNear(x, y, r);
    if (list.length > 40) list = list.filter((_, i) => i % Math.ceil(list.length / 40) === 0);
    let best = null, bc = -1;
    for (const e of list) {
      const c = this.g.enemies.hash.within(e.x, e.y, clusterR, []).length;
      if (c > bc) { bc = c; best = e; }
    }
    return best;
  }

  hasDot(e) { return e.dots.burn || e.dots.poison || e.holyFire?.length; }

  // ---------- Damage ----------

  /**
   * Deals damage to an enemy. opts: { ignoreArmor, isDot, isChain, noEnchants }.
   * Unit attacks pass amounts already scaled by the unit (unit.dmg()).
   */
  /**
   * Damages an enemy. src = { unit } (or { unit, via } for damage an enchantment caused, credited
   * to the enchanter). opts: { ignoreArmor, isDot, isChain, noEnchants, fixed (exact damage: no
   * bonuses, vulnerability or enchantments) }.
   */
  hit(e, amount, src, opts = {}) {
    if (!e || e.dead || amount <= 0) return 0;
    const m = this.mods, u = src?.unit, hpBefore = e.hp;
    if (opts.fixed) {
      e.hp -= amount; e.flash = 0.1;
      credit(u, 'damage', Math.min(amount, hpBefore));
      if (e.hp <= 0 && !e.dead) this.g.enemies.kill(e, src);
      return amount;
    }
    let dmg = amount, kabExtra = 0, kab = null;
    if (u && !opts.isDot) {
      kab = u.enchant('kabbalist');
      if (kab) { kabExtra = (kab.value.min + this.g.rng() * (kab.value.max - kab.value.min)) * u.damageMult(); dmg += kabExtra; }
    }
    const chillMult = e.chill ? e.chill.stacks * m.chillVulnerability : 0;
    let mult = 1 + e.powerTaken + chillMult;
    if (!opts.isDot && this.hasDot(e)) mult += m.dotVulnerability;
    dmg *= mult;
    if (!opts.ignoreArmor && !opts.isDot && dmg > 1) dmg = Math.max(1, dmg - Math.max(0, e.armor));
    e.hp -= dmg;
    e.flash = 0.1;
    // Stats: split the damage dealt (not overkill) between the attacker and any enabling enchanters.
    let own = Math.min(dmg, hpBefore);
    if (kabExtra) { const part = own * kabExtra / (amount + kabExtra); credit(kab.source, 'enabled', part); own -= part; }
    if (chillMult > 0 && e.chill.via && e.chill.via !== u) { const part = own * chillMult / mult; credit(e.chill.via, 'enabled', part); own -= part; }
    if (src?.via) credit(src.via, 'enabled', own); else credit(u, 'damage', own);
    if (u && !opts.isDot && !opts.noEnchants) this.applyEnchants(e, dmg, src, opts);
    if (e.hp <= 0 && !e.dead) this.g.enemies.kill(e, src);
    return dmg;
  }

  applyEnchants(e, dmg, src, opts) {
    for (const b of src.unit.buffs) {
      if (b.stat !== 'enchant' || e.dead) continue;
      // Damage the enchantment causes is credited to the enchanter.
      const via = b.viaSrc ??= { unit: src.unit, via: b.source };
      switch (b.enchant) {
        case 'fire': this.applyDot(e, 'burn', b.value, 2.5, via); break;
        case 'frost': this.chill(e, 2.5, b.source); break;
        case 'poison': this.applyDot(e, 'poison', b.value, 4, via); break;
        case 'bolt': if (!opts.isChain) this.chain(e, Math.max(0.5, dmg * b.value), 2, 3, via); break;
      }
    }
  }

  /** kind: 'burn' or 'poison'. dps should already include the unit's damage multiplier. */
  applyDot(e, kind, dps, duration, src) {
    if (e.dead) return;
    const m = this.mods;
    const d = duration * (1 + m.dotDuration);
    const power = dps * (1 + m.dotDamage);
    const cur = e.dots[kind];
    if (!cur) { e.dots[kind] = { dps: power, remaining: d, tick: DOT_TICK, src }; return; }
    cur.remaining = m.dotExtends ? Math.min(cur.remaining + d, d * 2) : Math.max(cur.remaining, d);
    cur.dps = Math.max(cur.dps, power);
    cur.src = src;
  }

  /**
   * Holy fire: a burn that stacks instead of refreshing (each application is its own stack with its
   * own timer). It counts as a DoT for every DoT synergy, separate from (and stacking with) normal
   * burns. Shown on enemies in white-yellow.
   */
  applyHolyFire(e, dps, duration, src) {
    if (e.dead) return;
    const m = this.mods;
    (e.holyFire ??= []).push({ dps: dps * (1 + m.dotDamage), remaining: duration * (1 + m.dotDuration), tick: DOT_TICK, src });
  }

  /**
   * Stuck outside of time (War Mage's Temporal): can't move, deals no contact damage, and its DoTs
   * neither tick nor run down (new ones still land). Bosses are held for at most `bossSeconds`.
   */
  stick(e, seconds, bossSeconds = 1) {
    if (e.dead) return;
    e.stuck = Math.max(e.stuck ?? 0, e.def.boss ? Math.min(bossSeconds, seconds) : seconds);
  }

  /** Shoves an enemy `distance` tiles along `angle` over about 0.2s (heavy enemies and bosses a third as far). */
  knockback(e, angle, distance) {
    if (e.dead) return;
    const d = (e.def.heavy || e.def.boss) ? distance / 3 : distance, v = d / 0.2 * 2; // speed decays linearly to 0 over 0.2s
    e.knock = { vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, left: 0.2 };
  }

  /** via: an enchanter whose frost caused this, credited with the extra damage chill adds. */
  chill(e, duration = 2.5, via = null) {
    if (e.dead) return;
    const max = this.mods.chillMaxStacks;
    if (!e.chill) e.chill = { stacks: 1, remaining: duration, via };
    else { e.chill.stacks = Math.min(max, e.chill.stacks + 1); e.chill.remaining = Math.max(e.chill.remaining, duration); e.chill.via = via; }
  }

  paralyze(e, seconds) { e.paralyzed = Math.max(e.paralyzed, (e.def.heavy || e.def.boss) ? Math.min(0.5, seconds) : seconds); }

  /** Called by the enemy system each frame before movement. */
  tickEnemy(e, dt) {
    const m = this.mods;
    const interval = DOT_TICK / (1 + m.dotTickRate);
    if (e.stuck > 0) {
      // Frozen in time: only the stuck timer itself runs.
      e.stuck -= dt;
      e.speedMultiplier = 0;
      return;
    }
    for (const kind of ['burn', 'poison']) {
      const d = e.dots[kind];
      if (!d) continue;
      d.remaining -= dt; d.tick -= dt;
      while (d.tick <= 0 && !e.dead) { d.tick += interval; this.hit(e, d.dps * DOT_TICK, d.src, { isDot: true }); }
      if (d.remaining <= 0) e.dots[kind] = null;
    }
    if (e.holyFire?.length) {
      for (const d of e.holyFire) {
        d.remaining -= dt; d.tick -= dt;
        while (d.tick <= 0 && !e.dead) { d.tick += interval; this.hit(e, d.dps * DOT_TICK, d.src, { isDot: true }); }
      }
      e.holyFire = e.holyFire.filter(d => d.remaining > 0);
    }
    if (e.dead) return;
    if (e.knock) {
      const k = e.knock, f = Math.max(0, k.left / 0.2);
      e.x += k.vx * f * dt; e.y += k.vy * f * dt;
      if ((k.left -= dt) <= 0) e.knock = null;
    }
    if (e.chill && (e.chill.remaining -= dt) <= 0) e.chill = null;
    for (const k of ['paralyzed', 'haste', 'empower', 'taunt', 'charm', 'fear']) if (e[k] > 0) e[k] -= dt;
    const slow = e.chill ? Math.min(0.8, e.chill.stacks * (0.25 + m.chillSlow)) : 0;
    e.speedMultiplier = e.speedPerm * (1 - slow) * (e.haste > 0 ? 1.6 : 1) * (e.paralyzed > 0 ? 0 : 1);
  }

  // ---------- Chains, blasts, zones ----------

  /**
   * Lightning hops from `from` to the nearest unhit enemy, `hops` times (plus Discharging bonuses).
   * opts: hit() options plus { color, alreadyHit, onHit(e) (each enemy the chain reaches), noFx }.
   */
  chain(from, damage, hops, range, src, opts = {}) {
    const m = this.mods;
    const total = hops + m.chainExtra, reach = range * (1 + m.chainRange);
    const hit = opts.alreadyHit ?? new Set();
    hit.add(from);
    let cur = from, cx = from.x, cy = from.y;
    for (let i = 0; i < total; i++) {
      const next = this.nearest(cx, cy, reach, e => !hit.has(e));
      if (!next) break;
      hit.add(next);
      if (!opts.noFx) this.g.fx.lightning(cx, cy, next.x, next.y, opts.color ?? this.colors.lightning);
      cx = next.x; cy = next.y;
      this.hit(next, damage, src, { ...opts, isChain: true });
      if (!next.dead) opts.onHit?.(next);
      cur = next;
    }
    return cur;
  }

  /**
   * Area damage. radius gets the party's area bonus. A Demolitionist source with the 4-tag
   * synergy splits into 5 smaller blasts scattered over the area.
   * opts: { color, onEnemy(e), ignoreArmor, noSplit, onBlast(x, y, scale) }. onBlast runs once per
   * blast (5 times when split, with scale = SPLIT_RADIUS), so lingering effects a blast leaves
   * behind (gas clouds, burning ground) split along with it.
   */
  explode(x, y, radius, damage, src, opts = {}) {
    const m = this.mods, g = this.g;
    const r = radius * (1 + m.area);
    if (!opts.noSplit && m.demolitionistSplit && src?.unit?.hasTag('demolitionist')) {
      for (let i = 0; i < 5; i++) {
        const a = g.rng() * TAU, d = Math.sqrt(g.rng()) * r;
        const bx = x + Math.cos(a) * d, by = y + Math.sin(a) * d;
        this.blast(bx, by, r * SPLIT_RADIUS, damage, src, opts);
        opts.onBlast?.(bx, by, SPLIT_RADIUS);
      }
    } else { this.blast(x, y, r, damage, src, opts); opts.onBlast?.(x, y, 1); }
  }

  blast(x, y, r, damage, src, opts) {
    this.g.fx.ring(x, y, r, opts.color ?? this.colors.burn, 0.3, 0.3);
    this.g.fx.flashDisc(x, y, r, opts.color ?? this.colors.burn);
    for (const e of this.enemiesNear(x, y, r)) {
      this.hit(e, damage, src, { ignoreArmor: opts.ignoreArmor });
      if (!e.dead) opts.onEnemy?.(e);
    }
  }

  /**
   * Lingering area. spec: { x, y, radius, duration, interval, color, onTick(zone, enemies), onEnd,
   *   follow (object with x,y), noArea (skip the area bonus), visual: false }.
   */
  zone(spec) {
    const z = { tick: 0, life: spec.duration, ...spec };
    z.radius = spec.noArea ? spec.radius : spec.radius * (1 + this.mods.area);
    if (spec.visual !== false) z.fx = this.g.fx.disc(z.x, z.y, z.radius, spec.color ?? this.colors.burn, spec.duration);
    this.zones.push(z);
    return z;
  }

  updateZones(dt) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.life -= dt; z.tick -= dt;
      if (z.follow) { z.x = z.follow.x; z.y = z.follow.y; if (z.fx) z.fx.mesh.position.set(z.x, 0.02, z.y); }
      z.onFrame?.(z, dt);
      if (z.tick <= 0) {
        z.tick += z.interval ?? 0.5;
        z.onTick?.(z, this.enemiesNear(z.x, z.y, z.radius));
      }
      if (z.life <= 0) { z.onEnd?.(z); this.zones.splice(i, 1); }
    }
  }

  // ---------- Projectiles ----------

  /**
   * spec: { x, y, angle, speed, life, hitRadius, shape, color, scale, pierce (Infinity ok),
   *   ignoreWalls, rehitSeconds, height, spin, tumble (spin end over end), steer(p, dt), onHit(p, e), onEnd(p, reason),
   *   lob: { x, y, seconds, peak } (arcs to a point; no collisions; onEnd(p, 'land')) }
   */
  projectile(spec) {
    if (this.projectiles.length >= MAX_PROJECTILES) return null;
    const p = {
      speed: 10, life: 2, hitRadius: 0.2, shape: 'orb', scale: 1, pierce: 0, height: 0.6, spin: 0, t: 0,
      angle: 0, hits: new Map(), dead: false, ...spec,
    };
    if (p.lob) { p.x0 = p.x; p.y0 = p.y; p.angle = Math.atan2(p.lob.y - p.y, p.lob.x - p.x); }
    this.projectiles.push(p);
    return p;
  }

  updateProjectiles(dt) {
    const g = this.g;
    for (const p of this.projectiles) {
      if (p.dead) continue;
      p.t += dt;
      if (p.lob) {
        const k = Math.min(1, p.t / p.lob.seconds);
        p.x = p.x0 + (p.lob.x - p.x0) * k; p.y = p.y0 + (p.lob.y - p.y0) * k;
        p.height = (p.lob.startHeight ?? 0.6) * (1 - k) + (p.lob.peak ?? 3) * 4 * k * (1 - k);
        if (k >= 1) { p.dead = true; p.onEnd?.(p, 'land'); }
        continue;
      }
      p.steer?.(p, dt);
      if (p.dead) continue;
      p.life -= dt;
      const vx = Math.cos(p.angle) * p.speed, vy = Math.sin(p.angle) * p.speed;
      const steps = Math.max(1, Math.ceil(Math.hypot(vx, vy) * dt / 0.3));
      for (let s = 0; s < steps && !p.dead; s++) {
        p.x += vx * dt / steps; p.y += vy * dt / steps;
        if (!p.ignoreWalls && g.map.blocksShotAt(p.x, p.y)) { p.dead = true; p.onEnd?.(p, 'wall'); break; }
        let struck = null;
        g.enemies.hash.query(p.x, p.y, 1.4, e => {
          if (struck || e.dead) return;
          const last = p.hits.get(e);
          if (last !== undefined && (!p.rehitSeconds || g.time - last < p.rehitSeconds)) return;
          const r = e.radius + p.hitRadius;
          if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 <= r * r) struck = e;
        });
        if (struck) {
          p.hits.set(struck, g.time);
          p.onHit?.(p, struck);
          if (p.dead) break;
          if (--p.pierce < 0) { p.dead = true; p.onEnd?.(p, 'hit'); }
        }
      }
      if (!p.dead && p.life <= 0) { p.dead = true; p.onEnd?.(p, 'expire'); }
    }
    this.projectiles = this.projectiles.filter(p => !p.dead);
  }

  render() {
    for (const mesh of Object.values(this.meshes)) mesh.count = 0;
    const t = this.g.time;
    for (const p of this.projectiles) {
      const mesh = this.meshes[p.shape] ?? this.meshes.orb;
      if (mesh.count >= MAX_PROJECTILES) continue;
      this._q.setFromAxisAngle(this._yAxis, -p.angle);
      if (p.spin) this._q.multiply(this._q2.setFromAxisAngle(p.shape === 'ring' ? this._yAxis : p.tumble ? this._zAxis : this._xAxis, t * p.spin));
      this._p.set(p.x, p.height, p.y);
      this._s.setScalar(p.scale);
      this._m.compose(this._p, this._q, this._s);
      mesh.setMatrixAt(mesh.count, this._m);
      mesh.setColorAt(mesh.count, p.color);
      mesh.count++;
    }
    for (const mesh of Object.values(this.meshes)) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Steering helper: turn p.angle toward (x, y) by at most turnRate radians per second. */
  turnToward(p, x, y, turnRate, dt) {
    const want = Math.atan2(y - p.y, x - p.x);
    let d = (want - p.angle) % TAU;
    if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU;
    p.angle += Math.max(-turnRate * dt, Math.min(turnRate * dt, d));
  }

  /** Enemies along a line from (x,y) at `angle`, sorted by distance. */
  lineHits(x, y, angle, length, width) {
    const cx = Math.cos(angle), cy = Math.sin(angle), out = [];
    for (const e of this.enemiesNear(x + cx * length / 2, y + cy * length / 2, length / 2 + 0.6)) {
      const dx = e.x - x, dy = e.y - y, t = dx * cx + dy * cy, perp = Math.abs(-dx * cy + dy * cx);
      if (t > -e.radius && t <= length + e.radius && perp <= width / 2 + e.radius) out.push({ e, t });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  // ---------- Units: healing and buffs ----------

  /** Heals a unit, applying Healing synergies (bonus and overheal cap). */
  /** source: the healing unit, credited with the HP actually restored. */
  heal(target, amount, { silent = false, source = null } = {}) {
    if (!target?.alive || amount <= 0) return 0;
    const m = this.mods;
    const cap = target.maxHp * m.overhealCap;
    if (target.hp >= cap) return 0;
    const before = target.hp;
    target.hp = Math.min(cap, target.hp + amount * (1 + m.healing));
    if (!silent) this.g.fx.ring(target.x, target.y, 0.9, this.colors.heal, 0.4);
    credit(source, 'healing', target.hp - before);
    return target.hp - before;
  }

  /**
   * Heal over time on a unit, cast by a unit. Like buffs, Enchanting synergies make it stronger and
   * longer, and can make it last until its caster dies or leaves. Ticks go through heal().
   */
  healOverTime(target, { total, duration, source }) {
    if (!target?.alive) return;
    const m = this.mods, d = duration * (1 + m.buffDuration);
    target.hots.push({ perSecond: total / duration * (1 + m.buffStrength), duration: d, remaining: m.permanentBuffs ? Infinity : d, source });
  }

  /**
   * Buff (or debuff) on a unit. Enchanting synergies scale strength and duration of buffs cast by
   * units, and can make them last until their caster dies or leaves.
   * spec: { key, stat, value, duration, source (unit), debuff, enchant }
   */
  buff(target, spec) {
    if (!target?.alive) return;
    const m = this.mods;
    const fromUnit = !!spec.source && !spec.debuff;
    const scale = v => (typeof v === 'number' ? v * (1 + m.buffStrength) : { min: v.min * (1 + m.buffStrength), max: v.max * (1 + m.buffStrength) });
    const value = fromUnit ? scale(spec.value) : spec.value;
    const duration = fromUnit ? spec.duration * (1 + m.buffDuration) : spec.duration;
    const remaining = fromUnit && m.permanentBuffs ? Infinity : duration;
    const cur = target.buffs.find(b => b.key === spec.key);
    if (cur) Object.assign(cur, { value, duration, remaining: Math.max(cur.remaining, remaining), source: spec.source });
    else target.buffs.push({ ...spec, value, duration, remaining });
    target.statsChanged();
    if (!spec.silent) this.g.fx.ring(target.x, target.y, 0.8, spec.debuff ? this.colors.poison : this.colors.buff, 0.35);
  }
}
