// Intermission events: what happens between waves (Waves mode picks one after each wave; see a
// level's `mode.intermissions`). Each event is { name, run({ g, mode }, cfg), optional
// available(g, cfg), check(cfg, data, where), wavesOnly }. `cfg` is the level's entry for it, so
// its keys can override the defaults below. run() returns true if it started a fight (an ambush).
//
// Many events place a fixture: something on the floor (a merchant, a tome, a bomb) the party
// uses by walking into it. Fixtures live in g.fixtures. A fixture that `holdsReady` keeps the
// "begin next wave" prompt from opening by itself until the party has touched it (or it is
// resolved), so nothing is skipped by accident. Beginning the next wave (from the prompt or the
// pause menu) is always allowed and skips every event still waiting: fixtures with
// `leavesOnWave` (all of the events' ones) go when a wave begins. A dangerous one (the Time
// Bomb) doesn't hold the prompt, so it comes up right away with skipping as a choice.
import * as THREE from 'three';
import { UNITS } from './units/index.js';
import { ok, part, glow, mat, person, robe, hood, eyes, box, cyl, sphere, torus, ico, oct } from './units/kit.js';
import { MAX_LEVEL } from './party.js';
import { esc } from './ui.js';

const TOUCH_RANGE = 1.1;      // a unit this close to a fixture uses it
const LARGE_XP_LEVELS = 3;    // "a large amount of XP" = this many whole levels
const SPOT = { min: 4, max: 6.5 }; // fixtures appear this far from the party

// Arms Dealer: prices in run gold (tunable per level with "prices": { ... }).
const DEALER = { stock: 3, prices: { recruit: 30, level: 20, capstone: 30 }, line: "Whaddaya buyin', stranga'?" };
const BOMB = { seconds: 15, damage: 0.5 }; // damage: share of each unit's max HP (never lethal)
const CRYSTAL_BALL = { xpGain: 0.5 };      // XP bonus for the next wave
const MIDAS = { coins: 300, seconds: 10, coinValue: 1 };
const NECRO_GLITCH_RANGE = 9;              // the tome distorts the screen within this many tiles
const CAMPFIRE = { radius: 3, healPerSecond: 0.08, embersHeal: 0.25 }; // heals: share of max HP
const GENERATOR = { attackSpeed: 0.3, shock: 0.15 };  // shock: share of the toucher's max HP
const SHRINE = { tithe: 0.25, minimum: 10 };           // share of run gold (at least `minimum`)
const ANVIL = { price: 25 };                           // run gold without an Enchanting unit
const CAULDRON = { levels: 2, poison: 0.35, poisonSeconds: 6 }; // poison: share of max HP over the time
const CHEST = { mimicChance: 0.25, mimic: 'mimic', coins: 15, coinValue: 3, items: 2 };
const CHAMPION = { enemy: 'monolith', hp: 4, damage: 1.5, levels: 2, coins: 20, coinValue: 3, items: 2 };

// ---------- Fixtures ----------

export class Fixtures {
  constructor(g) {
    this.g = g;
    this.list = [];
    this.layer = g.hud.arrowLayer;
    this.glitchEl = null;
  }

  /**
   * spec: { name, x, y, model (THREE.Object3D, optional), label (text, optional), labelHeight,
   * onTouch(f), update(f, dt), holdsReady, leavesOnWave, glitch (true: distorts the screen nearby) }
   */
  add(spec) {
    const f = { armed: true, visited: false, dead: false, labelHeight: 1.6, ...spec };
    if (f.model) { f.group = new THREE.Group(); f.group.add(f.model); this.g.scene.add(f.group); }
    if (f.label != null) {
      f.labelEl = document.createElement('div');
      f.labelEl.className = `fixture-label ${f.labelClass ?? ''}`;
      this.layer.appendChild(f.labelEl);
    }
    this.list.push(f);
    return f;
  }

  remove(f, puff = true) {
    if (f.dead) return;
    f.dead = true;
    if (puff && f.group) this.g.fx.ring(f.x, f.y, 1.4, this.g.combat.colors.buff, 0.5);
    if (f.group) this.g.scene.remove(f.group);
    f.labelEl?.remove();
    this.list = this.list.filter(o => o !== f);
  }

  clear() { for (const f of [...this.list]) this.remove(f, false); this.setGlitch(0); }

  /** True while something on the floor still wants the party's attention before the next wave. */
  holdsReady() { return this.list.some(f => f.holdsReady && !f.visited); }

  /** A wave began: merchants and the like pack up, and anything left unused is skipped. */
  waveStarted() { for (const f of [...this.list]) if (f.leavesOnWave) this.remove(f); }

  /** Names of the events still waiting on the floor, which beginning the next wave skips. */
  skippable() { return [...new Set(this.list.filter(f => f.leavesOnWave && f.onTouch).map(f => f.name))]; }

  update(dt) {
    const g = this.g, r2 = TOUCH_RANGE ** 2;
    for (const f of [...this.list]) {
      f.update?.(f, dt);
      if (f.dead || !f.onTouch) continue;
      const near = g.party.units.find(u => (u.x - f.x) ** 2 + (u.y - f.y) ** 2 < r2);
      if (!near) { f.armed = true; continue; }
      if (!f.armed) continue;
      f.armed = false; // walk away and back to use it again
      f.visited = true;
      f.onTouch(f, near);
      if (g.state !== 'playing') return; // it opened a menu
    }
  }

  render() {
    const g = this.g, t = g.time, v = this._v ??= new THREE.Vector3();
    let glitch = 0;
    for (const f of this.list) {
      if (f.group) {
        f.group.position.set(f.x, 0, f.y);
        f.group.rotation.y = g.yaw; // face the camera
        f.animate?.(f, t);
      }
      if (f.labelEl) {
        const text = typeof f.label === 'function' ? f.label(f) : f.label;
        if (f.labelText !== text) { f.labelText = text; f.labelEl.innerHTML = text; }
        v.set(f.x, f.labelHeight, f.y).project(g.camera);
        const on = Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && text;
        f.labelEl.style.display = on ? 'block' : 'none';
        if (on) f.labelEl.style.transform = `translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(-v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
      }
      if (f.glitch) glitch = Math.max(glitch, 1 - Math.hypot(g.party.x - f.x, g.party.y - f.y) / NECRO_GLITCH_RANGE);
    }
    this.setGlitch(g.state === 'playing' ? glitch : 0);
  }

  /** The Necronomicon's broken-screen look: random bands of shifted color, more often up close. */
  setGlitch(k) {
    if (k <= 0) { if (this.glitchEl) this.glitchEl.style.display = 'none'; return; }
    if (!this.glitchEl) {
      this.glitchEl = document.createElement('div');
      this.glitchEl.className = 'glitch';
      this.layer.appendChild(this.glitchEl);
    }
    const el = this.glitchEl, rng = Math.random; // cosmetic only: keep the run's seeded RNG out of it
    if (rng() > 0.15 + 0.6 * k) { el.style.display = 'none'; return; }
    const top = rng() * 100, h = 1 + rng() * (3 + 10 * k);
    el.style.display = 'block';
    el.style.clipPath = `inset(${top}% 0 ${Math.max(0, 100 - top - h)}% 0)`;
    el.style.backdropFilter = el.style.webkitBackdropFilter = `hue-rotate(${Math.round(90 + rng() * 180)}deg) invert(${rng() < 0.3 * k ? 1 : 0}) saturate(${1 + 2 * k})`;
    el.style.transform = `translateX(${(rng() - 0.5) * 30 * k}px)`;
  }
}

// ---------- Helpers ----------

/** A floor spot SPOT.min..max tiles from the party that it can walk to in a straight line. */
function spotNear(g, min = SPOT.min, max = SPOT.max) {
  const p = g.party;
  for (let i = 0; i < 40; i++) {
    const a = g.rng() * Math.PI * 2, r = min + g.rng() * (max - min);
    const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
    if (!g.map.isSolidAt(x, y) && g.map.lineClear(p.x, p.y, x, y) && g.map.distanceAt(x, y) >= 0) return { x, y };
  }
  return { x: p.x + 2, y: p.y };
}

const hasTag = (g, tag) => (g.party.counts[tag] ?? 0) > 0;
const unitsWith = (g, tag) => UNITS.filter(u => u.tags.includes(tag) && g.rules.unitAllowed(u));
const option = (title, desc = '', onSelect) => ({ html: `<div class="opt-title">${title}</div>${desc ? `<div class="opt-desc">${desc}</div>` : ''}`, onSelect });
const leave = (g, title = 'Leave it', desc = '') => option(title, desc, () => g.resume());
const lvText = n => `${n} level${n === 1 ? '' : 's'}`;

/** Gives the party a random unit/level with this tag. Returns the toast line, or null if none can be given. */
function giveTagged(g, tag) {
  const [o] = g.offers(1, new Set(), { tag, filler: false });
  return o ? g.applyOffer(o) : null;
}

/** One unit of the tag's cards (recruit or level), or null. */
const takeOffer = (g, tag) => g.offers(1, new Set(), { tag, filler: false })[0] ?? null;

/** Heals a unit by `frac` of its max HP, up to full (not overheal). */
function mend(g, u, frac, silent = false) {
  if (u.hp >= u.maxHp) return;
  u.hp = Math.min(u.maxHp, u.hp + u.maxHp * frac);
  if (!silent) g.fx.ring(u.x, u.y, 0.9, g.combat.colors.heal, 0.4);
}

/** Coins and items strewn in a ring around a point. */
function scatter(g, x0, y0, coins, coinValue, items, rMin = 2, rMax = 4.5) {
  const ring = () => { const a = g.rng() * Math.PI * 2, r = rMin + g.rng() * (rMax - rMin); return [x0 + Math.cos(a) * r, y0 + Math.sin(a) * r]; };
  for (let i = 0; i < coins; i++) { const [x, y] = ring(); if (!g.map.isSolidAt(x, y)) g.coins.drop(x, y, coinValue); }
  const table = g.data.drops.table.filter(t => t.pickup);
  for (let i = 0; i < items && table.length; i++) {
    const [x, y] = ring(), t = table[Math.floor(g.rng() * table.length)];
    if (!g.map.isSolidAt(x, y)) g.drops.spawn(t.pickup, x, y);
  }
}

/** Frigid units that could be found frozen (recruitable and not in the party). */
const frozenPool = g => unitsWith(g, 'frigid').filter(d => !g.party.has(d.id) && !g.banished.has(d.id));

/** A random unit below the level cap gains a level (or a random capstone at the last level). */
function levelRandomUnit(g) {
  const list = g.party.units.filter(u => u.level < MAX_LEVEL), u = list[Math.floor(g.rng() * list.length)];
  const caps = u.level === MAX_LEVEL - 1 ? u.def.capstones ?? [] : [];
  if (caps.length) { const cap = caps[Math.floor(g.rng() * caps.length)]; return g.applyOffer({ type: 'capstone', unit: u, def: u.def, cap }); }
  return g.applyOffer({ type: 'level', unit: u, def: u.def });
}

// ---------- Models ----------

function merchantModel(g) {
  const coat = ok(250, 0.12, 0.22), skin = ok(35, 0.25, 0.5);
  const p = person({ skin, torso: coat, arms: coat, legs: ok(250, 0.1, 0.16), hands: skin }, g.data.color('shadow').three);
  robe(p, coat, { length: 0.52, width: 0.34, trim: ok(40, 0.3, 0.35) });
  hood(p, coat, { point: true });
  eyes(p, ok(55, 0.9, 0.7), { y: 0.0, spread: 0.055, size: 0.03 });
  // A long rifle over the shoulder and a crate of wares beside him.
  const gun = new THREE.Group();
  gun.add(part(box(0.06, 0.06, 0.9), ok(30, 0.2, 0.28), [0, 0, 0]), part(box(0.07, 0.14, 0.2), ok(30, 0.35, 0.35), [0, -0.06, -0.38]));
  gun.position.set(0.12, 0.8, -0.2); gun.rotation.set(-1.0, 0, 0.3);
  p.body.add(gun);
  const crate = new THREE.Group();
  crate.add(part(box(0.55, 0.4, 0.45), ok(45, 0.35, 0.38), [0, 0.2, 0]), part(box(0.6, 0.06, 0.5), ok(45, 0.3, 0.3), [0, 0.41, 0]));
  crate.position.set(0.7, 0, 0.1);
  const g2 = new THREE.Group(); g2.add(p.group, crate);
  return { root: g2, person: p };
}

function tomeModel() {
  const root = new THREE.Group(), book = new THREE.Group();
  const cover = ok(300, 0.35, 0.22), page = ok(70, 0.2, 0.82);
  book.add(part(box(0.9, 0.08, 0.66), cover, [0, 0.12, 0]), part(box(0.86, 0.14, 0.6), page, [0.01, 0.03, 0]), part(box(0.9, 0.06, 0.66), cover, [0, -0.07, 0]));
  book.add(part(box(0.08, 0.27, 0.66), cover, [-0.45, 0.03, 0]));
  // The eye on the cover.
  book.add(part(sphere(0.2, 12, 8), ok(0, 0, 0.92), [0.05, 0.16, 0], [0, 0, 0], [1.2, 0.35, 0.8]));
  book.add(part(sphere(0.1, 10, 6), glow(ok(130, 0.8, 0.55), 1), [0.05, 0.22, 0], [0, 0, 0], [1, 0.3, 1]));
  book.add(part(sphere(0.045, 8, 6), ok(0, 0, 0.05), [0.05, 0.25, 0], [0, 0, 0], [1, 0.3, 1.6]));
  book.rotation.x = 0.7; // cover tipped toward the camera
  book.scale.setScalar(1.5);
  const halo = part(new THREE.RingGeometry(0.7, 1.05, 32), glow(ok(130, 0.6, 0.5), 0.45), [0, 0.03, 0], [-Math.PI / 2, 0, 0]);
  root.add(book, halo);
  return { root, book, halo };
}

function bombModel() {
  const root = new THREE.Group(), body = ok(250, 0.1, 0.14);
  root.add(part(sphere(0.55, 14, 10), body, [0, 0.55, 0]));
  root.add(part(torus(0.56, 0.05, 5, 20), ok(60, 0.3, 0.55), [0, 0.55, 0], [Math.PI / 2, 0, 0]));
  root.add(part(cyl(0.12, 0.14, 0.18, 8), ok(60, 0.3, 0.55), [0, 1.12, 0]));
  root.add(part(cyl(0.025, 0.025, 0.3, 5), ok(50, 0.3, 0.6), [0.05, 1.32, 0], [0, 0, -0.4]));
  const spark = part(sphere(0.08, 6, 4), glow(ok(60, 0.9, 0.75), 1), [0.12, 1.47, 0]);
  const light = part(sphere(0.09, 8, 6), glow(ok(25, 0.9, 0.55), 1), [0, 0.62, 0.53]);
  root.add(spark, light);
  root.add(part(new THREE.CircleGeometry(0.6, 20), mat(ok(250, 0.2, 0.08), { transparent: true, opacity: 0.45, depthWrite: false }), [0, 0.012, 0], [-Math.PI / 2, 0, 0]));
  return { root, spark, light };
}

function crystalBallModel() {
  const root = new THREE.Group();
  const wood = ok(40, 0.35, 0.3);
  root.add(part(cyl(0.3, 0.38, 0.12, 10), wood, [0, 0.06, 0]), part(cyl(0.14, 0.22, 0.3, 8), wood, [0, 0.27, 0]), part(torus(0.2, 0.05, 5, 14), ok(60, 0.5, 0.6), [0, 0.44, 0], [Math.PI / 2, 0, 0]));
  const ball = part(sphere(0.36, 16, 12), mat(ok(220, 0.5, 0.8), { transparent: true, opacity: 0.55, emissive: ok(260, 0.5, 0.5), emissiveIntensity: 0.4 }), [0, 0.8, 0]);
  const mist = part(ico(0.2, 1), glow(ok(290, 0.5, 0.75), 0.8), [0, 0.8, 0]);
  root.add(ball, mist);
  return { root, mist };
}

function wormholeModel() {
  const root = new THREE.Group();
  const core = part(ico(0.45, 1), ok(270, 0.4, 0.06), [0, 0.9, 0]);
  const r1 = part(torus(0.75, 0.06, 5, 28), glow(ok(285, 0.7, 0.6), 0.9), [0, 0.9, 0]);
  const r2 = part(torus(0.6, 0.04, 5, 24), glow(ok(190, 0.7, 0.7), 0.9), [0, 0.9, 0]);
  const pool = part(new THREE.CircleGeometry(0.9, 28), glow(ok(285, 0.6, 0.3), 0.5), [0, 0.02, 0], [-Math.PI / 2, 0, 0]);
  root.add(core, r1, r2, pool);
  return { root, r1, r2, core };
}

function tentModel() {
  const root = new THREE.Group(), canvas = ok(80, 0.08, 0.88), red = ok(25, 0.7, 0.5);
  const tent = part(new THREE.ConeGeometry(1.1, 1.3, 4), canvas, [0, 0.65, 0], [0, Math.PI / 4, 0]);
  root.add(tent);
  root.add(part(box(0.36, 0.1, 0.02), red, [0, 0.7, 0.56], [-0.4, 0, 0]), part(box(0.1, 0.36, 0.02), red, [0, 0.7, 0.56], [-0.4, 0, 0]));
  root.add(part(new THREE.CircleGeometry(1.1, 20), mat(ok(250, 0.2, 0.08), { transparent: true, opacity: 0.4, depthWrite: false }), [0, 0.012, 0], [-Math.PI / 2, 0, 0]));
  return root;
}

function campfireModel() {
  const root = new THREE.Group(), log = ok(35, 0.35, 0.3), stone = ok(250, 0.05, 0.45);
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; root.add(part(ico(0.12, 0), stone, [Math.cos(a) * 0.5, 0.08, Math.sin(a) * 0.5])); }
  root.add(part(cyl(0.06, 0.06, 0.7, 6), log, [0, 0.1, 0], [0, 0.5, Math.PI / 2]), part(cyl(0.06, 0.06, 0.7, 6), log, [0, 0.14, 0], [0, -0.7, Math.PI / 2]));
  const ember = part(sphere(0.12, 6, 4), glow(ok(35, 0.9, 0.55), 1), [0, 0.16, 0]);
  const flame = part(new THREE.ConeGeometry(0.22, 0.6, 7), glow(ok(55, 0.95, 0.65), 0.9), [0, 0.45, 0]);
  const glowRing = part(new THREE.CircleGeometry(CAMPFIRE.radius, 28), glow(ok(55, 0.7, 0.55), 0.12), [0, 0.02, 0], [-Math.PI / 2, 0, 0]);
  root.add(ember, flame, glowRing);
  return { root, ember, flame, glowRing };
}

function iceModel(g, def) {
  const root = new THREE.Group();
  let person = null;
  try { person = def.model(g, { state: {}, capstone: null }); person.group.scale.setScalar(def.scale ?? 1); root.add(person.group); } catch { person = null; }
  root.add(part(box(1.1, 1.8, 1.0), mat(ok(220, 0.5, 0.85), { transparent: true, opacity: 0.45, depthWrite: false }), [0, 0.9, 0]));
  root.add(part(box(1.12, 0.06, 1.02), glow(ok(210, 0.4, 0.95), 0.6), [0, 1.8, 0]));
  return { root, person };
}

function generatorModel() {
  const root = new THREE.Group(), body = ok(250, 0.08, 0.35), dark = ok(250, 0.1, 0.18);
  root.add(part(box(1.0, 0.8, 0.7), body, [0, 0.4, 0]), part(box(0.5, 0.25, 0.02), dark, [0, 0.5, 0.36]));
  for (const sx of [-0.3, 0.3]) root.add(part(cyl(0.06, 0.06, 0.25, 6), ok(60, 0.4, 0.55), [sx, 0.92, 0]));
  const light = part(sphere(0.06, 6, 4), glow(ok(100, 0.8, 0.7), 1), [0.32, 0.65, 0.36]);
  root.add(light);
  return { root, light };
}

function shrineModel() {
  const root = new THREE.Group(), stone = ok(80, 0.06, 0.72);
  root.add(part(box(0.9, 0.2, 0.6), stone, [0, 0.1, 0]), part(box(0.5, 0.9, 0.4), stone, [0, 0.65, 0]), part(new THREE.ConeGeometry(0.42, 0.35, 4), stone, [0, 1.27, 0], [0, Math.PI / 4, 0]));
  const orb = part(sphere(0.14, 10, 8), glow(ok(90, 0.45, 0.93), 1), [0, 1.35, 0.25]);
  root.add(orb);
  return { root, orb };
}

function anvilModel() {
  const root = new THREE.Group(), iron = ok(250, 0.08, 0.3);
  root.add(part(box(0.4, 0.35, 0.35), iron, [0, 0.18, 0]), part(box(0.9, 0.22, 0.4), iron, [0, 0.46, 0]), part(new THREE.ConeGeometry(0.2, 0.4, 4), iron, [0.6, 0.47, 0], [0, 0, -Math.PI / 2]));
  const runes = new THREE.Group();
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; runes.add(part(oct(0.07), glow(ok(330, 0.6, 0.75), 1), [Math.cos(a) * 0.75, 0.75, Math.sin(a) * 0.75])); }
  root.add(runes);
  return { root, runes };
}

function cauldronModel() {
  const root = new THREE.Group(), iron = ok(250, 0.08, 0.2);
  root.add(part(sphere(0.5, 12, 8, 0, Math.PI * 2, Math.PI / 2.6, Math.PI / 1.6), iron, [0, 0.55, 0]));
  root.add(part(cyl(0.44, 0.44, 0.04, 14), glow(ok(140, 0.7, 0.55), 1), [0, 0.6, 0]));
  root.add(part(torus(0.46, 0.05, 5, 16), iron, [0, 0.64, 0], [Math.PI / 2, 0, 0]));
  const bubbles = [];
  for (let i = 0; i < 5; i++) { const b = part(sphere(0.07, 6, 4), glow(ok(140, 0.7, 0.65), 0.9), [Math.cos(i * 2.4) * 0.25, 0.65, Math.sin(i * 2.4) * 0.25]); bubbles.push(b); root.add(b); }
  return { root, bubbles };
}

/** relic: the boss chest (dark with glowing gold trim, bigger) instead of a plain wooden one. */
function chestModel(relic = false) {
  const root = new THREE.Group();
  const wood = relic ? ok(270, 0.3, 0.25) : ok(45, 0.4, 0.4), trim = relic ? glow(ok(80, 0.8, 0.7), 1) : ok(80, 0.6, 0.65);
  root.add(part(box(0.9, 0.45, 0.6), wood, [0, 0.23, 0]), part(cyl(0.3, 0.3, 0.9, 10), wood, [0, 0.46, 0], [0, 0, Math.PI / 2]));
  root.add(part(box(0.94, 0.08, 0.64), trim, [0, 0.42, 0]), part(box(0.12, 0.16, 0.04), trim, [0, 0.38, 0.32]));
  let glowRing = null;
  if (relic) {
    root.scale.setScalar(1.4);
    glowRing = part(new THREE.RingGeometry(0.7, 0.9, 28), glow(ok(80, 0.8, 0.7), 0.5), [0, 0.02, 0], [-Math.PI / 2, 0, 0]);
    root.add(glowRing);
  }
  return { root, glow: glowRing };
}

function bannerModel() {
  const root = new THREE.Group(), pole = ok(40, 0.3, 0.35), cloth = ok(350, 0.55, 0.45);
  root.add(part(cyl(0.04, 0.05, 2.2, 6), pole, [0, 1.1, 0]), part(sphere(0.08, 6, 4), ok(80, 0.6, 0.65), [0, 2.25, 0]));
  const flag = new THREE.Group();
  flag.add(part(box(0.7, 0.9, 0.03), cloth, [0.38, 1.65, 0]), part(new THREE.ConeGeometry(0.18, 0.3, 3), ok(80, 0.6, 0.65), [0.38, 1.7, 0.03], [Math.PI / 2, 0, 0]));
  root.add(flag);
  return { root, flag };
}

/** The chest a boss drops: walk into it to choose a relic. It stays until opened. */
export function dropRelicChest(g, x, y) {
  const m = chestModel(true);
  if (g.map.isSolidAt(x, y)) ({ x, y } = { x: g.party.x, y: g.party.y });
  g.fixtures.add({
    name: 'Relic Chest', x, y, model: m.root, holdsReady: true, relicChest: true, labelHeight: 1.5, label: 'Relic Chest',
    animate(f, t) { m.glow.scale.setScalar(1 + Math.sin(t * 3) * 0.1); },
    onTouch(f) { g.fixtures.remove(f); g.openRelicChest(); },
  });
}

// ---------- Events ----------

export const INTERMISSIONS = {
  rest: { name: 'Rest', run() {} },

  /** Gold and items scattered around the party. */
  lootPile: {
    name: 'Loot Pile',
    run({ g }, cfg) {
      scatter(g, g.party.x, g.party.y, cfg.coins ?? 8, cfg.coinValue ?? 3, cfg.items ?? 1);
      g.hud.toast('A pile of loot!');
    },
  },

  /** A surprise fight that must be cleared before the next wave. */
  ambush: {
    name: 'Ambush', wavesOnly: true,
    check(cfg, data, where) { return (cfg.spawn ?? []).filter(s => !data.enemyById[s.enemy]).map(s => `${where}: ambush spawns unknown enemy "${s.enemy}".`); },
    run({ mode }, cfg) { mode.ambush(cfg); return true; },
  },

  /** A merchant selling Ballistic units and levels for run gold. Stays until the next wave. */
  armsDealer: {
    name: 'Arms Dealer',
    available: g => g.offers(1, new Set(), { tag: 'ballistic', filler: false }).length > 0,
    run({ g }, cfg) {
      const prices = { ...DEALER.prices, ...cfg.prices };
      const stock = g.offers(cfg.stock ?? DEALER.stock, new Set(), { tag: 'ballistic', filler: false });
      for (const o of stock) if (o.unit) o.level = o.unit.level;
      const m = merchantModel(g), line = cfg.line ?? DEALER.line;
      let talk = 4; // seconds the greeting shows over his head
      g.hud.toast(line);
      g.fixtures.add({
        name: 'Arms Dealer', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 1.9,
        label: () => (talk > 0 ? `<i>“${esc(line)}”</i>` : 'Arms Dealer'),
        update(f, dt) { talk -= dt; m.person.update(dt, 0, 0); },
        onTouch() {
          talk = 3;
          // Stock can go stale (the unit fell, or levelled up since): keep what still applies.
          const valid = o => (o.type === 'recruit' ? !g.party.has(o.def.id) && !g.party.full
            : g.party.units.includes(o.unit) && o.unit.level === o.level);
          for (let i = stock.length - 1; i >= 0; i--) if (!valid(stock[i])) stock.splice(i, 1);
          const open = () => {
            const gold = Math.floor(g.runGold);
            const options = stock.map(o => {
              const price = prices[o.type] ?? prices.level, opt = g.offerOption(o, () => {});
              const can = gold >= price;
              return {
                ...opt,
                html: opt.html.replace('</span></div>', ` · <span class="${can ? 'gold-text' : 'shop-poor'}">${price} gold</span></span></div>`),
                onSelect: () => {
                  if (Math.floor(g.runGold) < price) { g.hud.toast('Not enough cash, stranger'); return; }
                  g.runGold -= price;
                  g.hud.toast(g.applyOffer(o));
                  stock.splice(stock.indexOf(o), 1);
                  if (stock.length) open(); else { g.hud.toast('Sold out! Heh heh, thank you!'); g.resume(); }
                },
              };
            });
            options.push(leave(g, 'Leave', 'He stays until the next wave begins'));
            g.showPrompt({ title: 'Arms Dealer', subtitle: `“${esc(line)}” · You have <span class="gold-text">${gold} gold</span> this run`, options });
          };
          if (!stock.length) { g.hud.toast("Nothin' left for ya, stranger"); return; }
          open();
        },
      });
    },
  },

  /**
   * A tome offering an Occult unit or level. With nothing to offer it rewards Occult parties with
   * XP, and drains a random unit to 1 HP otherwise.
   */
  necronomicon: {
    name: 'Necronomicon',
    run({ g }) {
      const m = tomeModel();
      g.hud.toast('Something is watching...');
      g.fixtures.add({
        name: 'Necronomicon', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, glitch: true, labelHeight: 2.2, label: 'Necronomicon',
        animate(f, t) {
          m.book.position.y = 1 + Math.sin(t * 1.7) * 0.12;
          m.book.rotation.z = Math.sin(t * 1.1) * 0.08;
          m.halo.scale.setScalar(1 + Math.sin(t * 3) * 0.08);
        },
        onTouch(f) {
          const [o] = g.offers(1, new Set(), { tag: 'occult', filler: false });
          const done = line => { g.fixtures.remove(f); g.resume(); if (line) g.hud.toast(line); };
          let options;
          if (o) options = [g.offerOption(o, () => done('The book snaps shut.')), leave(g, 'Leave it', 'Close the book and step away')];
          else {
            const read = () => {
              if (hasTag(g, 'occult')) { g.grantLevels(LARGE_XP_LEVELS); done(`Forbidden knowledge: +${lvText(LARGE_XP_LEVELS)}`); return; }
              const hurt = g.party.units.filter(u => u.hp > 1), u = hurt[Math.floor(g.rng() * hurt.length)];
              if (u && !g.godMode) { u.hp = 1; u.flash = 0.6; g.fx.ring(u.x, u.y, 1.4, g.party.hurtColor, 0.6); }
              done(u ? `The eye fixes on ${u.name}. ${u.name} is left at 1 HP.` : 'The eye blinks, and looks away.');
            };
            options = [option('Read it', 'The eye is watching.', read), leave(g, 'Leave it', 'Close the book and step away')];
          }
          g.showPrompt({ title: 'Necronomicon', subtitle: 'An enormous book. The eye on its cover follows you.', options });
        },
      });
    },
  },

  /** A bomb on a countdown. A Demolitionist can disarm it for a reward; otherwise it hurts everyone (never lethal). */
  timeBomb: {
    name: 'Time Bomb',
    run({ g }, cfg) {
      const m = bombModel();
      let left = cfg.seconds ?? BOMB.seconds;
      g.hud.toast('A time bomb!');
      g.fixtures.add({
        name: 'Time Bomb', ...spotNear(g), model: m.root, leavesOnWave: true, labelHeight: 2.1, labelClass: 'bomb',
        label: () => `${Math.ceil(left)}`,
        update(f, dt) {
          left -= dt;
          if (left > 0) return;
          // Boom: every unit loses a share of its max HP, but never its last point.
          g.fixtures.remove(f, false);
          g.fx.flashDisc(f.x, f.y, 4, g.combat.colors.burn, 0.5);
          g.fx.ring(f.x, f.y, 6, g.combat.colors.burn, 0.6, 0.3);
          if (!g.godMode) for (const u of g.party.units) {
            u.hp = Math.max(Math.min(u.hp, 1), u.hp - u.maxHp * (cfg.damage ?? BOMB.damage));
            u.flash = 0.4;
          }
          g.hud.toast('BOOM! The whole party is hurt');
        },
        animate(f, t) {
          const fast = left < 5 ? 8 : 3;
          m.light.visible = Math.sin(t * fast * Math.PI) > 0;
          m.spark.scale.setScalar(0.7 + Math.random() * 0.6);
        },
        onTouch(f) {
          if (!hasTag(g, 'demolitionist')) { g.hud.toast('Only a Demolitionist knows how to disarm this!'); return; }
          g.fixtures.remove(f);
          const line = giveTagged(g, 'demolitionist');
          if (!line) g.grantLevels(LARGE_XP_LEVELS);
          g.hud.toast(`Bomb disarmed! ${line ?? `+${lvText(LARGE_XP_LEVELS)}`}`);
        },
      });
    },
  },

  /** With an Arcane unit in the party, touching it gives +50% XP for the next wave. */
  crystalBall: {
    name: 'Crystal Ball',
    run({ g, mode }, cfg) {
      const m = crystalBallModel(), bonus = cfg.xpGain ?? CRYSTAL_BALL.xpGain;
      g.fixtures.add({
        name: 'Crystal Ball', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 1.6, label: 'Crystal Ball',
        animate(f, t) { m.mist.rotation.set(t * 0.9, t * 1.3, 0); m.mist.scale.setScalar(1 + Math.sin(t * 2) * 0.15); },
        onTouch(f) {
          if (!hasTag(g, 'arcane')) { g.hud.toast('The mists stay clouded. Perhaps an Arcane unit could read them.'); return; }
          g.fixtures.remove(f);
          const buff = { key: 'event:crystalBall', stat: 'xpGain', value: bonus };
          if (mode?.queueWaveBuff) { mode.queueWaveBuff(buff); g.hud.toast(`The future looks bright: +${Math.round(bonus * 100)}% XP next wave`); }
          else { g.addPartyBuff({ ...buff, duration: 60 }); g.hud.toast(`+${Math.round(bonus * 100)}% XP for 60s`); }
        },
      });
    },
  },

  /** Gold coins rain down all over the screen for a few seconds. */
  midasRain: {
    name: "Reigning Midas' Rain",
    run({ g }, cfg) {
      const total = cfg.coins ?? MIDAS.coins, seconds = cfg.seconds ?? MIDAS.seconds, value = cfg.coinValue ?? MIDAS.coinValue;
      let made = 0, time = 0;
      g.hud.toast("Reigning Midas' Rain!");
      g.fixtures.add({
        name: "Midas' Rain", x: g.party.x, y: g.party.y, holdsReady: true,
        update(f, dt) {
          time += dt;
          const want = Math.min(total, Math.round(total * time / seconds));
          // Anywhere on screen: a rectangle on the ground around the party, turned with the camera.
          const { w, h } = g.viewSize(), depth = h / Math.sin(g.pitch);
          const rx = Math.cos(g.yaw), ry = -Math.sin(g.yaw), ax = -Math.sin(g.yaw), ay = -Math.cos(g.yaw);
          for (; made < want; made++) {
            for (let tries = 0; tries < 4; tries++) {
              const u = (g.rng() - 0.5) * w * 0.92, v = (g.rng() - 0.5) * depth * 0.92;
              const x = g.party.x + rx * u + ax * v, y = g.party.y + ry * u + ay * v;
              if (!g.map.isSolidAt(x, y)) { g.coins.drop(x, y, value, { fall: 4 + g.rng() * 3 }); break; }
            }
          }
          if (made >= total) g.fixtures.remove(f, false);
        },
      });
    },
  },

  /**
   * A wormhole. With no Interdimensional unit, it offers any one of them (if there's room); with
   * some, it can send one home for at least its level + 2 levels of XP.
   */
  wormhole: {
    name: 'Wormhole',
    run({ g }) {
      const m = wormholeModel();
      g.hud.toast('A wormhole opens...');
      g.fixtures.add({
        name: 'Wormhole', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 2.1, label: 'Wormhole',
        animate(f, t) {
          m.r1.rotation.set(t * 1.3, t * 0.7, 0); m.r2.rotation.set(-t * 0.9, 0, t * 1.6);
          m.core.scale.setScalar(1 + Math.sin(t * 4) * 0.06);
        },
        onTouch(f) {
          const p = g.party, done = line => { g.fixtures.remove(f); g.resume(); g.hud.toast(line); };
          const ids = p.units.filter(u => u.hasTag('interdimensional'));
          if (ids.length) {
            const options = ids.map(u => {
              const levels = Math.max(LARGE_XP_LEVELS, u.level + 2);
              const last = p.units.length === 1;
              return option(`Send ${esc(u.name)} home`, last ? 'Your last unit can\'t leave' : `They leave the party (you can recruit them again later). +${lvText(levels)}.`, () => {
                if (last) return;
                p.removeUnit(u);
                g.grantLevels(levels);
                done(`${u.name} goes home. +${lvText(levels)}`);
              });
            });
            options.push(leave(g, 'Keep everyone', 'The wormhole stays open until the next wave'));
            g.showPrompt({ title: 'Wormhole', subtitle: 'It looks like the way home for someone in your party.', options });
            return;
          }
          if (p.full) { g.hud.toast('The wormhole flickers. Nothing comes through while your party is full.'); return; }
          const options = unitsWith(g, 'interdimensional').map(def => g.offerOption({ type: 'recruit', def, key: def.id }, () => done(`${def.name} steps through the wormhole`)));
          if (!options.length) { g.hud.toast('The wormhole flickers. Nothing comes through.'); return; }
          options.push(leave(g, 'Leave it', 'The wormhole stays open until the next wave'));
          g.showPrompt({ title: 'Wormhole', subtitle: 'Something on the other side wants to come through. Choose who.', options });
        },
      });
    },
  },
  /** Heals everyone to full; with a Healing unit, a medic also offers to join (a Healing card). */
  fieldHospital: {
    name: 'Field Hospital',
    run({ g }) {
      const m = tentModel();
      g.hud.toast('A field hospital is set up nearby');
      g.fixtures.add({
        name: 'Field Hospital', ...spotNear(g), model: m, holdsReady: true, leavesOnWave: true, labelHeight: 1.9, label: 'Field Hospital',
        onTouch(f) {
          for (const u of g.party.units) mend(g, u, 1);
          g.fixtures.remove(f);
          const o = hasTag(g, 'healing') && takeOffer(g, 'healing');
          if (!o) { g.hud.toast('The party is patched up to full HP'); return; }
          g.showPrompt({
            title: 'Field Hospital', subtitle: 'The party is patched up to full HP. One of the medics would like to sign on.',
            options: [g.offerOption(o, () => { g.resume(); g.hud.toast('A medic joins up'); }), leave(g, 'No thanks')],
          });
        },
      });
    },
  },

  /**
   * A dying campfire. A Blazing unit relights it: it then heals the party while they stay near it
   * (until the next wave), and offers a Blazing card. Without one, the embers give a small heal and go out.
   */
  campfire: {
    name: 'Dying Campfire',
    run({ g }, cfg) {
      const m = campfireModel(), c = { ...CAMPFIRE, ...cfg };
      let lit = false;
      g.fixtures.add({
        name: 'Dying Campfire', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 1.4,
        label: () => (lit ? 'Campfire' : 'Dying Campfire'),
        update(f, dt) {
          if (!lit) return;
          for (const u of g.party.units) if ((u.x - f.x) ** 2 + (u.y - f.y) ** 2 < c.radius ** 2) mend(g, u, c.healPerSecond * dt, true);
        },
        animate(f, t) {
          m.flame.visible = lit; m.glowRing.visible = lit;
          m.flame.scale.set(1 + Math.sin(t * 9) * 0.1, 1 + Math.sin(t * 13) * 0.18, 1 + Math.cos(t * 11) * 0.1);
          m.ember.scale.setScalar(lit ? 1.3 : 0.8 + Math.sin(t * 2) * 0.15);
        },
        onTouch(f) {
          if (lit) return;
          if (!hasTag(g, 'blazing')) {
            for (const u of g.party.units) mend(g, u, c.embersHeal);
            g.fixtures.remove(f);
            g.hud.toast('You warm your hands on the last embers. They go out.');
            return;
          }
          lit = true;
          g.fx.ring(f.x, f.y, 1.6, g.combat.colors.burn, 0.5);
          f.holdsReady = false;
          const o = takeOffer(g, 'blazing');
          if (!o) { g.hud.toast('The fire roars back to life. Rest near it to heal.'); return; }
          g.showPrompt({
            title: 'Campfire', subtitle: 'The fire roars back to life: rest near it to heal until the next wave. Someone wanders over to the warmth.',
            options: [g.offerOption(o, () => g.resume()), leave(g, 'Enjoy the fire')],
          });
        },
      });
    },
  },

  /** A Frigid unit frozen in a block of ice. A Frigid or Blazing unit can melt it free to recruit. */
  frozenRecruit: {
    name: 'Frozen Recruit',
    available: g => !g.party.full && frozenPool(g).length > 0,
    run({ g }) {
      const pool = frozenPool(g);
      if (!pool.length) return;
      const def = pool[Math.floor(g.rng() * pool.length)], m = iceModel(g, def);
      g.hud.toast('Someone is frozen in the ice...');
      g.fixtures.add({
        name: `Frozen ${def.name}`, ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 2.4, label: `Frozen ${esc(def.name)}`,
        update() { m.person?.update(0, 0, 0); },
        onTouch(f) {
          const melter = g.party.units.find(u => u.hasTag('frigid') || u.hasTag('blazing'));
          if (!melter) { g.hud.toast('The ice is too thick. A Frigid or Blazing unit could melt it.'); return; }
          // Recruited some other way since it appeared: melting it trains the one you have instead.
          const have = g.party.units.find(u => u.def.id === def.id);
          if (have) {
            g.fixtures.remove(f);
            if (have.level < MAX_LEVEL - 1 && g.rules.levelUps !== 'recruitsOnly') { g.party.levelUp(have); g.hud.toast(`The ice melts. ${have.name} learns from their own reflection: level ${have.level}`); }
            else g.hud.toast('The ice melts into a puddle. Nobody was in there after all.');
            return;
          }
          if (g.party.full) { g.hud.toast('No room in the party for them'); return; }
          g.showPrompt({
            title: `Frozen ${def.name}`, subtitle: `${esc(melter.name)} can melt the ice. They look grateful already.`,
            options: [
              g.offerOption({ type: 'recruit', def, key: def.id }, () => { g.fixtures.remove(f); g.resume(); g.hud.toast(`${def.name} thaws out and joins the party`); }),
              leave(g, 'Leave them frozen', 'They stay until the next wave'),
            ],
          });
        },
      });
    },
  },

  /**
   * A dead generator. A Discharging unit jump-starts it: choose +attack speed next wave or a
   * Discharging card. Anyone else touching it gets shocked (never lethal).
   */
  generator: {
    name: 'Dead Generator',
    run({ g, mode }, cfg) {
      const m = generatorModel(), c = { ...GENERATOR, ...cfg };
      g.fixtures.add({
        name: 'Dead Generator', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 1.7, label: 'Dead Generator',
        animate(f, t) { m.light.visible = Math.sin(t * 2.5) > 0.6; },
        onTouch(f, toucher) {
          if (!hasTag(g, 'discharging')) {
            const dmg = Math.min(toucher.maxHp * c.shock, toucher.hp - 1);
            if (dmg > 0 && !g.godMode) { toucher.hp -= dmg; toucher.flash = 0.4; }
            g.fx.lightning(f.x, f.y, toucher.x, toucher.y, g.combat.colors.lightning);
            g.hud.toast(`${toucher.name} gets a nasty shock`);
            return;
          }
          const done = line => { g.fixtures.remove(f); g.resume(); g.fx.ring(f.x, f.y, 2, g.combat.colors.lightning, 0.5); if (line) g.hud.toast(line); };
          const pct = Math.round(c.attackSpeed * 100);
          const options = [option('Power up the party', `+${pct}% attack speed ${mode?.queueWaveBuff ? 'next wave' : 'for 60s'}`, () => {
            const buff = { key: 'event:generator', stat: 'attackSpeed', value: c.attackSpeed };
            if (mode?.queueWaveBuff) mode.queueWaveBuff(buff); else g.addPartyBuff({ ...buff, duration: 60 });
            done(`The generator hums: +${pct}% attack speed`);
          })];
          const o = takeOffer(g, 'discharging');
          if (o) options.push(g.offerOption(o, () => done('')));
          options.push(leave(g, 'Leave it'));
          g.showPrompt({ title: 'Dead Generator', subtitle: 'It sputters back to life. Where should the power go?', options });
        },
      });
    },
  },

  /** Tithe a share of run gold for a Divine card; a Divine party pays nothing and is cleansed. */
  shrine: {
    name: 'Roadside Shrine',
    available: g => !!takeOffer(g, 'divine'),
    run({ g }, cfg) {
      const m = shrineModel(), c = { ...SHRINE, ...cfg };
      g.fixtures.add({
        name: 'Roadside Shrine', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 2, label: 'Roadside Shrine',
        animate(f, t) { m.orb.position.y = 1.35 + Math.sin(t * 2) * 0.06; },
        onTouch(f) {
          const o = takeOffer(g, 'divine');
          if (!o) { g.hud.toast('The shrine is quiet'); return; }
          const blessed = hasTag(g, 'divine');
          if (blessed) for (const u of g.party.units) { u.cleanse(); g.fx.ring(u.x, u.y, 1, g.combat.colors.heal, 0.4); }
          const price = blessed ? 0 : Math.max(c.minimum, Math.floor(g.runGold * c.tithe));
          const opt = g.offerOption(o, () => {});
          g.showPrompt({
            title: 'Roadside Shrine',
            subtitle: blessed ? 'Your Divine company is welcome here. The party is cleansed, and no tithe is asked.' : `A tithe of ${Math.round(c.tithe * 100)}% of this run's gold is asked. You have <span class="gold-text">${Math.floor(g.runGold)} gold</span>.`,
            options: [{
              ...opt,
              html: opt.html.replace('</span></div>', ` · <span class="${g.runGold >= price ? 'gold-text' : 'shop-poor'}">${price ? `${price} gold` : 'free'}</span></span></div>`),
              onSelect: () => {
                if (g.runGold < price) { g.hud.toast('Not enough gold for the tithe'); return; }
                g.runGold -= price;
                const line = g.applyOffer(o);
                g.fixtures.remove(f); g.resume(); g.hud.toast(line);
              },
            }, leave(g, 'Leave it')],
          });
        },
      });
    },
  },

  /** A random party member gains a level: free with an Enchanting unit, for run gold otherwise. */
  anvil: {
    name: 'Enchanted Anvil',
    available: g => g.rules.levelUps !== 'recruitsOnly' && g.party.units.some(u => u.level < MAX_LEVEL),
    run({ g }, cfg) {
      const m = anvilModel(), price = cfg.price ?? ANVIL.price;
      g.fixtures.add({
        name: 'Enchanted Anvil', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 1.5, label: 'Enchanted Anvil',
        animate(f, t) { m.runes.rotation.y = t * 0.8; },
        onTouch(f) {
          if (!g.party.units.some(u => u.level < MAX_LEVEL)) { g.hud.toast('Everyone is already at their best'); return; }
          const forge = () => { const line = levelRandomUnit(g); g.fixtures.remove(f); g.resume(); g.hud.toast(`The anvil rings: ${line}`); };
          if (hasTag(g, 'enchanting')) { forge(); return; }
          const can = g.runGold >= price;
          g.showPrompt({
            title: 'Enchanted Anvil', subtitle: `The runes are dim. Without an Enchanting unit to wake them, it wants payment. You have <span class="gold-text">${Math.floor(g.runGold)} gold</span>.`,
            options: [option(`Pay <span class="${can ? 'gold-text' : 'shop-poor'}">${price} gold</span>`, 'A random unit in the party gains a level', () => {
              if (g.runGold < price) { g.hud.toast('Not enough gold'); return; }
              g.runGold -= price; forge();
            }), leave(g, 'Leave it')],
          });
        },
      });
    },
  },

  /**
   * Drink for a random result: a big heal, XP, or poison on the whole party (never lethal). A Poison
   * unit always gets a good result and a Poison card.
   */
  cauldron: {
    name: 'Bubbling Cauldron',
    run({ g }, cfg) {
      const m = cauldronModel(), c = { ...CAULDRON, ...cfg };
      g.fixtures.add({
        name: 'Bubbling Cauldron', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 1.6, label: 'Bubbling Cauldron',
        animate(f, t) { m.bubbles.forEach((b, i) => { const k = (t * 0.8 + i / m.bubbles.length) % 1; b.position.y = 0.62 + k * 0.35; b.scale.setScalar(1 - k * 0.7); }); },
        onTouch(f) {
          const expert = hasTag(g, 'poison');
          const drink = () => {
            g.fixtures.remove(f);
            const roll = Math.floor(g.rng() * (expert ? 2 : 3));
            let line;
            if (roll === 0) { for (const u of g.party.units) mend(g, u, 1); line = 'Delicious! The party is healed to full'; }
            else if (roll === 1) { g.grantLevels(c.levels); line = `Enlightening! +${lvText(c.levels)}`; }
            else {
              if (!g.godMode) for (const u of g.party.units) u.dots.push({ dps: u.maxHp * c.poison / c.poisonSeconds, remaining: c.poisonSeconds, tick: 0.5, nonlethal: true });
              line = 'Ugh. The whole party is poisoned';
            }
            const o = expert && takeOffer(g, 'poison');
            if (!o) { g.resume(); g.hud.toast(line); return; }
            g.showPrompt({ title: 'Bubbling Cauldron', subtitle: `${line}. Whoever brewed this wants to meet your poisoner.`, options: [g.offerOption(o, () => g.resume()), leave(g, 'No thanks')] });
          };
          g.showPrompt({
            title: 'Bubbling Cauldron',
            subtitle: expert ? 'Your Poison expert sniffs it and nods. It should be fine.' : 'It smells... interesting. It could heal you, teach you something, or poison everyone.',
            options: [option('Drink', '', drink), leave(g, 'Leave it')],
          });
        },
      });
    },
  },

  /** Usually gold and items. Sometimes a Mimic, which drops far more when killed. */
  treasureChest: {
    name: 'Treasure Chest',
    check(cfg, data, where) { return data.enemyById[cfg.mimic ?? CHEST.mimic] ? [] : [`${where}: treasureChest mimic enemy "${cfg.mimic ?? CHEST.mimic}" doesn't exist.`]; },
    run({ g }, cfg) {
      const m = chestModel(), c = { ...CHEST, ...cfg };
      g.fixtures.add({
        name: 'Treasure Chest', ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 1.3, label: 'Treasure Chest',
        onTouch(f) {
          g.fixtures.remove(f);
          if (g.rng() < c.mimicChance && g.data.enemyById[c.mimic]) {
            g.enemies.spawn(g.data.enemyById[c.mimic], f.x, f.y);
            g.fx.ring(f.x, f.y, 2, g.party.hurtColor, 0.5);
            g.hud.toast("It's a Mimic!");
            return;
          }
          scatter(g, f.x, f.y, c.coins, c.coinValue, c.items, 0.8, 2.2);
          g.hud.toast('Treasure!');
        },
      });
    },
  },

  /** An optional fight: plant the banner to summon a Champion (a tougher boss) for a big reward. */
  championBanner: {
    name: "Champion's Banner",
    check(cfg, data, where) { return data.enemyById[cfg.enemy ?? CHAMPION.enemy] ? [] : [`${where}: championBanner enemy "${cfg.enemy ?? CHAMPION.enemy}" doesn't exist.`]; },
    run({ g }, cfg) {
      const m = bannerModel(), c = { ...CHAMPION, ...cfg };
      g.fixtures.add({
        name: "Champion's Banner", ...spotNear(g), model: m.root, holdsReady: true, leavesOnWave: true, labelHeight: 2.6, label: "Champion's Banner",
        animate(f, t) { m.flag.rotation.y = Math.sin(t * 2.2) * 0.25; },
        onTouch(f) {
          const summon = () => {
            g.fixtures.remove(f); g.resume();
            const e = g.enemies.spawn(g.data.enemyById[c.enemy], f.x, f.y);
            e.hp *= c.hp; e.maxHp *= c.hp; e.damage *= c.damage;
            e.onKilled = () => {
              g.grantLevels(c.levels);
              scatter(g, e.x, e.y, c.coins, c.coinValue, c.items, 0.5, 2);
              g.hud.toast(`The Champion falls! +${lvText(c.levels)}`);
            };
            g.fixtures.add({ name: 'Champion', x: e.x, y: e.y, labelHeight: 3, label: 'Champion', update(lf) { if (e.dead) g.fixtures.remove(lf, false); else { lf.x = e.x; lf.y = e.y; } } });
            g.fx.ring(f.x, f.y, 2.5, g.party.hurtColor, 0.6);
            g.hud.toast('A Champion answers the challenge!');
          };
          g.showPrompt({
            title: "Champion's Banner",
            subtitle: `Plant it to challenge a Champion: a much tougher foe. Beat it for ${lvText(c.levels)} and a pile of gold and items.`,
            options: [option('Plant the banner', 'The fight starts right here', summon), leave(g, 'Leave it')],
          });
        },
      });
    },
  },
};
