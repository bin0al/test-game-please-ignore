// Attacks, projectiles, zones, damage, statuses, and the trigger/effect engine.
//
// Every damage source carries `src` = { inst, attackId, depth, runner, owner }: the item that
// ultimately spawned it, which attack, and how deep in a trigger chain it is. Triggers stop
// firing once depth reaches game.maxTriggerDepth.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const angleDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

const SHAPES = {
  arrow:   () => new THREE.BoxGeometry(0.62, 0.07, 0.07),
  javelin: () => new THREE.BoxGeometry(1.0, 0.09, 0.09),
  knife:   () => new THREE.BoxGeometry(0.36, 0.04, 0.14),
  dart:    () => new THREE.BoxGeometry(0.3, 0.05, 0.05),
  orb:     () => new THREE.IcosahedronGeometry(0.2, 1),
};
const MAX_PROJECTILES = 600;

class Runner {
  constructor(inst, attackId, owner) {
    this.inst = inst; this.attackId = attackId; this.owner = owner;
    this.cooldownLeft = 0.3;
    this.idleTime = 0; this.charged = false; this.windupLeft = -1; this.chargeFx = null;
    this.lastTargetId = -1; this.consecutive = 0;
  }
}

export class Combat {
  constructor(g) {
    this.g = g;
    this.runners = [];
    this.projectiles = [];
    this.zones = [];
    this.sweeps = [];
    this.meshes = {};
    const m = new THREE.Matrix4();
    for (const [shape, make] of Object.entries(SHAPES)) {
      const mesh = new THREE.InstancedMesh(make(), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x222222 }), MAX_PROJECTILES);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color());
      mesh.count = 0;
      mesh.frustumCulled = false;
      g.scene.add(mesh);
      this.meshes[shape] = mesh;
    }
    this._m = m; this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(1, 1, 1); this._p = new THREE.Vector3(); this._axis = new THREE.Vector3(0, 1, 0);
    this._flow = { x: 0, y: 0 };
  }

  reset() {
    for (const r of this.runners) if (r.chargeFx) this.g.fx.release(r.chargeFx);
    this.runners = []; this.projectiles = []; this.zones = []; this.sweeps = [];
  }

  /** Keeps one runner per auto-firing attack; called whenever items or forms change. */
  syncRunners() {
    const g = this.g;
    const keep = [];
    const find = (inst, id, owner) => this.runners.find(r => r.inst === inst && r.attackId === id && r.owner === owner);
    for (const inst of g.inventory.items) {
      for (const [id, p] of Object.entries(inst.attacks)) {
        let owner = null;
        if (p.activation === 'cooldown') owner = g.player;
        else if (p.activation === 'summonAttack' && inst.summon) {
          const summonAttack = Object.values(inst.attacks).find(a => a.pattern === 'summon');
          if (summonAttack?.summon?.attacks?.includes(id)) owner = inst.summon;
        }
        if (!owner) continue;
        keep.push(find(inst, id, owner) ?? new Runner(inst, id, owner));
      }
    }
    for (const r of this.runners) if (!keep.includes(r) && r.chargeFx) g.fx.release(r.chargeFx);
    this.runners = keep;
  }

  update(dt) {
    const g = this.g;
    for (const r of this.runners) this.updateRunner(r, dt);
    for (const inst of g.inventory.items) this.updateTimers(inst, dt);
    this.updateProjectiles(dt);
    this.updateZones(dt);
    this.updateSweeps(dt);
  }

  // ---------- Targeting ----------

  enemiesNear(x, y, r) { return this.g.enemies.hash.within(x, y, r, []); }

  selectTargets(x, y, p, count) {
    let list = this.enemiesNear(x, y, p.targetRange ?? p.range ?? 8).filter(e => !e.dead);
    if (!list.length) return list;
    const tg = p.targeting ?? { priority: 'nearest' };
    if (tg.skipIfStatus) {
      const fresh = list.filter(e => !e.statuses.has(tg.skipIfStatus));
      if (fresh.length) list = fresh;
    }
    const d2 = e => (e.x - x) ** 2 + (e.y - y) ** 2;
    if (tg.priority === 'highestHp') list.sort((a, b) => b.hp - a.hp || d2(a) - d2(b));
    else if (tg.priority === 'random') {
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(this.g.rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    } else list.sort((a, b) => d2(a) - d2(b));
    return list.slice(0, count);
  }

  // ---------- Runners ----------

  updateRunner(r, dt) {
    const p = r.inst.attacks[r.attackId];
    const o = r.owner;
    if (!p || o.alive === false) return;
    const range = p.targetRange ?? p.range ?? 8;

    if (p.charge) {
      const anyNear = this.enemiesNear(o.x, o.y, range).some(e => !e.dead);
      if (!anyNear && r.windupLeft < 0) {
        r.idleTime += dt;
        if (!r.charged && r.idleTime >= p.charge.idleSeconds) {
          r.charged = true;
          r.chargeFx = this.chargeIndicator(o);
        }
      }
      if (r.windupLeft >= 0) {
        r.windupLeft -= dt;
        if (r.windupLeft < 0) {
          this.fireAttack(r.inst, r.attackId, o, { runner: r, damageMultiplier: p.charge.damageMultiplier });
          r.charged = false; r.idleTime = 0; r.cooldownLeft = p.cooldown;
          if (r.chargeFx) { this.g.fx.release(r.chargeFx); r.chargeFx = null; }
        }
        return;
      }
      if (r.charged && anyNear) { r.windupLeft = p.charge.windupSeconds; return; }
      if (anyNear) r.idleTime = 0;
    }

    r.cooldownLeft -= dt;
    if (r.cooldownLeft > 0) return;
    const fired = this.fireAttack(r.inst, r.attackId, o, { runner: r });
    r.cooldownLeft = fired ? p.cooldown : 0;
  }

  chargeIndicator(owner) {
    const fx = this.g.fx;
    const mesh = new THREE.Mesh(fx.ringGeo, fx.mat(this.g.data.color('fx.charge').three, 0.8));
    mesh.rotation.x = -Math.PI / 2;
    const f = fx.add(mesh, 1, () => {
      mesh.position.set(owner.x, 0.04, owner.y);
      mesh.scale.setScalar(0.7 + 0.08 * Math.sin(this.g.time * 10));
    });
    f.persistent = true;
    return f;
  }

  // ---------- Firing ----------

  /** Fires one attack of an item from `owner`. Returns true if it went off. */
  fireAttack(inst, attackId, owner, ctx = {}) {
    const g = this.g;
    const p = inst.attacks[attackId];
    if (!p) return false;
    const src = { inst, attackId, depth: ctx.depth ?? 0, runner: ctx.runner ?? null, owner };
    const color = g.data.color(p.visual?.color ?? 'fx.physical').three;
    const mult = ctx.damageMultiplier ?? 1;
    const ox = owner.x, oy = owner.y;
    let angle = owner.facing ?? 0, target = null;

    switch (p.pattern) {
      case 'swing':
      case 'thrust': {
        [target] = this.selectTargets(ox, oy, p, 1);
        if (!target && p.requiresTarget) return false;
        if (target) angle = Math.atan2(target.y - oy, target.x - ox);
        if (p.pattern === 'swing') {
          const arc = (p.arcDegrees ?? 120) * DEG;
          for (const e of this.enemiesNear(ox, oy, p.range)) {
            const d = Math.hypot(e.x - ox, e.y - oy);
            const allowance = d > 0 ? Math.asin(Math.min(1, e.radius / d)) : Math.PI;
            if (d <= e.radius || Math.abs(angleDiff(Math.atan2(e.y - oy, e.x - ox), angle)) <= arc / 2 + allowance)
              this.damageEnemy(e, p.damage * mult, p, src);
          }
          g.fx.swing(ox, oy, angle, arc, p.range, color);
        } else {
          const cx = Math.cos(angle), cy = Math.sin(angle);
          for (const e of this.enemiesNear(ox + cx * p.range / 2, oy + cy * p.range / 2, p.range / 2 + 0.5)) {
            const dx = e.x - ox, dy = e.y - oy, t = dx * cx + dy * cy, perp = Math.abs(-dx * cy + dy * cx);
            if (t >= -e.radius && t <= p.range + e.radius && perp <= p.width / 2 + e.radius) this.damageEnemy(e, p.damage * mult, p, src);
          }
          g.fx.thrust(ox, oy, angle, p.range, p.width, color);
        }
        owner.facing = angle;
        break;
      }
      case 'projectile': {
        const count = p.count ?? 1;
        const targets = this.selectTargets(ox, oy, p, count);
        if (!targets.length && p.requiresTarget) return false;
        const base = targets[0] ? Math.atan2(targets[0].y - oy, targets[0].x - ox) : angle;
        let extra = 0;
        for (let i = 0; i < count; i++) {
          let a;
          if (targets[i]) a = Math.atan2(targets[i].y - oy, targets[i].x - ox);
          else { extra++; a = base + (extra % 2 ? 1 : -1) * Math.ceil(extra / 2) * (p.spreadDegrees ?? 10) * DEG; }
          this.spawnProjectile(p, src, ox, oy, a, color);
        }
        target = targets[0]; angle = base;
        break;
      }
      case 'strike': {
        const targets = this.selectTargets(ox, oy, p, p.count ?? 1);
        if (!targets.length) return false;
        for (const e of targets) {
          g.fx.bolt(e.x, e.y, color);
          this.damageEnemy(e, p.damage * mult, p, src);
        }
        target = targets[0];
        break;
      }
      case 'beam': {
        [target] = this.selectTargets(ox, oy, p, 1);
        if (!target) return false;
        angle = Math.atan2(target.y - oy, target.x - ox);
        let endT = p.range;
        if (p.hitsOnlyTarget) {
          endT = Math.hypot(target.x - ox, target.y - oy);
          this.damageEnemy(target, p.damage * mult, p, src);
        } else {
          const hits = this.beamHits(ox, oy, angle, p.range, p.width);
          const n = Math.min(hits.length, (p.pierce ?? 0) + 1);
          for (let i = 0; i < n; i++) this.damageEnemy(hits[i].e, p.damage * mult, p, src);
          if (n === (p.pierce ?? 0) + 1 && n > 0) endT = hits[n - 1].t;
        }
        g.fx.beam(ox, oy, ox + Math.cos(angle) * endT, oy + Math.sin(angle) * endT, p.width, color, 0.22);
        break;
      }
      case 'sweepBeam': {
        [target] = this.selectTargets(ox, oy, p, 1);
        if (!target) return false;
        angle = Math.atan2(target.y - oy, target.x - ox);
        const fxh = g.fx.beam(ox, oy, ox, oy, p.width, color, p.durationSeconds + 0.15);
        fxh.sustain = true;
        this.sweeps.push({ p, src, owner, start: angle - (p.sweepDegrees * DEG) / 2, sweep: p.sweepDegrees * DEG, t: 0, hitAt: new Map(), fx: fxh, mult });
        break;
      }
      case 'zone': {
        let zx = ox, zy = oy;
        const pl = p.placement ?? { anchor: 'owner' };
        if (pl.anchor === 'target' && ctx.enemy) { zx = ctx.enemy.x; zy = ctx.enemy.y; }
        else if (pl.anchor === 'parentReach') {
          const a = ctx.direction ?? angle, reach = (ctx.range ?? 0) + (pl.extraDistance ?? 0);
          zx = (ctx.position?.x ?? ox) + Math.cos(a) * reach;
          zy = (ctx.position?.y ?? oy) + Math.sin(a) * reach;
          angle = a;
        }
        const fxh = g.fx.disc(zx, zy, p.radius, color, p.durationSeconds);
        this.zones.push({ p, src, x: zx, y: zy, life: p.durationSeconds, tick: 0, fx: fxh, mult });
        break;
      }
      case 'summon':
        return false; // handled by the summon system
    }

    this.emit(inst, 'attack', { depth: src.depth, attackId, owner, position: { x: ox, y: oy }, direction: angle, range: p.range, enemy: target });
    return true;
  }

  beamHits(ox, oy, angle, range, width) {
    const cx = Math.cos(angle), cy = Math.sin(angle);
    const hits = [];
    for (const e of this.enemiesNear(ox + cx * range / 2, oy + cy * range / 2, range / 2 + 0.5)) {
      if (e.dead) continue;
      const dx = e.x - ox, dy = e.y - oy, t = dx * cx + dy * cy, perp = Math.abs(-dx * cy + dy * cx);
      if (t > 0 && t <= range + e.radius && perp <= width / 2 + e.radius) hits.push({ e, t });
    }
    return hits.sort((a, b) => a.t - b.t);
  }

  // ---------- Projectiles ----------

  spawnProjectile(p, src, x, y, angle, color) {
    if (this.projectiles.length >= MAX_PROJECTILES) return;
    this.projectiles.push({
      x, y, angle, vx: Math.cos(angle) * p.speed, vy: Math.sin(angle) * p.speed,
      life: p.lifetimeSeconds ?? 1.5, pierceLeft: p.pierce ?? 0, hit: new Set(),
      p, src, shape: SHAPES[p.visual?.shape] ? p.visual.shape : 'orb', color,
    });
  }

  updateProjectiles(dt) {
    const g = this.g;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      let dead = pr.life <= 0;
      const dist = Math.hypot(pr.vx, pr.vy) * dt;
      const steps = Math.max(1, Math.ceil(dist / 0.3));
      for (let s = 0; s < steps && !dead; s++) {
        pr.x += pr.vx * dt / steps; pr.y += pr.vy * dt / steps;
        if (g.map.isSolidAt(pr.x, pr.y)) {
          if (pr.p.explode) this.explode(pr);
          dead = true; break;
        }
        let struck = null;
        g.enemies.hash.query(pr.x, pr.y, 1.2, e => {
          if (struck || e.dead || pr.hit.has(e.id)) return;
          const r = e.radius + 0.15;
          if ((e.x - pr.x) ** 2 + (e.y - pr.y) ** 2 <= r * r) struck = e;
        });
        if (struck) {
          pr.hit.add(struck.id);
          if (pr.p.explode) this.explode(pr);
          else this.damageEnemy(struck, pr.p.damage, pr.p, pr.src);
          pr.pierceLeft--;
          if (pr.pierceLeft < 0) dead = true;
        }
      }
      if (dead) this.projectiles.splice(i, 1);
    }
    // Render
    for (const mesh of Object.values(this.meshes)) mesh.count = 0;
    for (const pr of this.projectiles) {
      const mesh = this.meshes[pr.shape];
      this._q.setFromAxisAngle(this._axis, -pr.angle);
      this._p.set(pr.x, 0.6, pr.y);
      this._m.compose(this._p, this._q, this._s);
      mesh.setMatrixAt(mesh.count, this._m);
      mesh.setColorAt(mesh.count, pr.color);
      mesh.count++;
    }
    for (const mesh of Object.values(this.meshes)) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  explode(pr) {
    const ex = pr.p.explode;
    const color = this.g.data.color(pr.p.visual?.color ?? 'fx.magic').three;
    this.g.fx.ring(pr.x, pr.y, ex.radius, color, 0.3, 0.3);
    for (const e of this.enemiesNear(pr.x, pr.y, ex.radius))
      this.damageEnemy(e, pr.p.damage * (ex.damageMultiplier ?? 1), pr.p, pr.src, { status: ex.applyStatus });
  }

  // ---------- Zones and sweeping beams ----------

  updateZones(dt) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.life -= dt; z.tick -= dt;
      if (z.tick <= 0) {
        z.tick += z.p.tickIntervalSeconds ?? 0.5;
        for (const e of this.enemiesNear(z.x, z.y, z.p.radius)) this.damageEnemy(e, z.p.damage * z.mult, z.p, z.src);
      }
      if (z.life <= 0) this.zones.splice(i, 1);
    }
  }

  updateSweeps(dt) {
    const g = this.g;
    for (let i = this.sweeps.length - 1; i >= 0; i--) {
      const s = this.sweeps[i];
      s.t += dt;
      const k = Math.min(1, s.t / s.p.durationSeconds);
      const a = s.start + s.sweep * k;
      const o = s.owner;
      const hits = this.beamHits(o.x, o.y, a, s.p.range, s.p.width);
      const n = Math.min(hits.length, (s.p.pierce ?? 0) + 1);
      for (let h = 0; h < n; h++) {
        const e = hits[h].e;
        const last = s.hitAt.get(e.id);
        if (last !== undefined && g.time - last < (s.p.hitIntervalSeconds ?? 0.5)) continue;
        s.hitAt.set(e.id, g.time);
        this.damageEnemy(e, s.p.damage * s.mult, s.p, s.src);
      }
      const endT = n === (s.p.pierce ?? 0) + 1 && n > 0 ? hits[n - 1].t : s.p.range;
      g.fx.setBeam(s.fx, o.x, o.y, o.x + Math.cos(a) * endT, o.y + Math.sin(a) * endT, s.p.width);
      if (k >= 1) { s.fx.sustain = false; this.sweeps.splice(i, 1); }
    }
  }

  // ---------- Damage and statuses ----------

  damageEnemy(e, amount, p, src, opts = {}) {
    if (e.dead || amount <= 0) return 0;
    let dmg = amount;
    const bonus = p?.sameTargetDamageBonus;
    if (bonus && src.runner) {
      const r = src.runner;
      if (r.lastTargetId === e.id) r.consecutive++; else { r.lastTargetId = e.id; r.consecutive = 0; }
      dmg *= 1 + Math.min(bonus.max, bonus.perHit * r.consecutive);
    }
    if (!(p?.ignoreArmor || opts.ignoreArmor) && dmg > 1) {
      const armor = Math.max(0, e.armor - e.armorReduction);
      dmg = Math.max(1, dmg - armor);
    }
    e.hp -= dmg;
    e.flash = 0.1;
    const status = opts.status ?? p?.applyStatus;
    if (status) this.applyStatus(e, status, src);
    if (!opts.isStatusTick) this.emit(src.inst, 'hit', { depth: src.depth, attackId: src.attackId, owner: src.owner, enemy: e, position: { x: e.x, y: e.y } });
    if (e.hp <= 0 && !e.dead) {
      this.g.enemies.kill(e);
      this.emit(src.inst, 'kill', { depth: src.depth, attackId: src.attackId, owner: src.owner, enemy: e, position: { x: e.x, y: e.y } });
    }
    return dmg;
  }

  applyStatus(e, spec, src) {
    const def = this.g.data.statusById[spec.status];
    if (!def) return;
    const s = {
      id: def.id,
      remaining: spec.durationSeconds ?? def.durationSeconds,
      damagePerSecond: spec.damagePerSecond ?? def.damagePerSecond,
      tickInterval: def.tickIntervalSeconds ?? 0.5,
      moveSpeedMultiplier: spec.moveSpeedMultiplier ?? def.moveSpeedMultiplier ?? 1,
      armorReduction: spec.armorReduction ?? def.armorReduction ?? 0,
      ignoresArmor: def.ignoresArmor,
      tick: def.tickIntervalSeconds ?? 0.5,
      src,
    };
    const cur = e.statuses.get(def.id);
    const mode = def.onReapply ?? 'refresh';
    if (cur && mode === 'refresh') { cur.remaining = Math.max(cur.remaining, s.remaining); cur.damagePerSecond = Math.max(cur.damagePerSecond, s.damagePerSecond); cur.src = src; }
    else if (cur && mode === 'extend') cur.remaining += s.remaining;
    else if (cur && mode === 'stack') { cur.damagePerSecond += s.damagePerSecond; cur.remaining = Math.max(cur.remaining, s.remaining); }
    else e.statuses.set(def.id, s);
  }

  /** Called by the enemy system each frame. */
  tickStatuses(e, dt) {
    e.speedMultiplier = 1; e.armorReduction = 0;
    for (const [id, s] of e.statuses) {
      s.remaining -= dt; s.tick -= dt;
      e.speedMultiplier = Math.min(e.speedMultiplier, s.moveSpeedMultiplier);
      e.armorReduction = Math.max(e.armorReduction, s.armorReduction);
      if (s.tick <= 0) {
        s.tick += s.tickInterval;
        this.damageEnemy(e, s.damagePerSecond * s.tickInterval, null, s.src, { ignoreArmor: s.ignoresArmor, isStatusTick: true });
      }
      if (s.remaining <= 0) e.statuses.delete(id);
      if (e.dead) return;
    }
  }

  // ---------- Triggers and effects ----------

  updateTimers(inst, dt) {
    for (const t of inst.triggers) {
      if (t.on !== 'timer') continue;
      const st = inst.triggerState[t.id] ??= {};
      st.timer = (st.timer ?? 0) + dt;
      const interval = Math.max(0.1, t.intervalSeconds ?? 1);
      if (st.timer >= interval) {
        st.timer -= interval;
        this.tryTrigger(inst, t, { depth: 0, owner: this.g.player });
      }
    }
  }

  /** Sends an event to one item (inst) or to every item (inst = null). */
  emit(inst, event, ctx) {
    if (!inst) { for (const i of this.g.inventory.items) this.emit(i, event, ctx); return; }
    if (!inst.triggers) return;
    for (const t of inst.triggers) {
      if (t.on !== event) continue;
      if (t.attack && t.attack !== ctx.attackId) continue;
      this.tryTrigger(inst, t, ctx);
    }
  }

  tryTrigger(inst, t, ctx) {
    const g = this.g;
    if ((ctx.depth ?? 0) >= g.data.game.maxTriggerDepth) return;
    const st = inst.triggerState[t.id] ??= {};
    if (t.cooldownSeconds && st.lastFired !== undefined && g.time - st.lastFired < t.cooldownSeconds) return;
    if (t.playerHpBelowPercent !== undefined && g.player.hp / g.player.stats.maxHp >= t.playerHpBelowPercent) return;
    if (t.requiresSummonAlive && !inst.summon?.alive) return;
    if (t.chance !== undefined && g.rng() >= t.chance) return;
    st.lastFired = g.time;
    for (const eff of t.effects ?? []) this.runEffect(inst, t, eff, ctx);
  }

  runEffect(inst, t, eff, ctx) {
    const g = this.g;
    const at = inst.summon?.alive ? inst.summon : g.player;
    switch (eff.type) {
      case 'heal': g.player.heal(eff.amount); break;
      case 'healPercent': g.player.heal(g.player.stats.maxHp * eff.percent); break;
      case 'buff':
        g.addBuff({ key: `${inst.def.id}:${t.id}:${eff.stat}`, stat: eff.stat, value: eff.value, duration: eff.durationSeconds, onReapply: eff.onReapply });
        g.fx.ring(at.x, at.y, 1.2, g.data.color('fx.buff').three, 0.4);
        break;
      case 'randomBuff': {
        const c = eff.choices[Math.floor(g.rng() * eff.choices.length)];
        g.addBuff({ key: `${inst.def.id}:${t.id}:${c.stat}`, stat: c.stat, value: c.value, duration: eff.durationSeconds, onReapply: eff.onReapply });
        g.fx.ring(at.x, at.y, 1.6, g.data.color('fx.buff').three, 0.45);
        g.showBuffText(c);
        break;
      }
      case 'spawnAttack':
        this.fireAttack(inst, eff.attack, ctx.owner ?? g.player, { ...ctx, depth: (ctx.depth ?? 0) + 1, runner: null });
        break;
      case 'applyStatus':
        if (ctx.enemy && !ctx.enemy.dead) this.applyStatus(ctx.enemy, eff, { inst, attackId: null, depth: (ctx.depth ?? 0) + 1 });
        break;
      case 'killSummon':
        inst.summon?.kill();
        break;
    }
  }
}
