// The party: up to `maxSize` (MAX_PARTY plus Party Size upgrades, or the run rules' cap) recruited units that move together around a leader point the
// player steers. Each unit has its own HP, level, buffs and attack. The run ends when the last
// unit falls. Tag counts (unique units per tag) drive the synergies in tags.js.
import * as THREE from 'three';
import { computeMods, TIER_COUNTS } from './tags.js';
import { applyShopMods } from './shop.js';
import { applyRuleMods, MAX_PARTY_CAP } from './rules.js';
import { applyRelicMods } from './relics.js';
import { formationOffsets } from './formation.js';

export const MAX_PARTY = 7;      // before Party Size upgrades
export const MAX_LEVEL = 5;
const LEVEL_DAMAGE = 0.3, LEVEL_HP = 0.2;

/**
 * What a unit's levels add, as totals: { damage, hp, power } (fractions; power scales heals and
 * buff sizes). A unit can replace the generic +30% / +20% per level with its own `levelBonus(level)`
 * (and describe each step with `levelUpText(level)`), for units whose levels change other things.
 */
export function levelBonus(def, level) {
  const own = def.levelBonus?.(level);
  const n = level - 1;
  return { damage: LEVEL_DAMAGE * n, hp: LEVEL_HP * n, power: LEVEL_DAMAGE * n, ...own };
}

/** Player-facing text for going from `level` to level + 1. */
export function levelUpText(def, level) {
  return def.levelUpText?.(level) ?? `+${Math.round(LEVEL_DAMAGE * 100)}% damage and effect strength, +${Math.round(LEVEL_HP * 100)}% max HP.`;
}
const PARTY_SPEED = 4;
const MIN_HIT = 1; // defense can lower a hit to this, never below (smaller hits are untouched)
const UNIT_INVULN = 0.5;
// Where each unit stands comes from the active formation (js/formation.js): offsets [forward,
// right] around the steering point, which sits in the middle of the occupied spots.
const FORMATION_TURN = 6; // radians per second the formation swings toward the move direction
// How units chase their formation slot. Desired speed is distance × GAIN (so they slow as they
// arrive, and trail their slot by about partySpeed / GAIN while marching), capped at partySpeed ×
// (CAP + CAP_PER_TILE × distance) so far-off units hurry. ACCEL smooths starts and stops. Units
// more than SNAP tiles from the party by path (stuck, or left far behind) jump to their slot.
const FOLLOW = { GAIN: 10, CAP: 1.1, CAP_PER_TILE: 0.35, ACCEL: 6, SNAP: 14, SPREAD: 0.9 };
// Struggle: when no unit in the party can deal damage, support units fall back on a weak melee
// swipe. Fixed damage and cooldown: no levels, buffs, synergies or enchantments apply.
const STRUGGLE = { damage: 1, cooldown: 1.2, range: 1.4 };

export class Unit {
  constructor(g, def, x, y) {
    this.g = g; this.def = def;
    this.x = x; this.y = y;
    this.level = 1;
    this.alive = true;
    this.facing = Math.PI / 2;
    this.radius = 0.32 * (def.scale ?? 1);
    this.buffs = [];
    this.dots = [];     // burns from the Combat Medic: { dps, remaining, tick }
    this.hots = [];     // heals over time: { perSecond, remaining }
    this.invuln = 0; this.flash = 0;
    this.timer = 0.4 + g.rng() * 0.4;
    this.ammo = def.magazine?.size ?? 0;
    this.reloadLeft = 0;
    this.state = {};    // free space for each unit's own logic
    this.src = { unit: this };
    this.stats = g.party.statsFor(def);
    delete this.stats.capstone; // a re-recruit starts over
    this.struggleTimer = 0.5;
    this.capstone = null; // the final-level upgrade chosen for this unit (see Party.applyCapstone)
    this.hp = this.maxHp;
    this.buildModel();
    def.init?.(this, g.combat);
  }

  /** (Re)builds the 3D model. def.model(g, unit) can read unit.capstone to change the look. */
  buildModel() {
    const old = this.model;
    if (old) { this.g.scene.remove(old.group); old.dispose(); }
    this.model = this.def.model(this.g, this);
    this.model.group.scale.setScalar(this.def.scale ?? 1);
    this.model.group.position.set(this.x, 0, this.y);
    if (old) this.model.group.rotation.y = old.group.rotation.y;
    this.g.scene.add(this.model.group);
  }

  // Identity: the unit's own values. A capstone keeps the name (its own name shows as a subtitle)
  // but can change the text and tags.
  get name() { return this.def.name; }
  /**
   * A behavior key (attack, update, animate, cooldown, magazine, castPose, onAllyDown, onAllyDied,
   * onEnemyKilled, onHurt): the capstone's own if it defines one, otherwise the unit's.
   */
  hook(key) { const c = this.capstone; return c && key in c ? c[key] : this.def[key]; }
  get magazine() { return this.hook('magazine'); }
  get ability() { return this.capstone?.ability ?? this.def.ability; }
  get description() { return this.capstone?.description ?? this.def.description; }
  /** Base tags plus any a capstone adds, minus any it removes. Synergy counts use these. */
  get tags() {
    const c = this.capstone;
    if (!c) return this.def.tags;
    return [...new Set([...this.def.tags, ...(c.addTags ?? [])])].filter(t => !c.removeTags?.includes(t));
  }
  hasTag(t) { return this.tags.includes(t); }
  get levelBonus() { return levelBonus(this.def, this.level); }
  get mods() { return this.g.party.mods; }

  get maxHp() {
    const m = this.g.party?.mods;
    return this.def.hp * (1 + this.levelBonus.hp + (m?.maxHp ?? 0) + (m && this.hasTag('interdimensional') ? m.interdimensionalHp : 0));
  }

  buffTotal(stat) { let v = 0; for (const b of this.buffs) if (b.stat === stat) v += b.value; return v; }
  enchant(type) { return this.buffs.find(b => b.stat === 'enchant' && b.enchant === type); }
  statsChanged() { this.g.party.statsDirty = true; }

  /** All damage percent bonuses, added together. */
  damageMult() {
    const m = this.mods, g = this.g;
    return Math.max(0.1, 1 + this.levelBonus.damage + m.damage + this.buffTotal('damage') + g.partyBuffTotal('damage')
      + (this.hasTag('arcane') ? m.arcaneDamage : 0) + (this.hasTag('interdimensional') ? m.interdimensionalDamage : 0));
  }
  dmg(base) { return base * this.damageMult(); }
  /** For non-damage magnitudes (heals, buff sizes): grows with level only. */
  power(base) { return base * (1 + this.levelBonus.power); }
  attackSpeed() {
    const m = this.mods, g = this.g;
    return this.buffTotal('attackSpeed') + m.attackSpeed + g.partyBuffTotal('attackSpeed') + (this.hasTag('arcane') ? m.arcaneAttackSpeed : 0);
  }
  cooldown(base) { return base / Math.max(0.2, 1 + this.attackSpeed()); }
  range(base) { return base === Infinity ? base : base * (1 + this.mods.range); }
  reloadTime(seconds = this.magazine.reloadSeconds) { return seconds * Math.max(0.05, 1 + (this.hasTag('ballistic') ? this.mods.ballisticReload : 0)); }

  /** source: the enemy that dealt it, if any (for capstones that retaliate). */
  takeDamage(raw, { ignoreInvuln = false, fromEnemy = true, source = null } = {}) {
    if (!this.alive || (!ignoreInvuln && this.invuln > 0) || this.g.godMode) return;
    const hit = raw * Math.max(0, 1 + this.buffTotal('vulnerability'));
    let dmg = hit;
    // Flat defense (the unit's own, the shop's and buffs'), but never below MIN_HIT.
    if (dmg > MIN_HIT) dmg = Math.max(MIN_HIT, dmg - (this.def.defense ?? 0) - this.mods.defense - this.buffTotal('defense'));
    this.hp -= dmg;
    if (fromEnemy) { this.invuln = UNIT_INVULN; this.flash = 0.15; }
    if (fromEnemy && this.mods.hitResetsCooldown) { this.timer = 0; this.reloadLeft = Math.min(this.reloadLeft, 0.001); }
    if (this.hp <= 0) this.g.party.onUnitDown(this);
    if (fromEnemy && this.alive) this.hook('onHurt')?.(this, dmg, source, this.g.combat);
    // Buffs that react to being hit (White Mage's Reflect shield): onHurt(unit, hit, enemy, k, buff),
    // where `hit` is the damage before defense.
    if (fromEnemy) for (const b of [...this.buffs]) b.onHurt?.(this, hit, source, this.g.combat, b);
  }

  /**
   * Buffs with a `visual(unit)` factory show that mesh on the unit while the buff lasts (rebuilt
   * models get it back on the next frame).
   */
  syncBuffVisuals() {
    const vis = this.buffVisuals ??= new Map();
    for (const b of this.buffs) if (b.visual && !vis.has(b.key)) { const m = b.visual(this); this.model.group.add(m); vis.set(b.key, m); }
    for (const [key, m] of vis) {
      if (this.buffs.some(b => b.key === key) && m.parent === this.model.group) continue;
      m.parent?.remove(m); m.geometry?.dispose(); vis.delete(key);
    }
  }

  cleanse() {
    const before = this.buffs.length;
    this.buffs = this.buffs.filter(b => !b.debuff);
    if (this.buffs.length !== before) this.statsChanged();
    this.dots = [];
  }

  update(dt, moving) {
    const g = this.g, k = g.combat;
    this.invuln -= dt; this.flash -= dt; this.aimTime = (this.aimTime ?? 0) - dt;
    // Buffs, damage and healing over time
    let changed = false;
    for (const b of this.buffs) if (b.remaining !== Infinity) { b.remaining -= dt; if (b.remaining <= 0) changed = true; }
    if (changed) { this.buffs = this.buffs.filter(b => b.remaining > 0); this.statsChanged(); }
    for (const d of this.dots) {
      d.remaining -= dt; d.tick -= dt;
      if (d.tick <= 0) {
        d.tick += 0.5;
        const dmg = d.nonlethal ? Math.min(d.dps * 0.5, this.hp - 1) : d.dps * 0.5; // nonlethal: stops at 1 HP
        if (dmg > 0) this.takeDamage(dmg, { ignoreInvuln: true, fromEnemy: false });
      }
    }
    this.dots = this.dots.filter(d => d.remaining > 0);
    for (const h of this.hots) { h.remaining -= dt; k.heal(this, h.perSecond * dt, { silent: true, source: h.source }); }
    this.hots = this.hots.filter(h => h.remaining > 0);
    if (this.mods.regenPerMinute) k.heal(this, this.mods.regenPerMinute / 60 * dt, { silent: true });
    if (!this.alive) return;

    // Attack loop: update for fully custom units (or extra attacks), else cooldown + optional
    // magazine. A capstone can replace any of these (see hook()); cooldown may be a function.
    this.hook('update')?.(this, k, dt);
    const attack = this.hook('attack');
    if (attack) {
      const mag = this.magazine;
      if (mag && this.reloadLeft > 0) {
        this.reloadLeft -= dt;
        if (this.reloadLeft <= 0) this.ammo = mag.size;
      } else {
        this.timer -= dt;
        if (this.timer <= 0) {
          const fired = attack(this, k);
          if (fired) {
            const cd = this.hook('cooldown');
            this.timer = this.cooldown(typeof cd === 'function' ? cd(this, k) : cd);
            if (this.hook('castPose') !== false) this.model.castTime = 0.25;
            if (mag && --this.ammo <= 0) this.reloadLeft = this.reloadTime();
          } else this.timer = 0.08;
        }
      }
    }
    if (this.def.support && !g.party.hasAttacker) this.struggle(dt, k);
    this.render(dt, moving);
  }

  render(dt, moving) {
    const m = this.model;
    m.group.position.set(this.x, 0, this.y);
    const target = Math.atan2(Math.cos(this.facing), Math.sin(this.facing));
    let d = target - m.group.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    m.group.rotation.y += d * Math.min(1, dt * 12);
    m.update(dt, moving, this.g.party.speed, this.def.hover ?? 0);
    m.setFlash(this.g.party.hurtColor, this.flash > 0 ? 0.8 : 0);
    this.hook('animate')?.(this, dt);
    this.syncBuffVisuals();
  }

  struggle(dt, k) {
    this.struggleTimer -= dt;
    if (this.struggleTimer > 0) return;
    const e = k.nearest(this.x, this.y, STRUGGLE.range);
    if (!e) { this.struggleTimer = 0.1; return; }
    this.struggleTimer = STRUGGLE.cooldown;
    this.face(e.x, e.y);
    this.model.castTime = 0.25;
    this.g.fx.ring(e.x, e.y, 0.5, k.colors.buff, 0.2);
    k.hit(e, STRUGGLE.damage, this.src, { fixed: true });
    this.g.hud.toast(`${this.name} used: Struggle!`);
  }

  /** Faces an enemy or point; used by attacks. */
  face(x, y) { this.facing = Math.atan2(y - this.y, x - this.x); this.aimTime = 0.6; }

  dispose() {
    this.g.scene.remove(this.model.group);
    this.model.dispose();
  }
}

export class Party {
  constructor(g) {
    this.g = g;
    this.units = [];
    this.fallen = [];         // fallen units shown in the HUD until a recruit takes their place
    this.stats = new Map();   // def id -> run stats, kept across deaths and re-recruits
    this.hasAttacker = false;
    this.leader = { x: g.map.start.x, y: g.map.start.y, radius: 0.35 };
    this.facing = Math.PI / 2;
    this.heading = this.facing; // formation direction; eases toward `facing`
    this.counts = {};
    this.formation = null;
    this.offsets = [];
    this.mods = this.computeMods({});
    this.maxSize = Math.min(MAX_PARTY_CAP, g.rules?.maxPartySize ?? MAX_PARTY + g.shopBonus.partySize);
    this.statsDirty = false;
    this.cleanseTimer = 0;
    this.hurtColor = g.data.color('playerDamaged').three;
    // Health bars over hurt units.
    const bar = (color, order) => {
      const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false }), Math.max(1, this.maxSize));
      m.frustumCulled = false; m.renderOrder = order; m.count = 0;
      g.scene.add(m);
      return m;
    };
    this.barBack = bar(g.data.color('enemyHpBarBack').three, 10);
    this.barFill = bar(g.data.color('ui.hp').three, 11);
    this.barOver = bar(g.data.color('fx.heal').three, 12);
    this._m = new THREE.Matrix4(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
  }

  /** Synergies from tag counts, then shop upgrades, run rules and relics, all added together. */
  computeMods(counts) {
    const g = this.g;
    return applyRelicMods(applyRuleMods(applyShopMods(computeMods(counts), g.shopBonus), g.rules), g.relics, g.data.relics.byId);
  }

  /**
   * Swap Meat: a new recruit takes `old`'s place in the party order (and formation spot).
   * The old unit leaves (not a death: it can be recruited again).
   */
  replace(old, def) {
    const i = this.units.indexOf(old);
    this.removeUnit(old);
    const [sx, sy] = this.slotOffset(i);
    const u = new Unit(this.g, def, this.leader.x + sx, this.leader.y + sy);
    this.units.splice(i, 0, u);
    this.recount();
    this.g.fx.ring(u.x, u.y, 1.2, this.g.combat.colors.buff, 0.5);
    return u;
  }

  /** Switches formation; units walk to their new spots. */
  setFormation(f) { this.formation = f; this.placeUnits(); }

  placeUnits(n = this.units.length) { this.offsets = this.formation ? formationOffsets(this.formation, n) : []; }

  /** World offset of unit i's spot, rotated to the formation's heading. */
  slotOffset(i) {
    const [ox, oy] = this.offsets[i] ?? [0, 0], c = Math.cos(this.heading), s = Math.sin(this.heading);
    return [ox * c - oy * s, ox * s + oy * c];
  }

  /** Capstones can add party move speed while their unit lives (`partyMoveSpeed`). */
  get speed() {
    let bonus = this.mods.moveSpeed;
    for (const u of this.units) bonus += u.capstone?.partyMoveSpeed ?? 0;
    return PARTY_SPEED * (1 + bonus);
  }
  get x() { return this.leader.x; }
  get y() { return this.leader.y; }
  get alive() { return this.units.length > 0; }
  get full() { return this.units.length >= this.maxSize; }
  has(defId) { return this.units.some(u => u.def.id === defId); }

  statsFor(def) {
    if (!this.stats.has(def.id)) this.stats.set(def.id, { def, damage: 0, enabled: 0, healing: 0, kills: 0 });
    return this.stats.get(def.id);
  }

  recruit(def) {
    this.fallen.shift();
    this.placeUnits(this.units.length + 1);
    const [sx, sy] = this.slotOffset(this.units.length);
    const u = new Unit(this.g, def, this.leader.x + sx, this.leader.y + sy);
    this.units.push(u);
    this.recount();
    this.g.fx.ring(u.x, u.y, 1.2, this.g.combat.colors.buff, 0.5);
    return u;
  }

  levelUp(unit) {
    const oldMax = unit.maxHp;
    unit.level++;
    unit.hp += unit.maxHp - oldMax;
    this.g.fx.ring(unit.x, unit.y, 1.2, this.g.combat.colors.buff, 0.5);
  }

  /**
   * Gives a unit its final-level upgrade: one of def.capstones, { id, name, summary, ability,
   * description, addTags, removeTags, apply(unit, combat) }. It levels the unit up, can change its text,
   * tags (so synergies recount) and look (the model is rebuilt), and runs apply() for anything else.
   * Attack code can check unit.capstone?.id.
   */
  applyCapstone(unit, capstone) {
    this.levelUp(unit);
    unit.capstone = capstone;
    unit.stats.capstone = capstone.name; // run stats remember it after the unit falls
    unit.buildModel();
    if (capstone.magazine) { unit.ammo = capstone.magazine.size; unit.reloadLeft = 0; }
    capstone.apply?.(unit, this.g.combat);
    this.recount();
    unit.statsChanged();
  }

  recount() {
    this.placeUnits();
    const counts = {};
    for (const u of this.units) for (const t of u.tags) counts[t] = (counts[t] ?? 0) + 1;
    // One-Man Army: every tag the party has counts as reaching its top tier, except
    // Interdimensional (its tiers are penalties, so it keeps its real count).
    if (this.g.rules.maxTagTiers) for (const t in counts) if (t !== 'interdimensional') counts[t] = TIER_COUNTS[TIER_COUNTS.length - 1];
    this.counts = counts;
    this.hasAttacker = this.units.some(u => !u.def.support);
    const before = this.mods;
    this.mods = this.computeMods(counts);
    // Buffs made permanent by Enchanting go back to timed ones if that synergy is lost.
    if (before.permanentBuffs && !this.mods.permanentBuffs)
      for (const u of this.units) for (const b of [...u.buffs, ...u.hots]) if (b.remaining === Infinity) b.remaining = b.duration;
    for (const u of this.units) u.hp = Math.min(u.hp, u.maxHp * this.mods.overhealCap);
  }

  /**
   * A unit hit 0 HP: a blessing on it (Guardian Angel's Beneficent capstone) or an ally may save
   * it, otherwise it dies.
   */
  onUnitDown(unit) {
    if (!unit.alive) return;
    const k = this.g.combat;
    const blessing = unit.buffs.find(b => b.stat === 'blessing');
    if (blessing) {
      unit.buffs = unit.buffs.filter(b => b !== blessing);
      unit.statsChanged();
      blessing.revive(unit, k);
      if (unit.hp > 0) return;
    }
    for (const u of this.units) if (u.hook('onAllyDown')?.(u, unit, k) && unit.hp > 0) return;
    unit.alive = false;
    this.fallen.push({ name: unit.name, level: unit.level });
    this.g.fx.ring(unit.x, unit.y, 1.4, this.hurtColor, 0.6);
    this.removeUnit(unit);
    for (const u of this.units) u.hook('onAllyDied')?.(u, unit, this.g.combat);
    if (!this.units.length) this.g.onPartyWiped();
  }

  removeUnit(unit) {
    unit.dispose();
    this.units = this.units.filter(u => u !== unit);
    // Permanent buffs end when their caster leaves.
    for (const u of this.units) {
      const n = u.buffs.length;
      u.buffs = u.buffs.filter(b => !(b.source === unit && b.remaining === Infinity));
      if (u.buffs.length !== n) u.statsChanged();
      u.hots = u.hots.filter(h => !(h.source === unit && h.remaining === Infinity));
    }
    this.recount();
  }

  mostHurt(filter = null) {
    let best = null, bf = 1;
    for (const u of this.units) {
      if (filter && !filter(u)) continue;
      const f = u.hp / u.maxHp;
      if (f < bf) { bf = f; best = u; }
    }
    return best;
  }

  update(dt, move) {
    const g = this.g, L = this.leader;
    const len = Math.hypot(move.x, move.y), speed = this.speed;
    if (len > 0.01) {
      L.x += move.x * speed * dt; L.y += move.y * speed * dt;
      this.facing = Math.atan2(move.y, move.x);
    }
    g.map.collide(L, L.radius);
    const turn = Math.atan2(Math.sin(this.facing - this.heading), Math.cos(this.facing - this.heading));
    this.heading += Math.sign(turn) * Math.min(Math.abs(turn), FORMATION_TURN * dt);
    if (this.mods.cleanseEverySeconds) {
      this.cleanseTimer += dt;
      if (this.cleanseTimer >= this.mods.cleanseEverySeconds) {
        this.cleanseTimer = 0;
        for (const u of this.units) { u.cleanse(); g.fx.ring(u.x, u.y, 1, g.combat.colors.heal, 0.4); }
      }
    } else this.cleanseTimer = 0;

    this.units.forEach((u, i) => this.follow(u, i, dt, speed, len > 0.01));
    this.spread();
    for (const u of [...this.units]) u.update(dt, u.moving);
    if (this.statsDirty) { this.statsDirty = false; for (const u of this.units) u.hp = Math.min(u.hp, u.maxHp * this.mods.overhealCap); }
  }

  /**
   * Moves a unit toward its formation slot on its own: straight when the way is clear, otherwise
   * along the map's flow field (which leads to the party) until it can see its slot again.
   */
  follow(u, i, dt, speed, steering) {
    const g = this.g, L = this.leader, [ox, oy] = this.slotOffset(i);
    const tx = L.x + ox, ty = L.y + oy;
    let dx = tx - u.x, dy = ty - u.y;
    const d = Math.hypot(dx, dy);
    u.vx ??= 0; u.vy ??= 0;
    const blocked = d > 0.5 && !g.map.lineClear(u.x, u.y, tx, ty);
    if (Math.max(d, blocked ? g.map.distanceAt(u.x, u.y) : 0) > FOLLOW.SNAP) { u.x = tx; u.y = ty; u.vx = u.vy = 0; }
    else {
      if (blocked) {
        const f = g.map.flowDirection(u.x, u.y, this._flow ??= { x: 0, y: 0 });
        if (f) { dx = f.x * d; dy = f.y * d; }
      }
      const want = Math.min(d * FOLLOW.GAIN, speed * (FOLLOW.CAP + FOLLOW.CAP_PER_TILE * d));
      const wx = d > 1e-4 ? dx / d * want : 0, wy = d > 1e-4 ? dy / d * want : 0;
      const k = Math.min(1, FOLLOW.ACCEL * dt);
      u.vx += (wx - u.vx) * k; u.vy += (wy - u.vy) * k;
      u.x += u.vx * dt; u.y += u.vy * dt;
    }
    g.map.collide(u, u.radius);
    const v = Math.hypot(u.vx, u.vy);
    u.moving = Math.min(1, v / (PARTY_SPEED * 0.5));
    if (u.aimTime > 0) { /* keep facing the target */ }
    else if (v > 0.6) u.facing = Math.atan2(u.vy, u.vx);
    else if (steering) u.facing = this.facing;
  }

  /** Units shuffling past each other nudge apart instead of overlapping. */
  spread() {
    const us = this.units;
    for (let a = 0; a < us.length; a++) for (let b = a + 1; b < us.length; b++) {
      const p = us[a], q = us[b], min = (p.radius + q.radius) * FOLLOW.SPREAD;
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d >= min || d < 1e-6) continue;
      const push = (min - d) / 2 / d;
      p.x -= dx * push; p.y -= dy * push; q.x += dx * push; q.y += dy * push;
    }
  }

  render() {
    const q = this.g.camera.quaternion, rx = Math.cos(this.g.yaw), ry = -Math.sin(this.g.yaw); // face the camera; offsets run along screen-right
    let n = 0, o = 0;
    for (const u of this.units) {
      const max = u.maxHp;
      if (u.hp >= max - 1e-6 && u.hp <= max + 1e-6) continue;
      const w = 0.8, f = Math.max(0, Math.min(1, u.hp / max)), y = 1.65 * (u.def.scale ?? 1) + (u.def.hover ?? 0);
      this._p.set(u.x, y, u.y); this._s.set(w + 0.08, 0.16, 1);
      this.barBack.setMatrixAt(n, this._m.compose(this._p, q, this._s));
      const off = -w / 2 + w * f / 2;
      this._p.set(u.x + off * rx, y, u.y + off * ry); this._s.set(Math.max(0.001, w * f), 0.09, 1);
      this.barFill.setMatrixAt(n, this._m.compose(this._p, q, this._s));
      n++;
      if (u.hp > max) {
        const of = Math.min(1, (u.hp - max) / max);
        const oo = -w / 2 + w * of / 2;
        this._p.set(u.x + oo * rx, y + 0.1, u.y + oo * ry); this._s.set(w * of, 0.05, 1);
        this.barOver.setMatrixAt(o++, this._m.compose(this._p, q, this._s));
      }
    }
    for (const [m, c] of [[this.barBack, n], [this.barFill, n], [this.barOver, o]]) { m.count = c; m.instanceMatrix.needsUpdate = true; }
  }

  dispose() { for (const u of this.units) u.dispose(); this.units = []; }
}
