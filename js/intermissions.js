// Intermission events: what happens between waves (Waves mode picks one after each wave; see a
// level's `mode.intermissions`). Each event is { name, run({ g, mode }, cfg), optional
// available(g, cfg), check(cfg, data, where), wavesOnly }. `cfg` is the level's entry for it, so
// its keys can override the defaults below. run() returns true if it started a fight (an ambush).
//
// Many events place a fixture: something on the floor (a merchant, a tome, a bomb) the party
// uses by walking into it. Fixtures live in g.fixtures. A fixture that `holdsReady` keeps the
// "begin next wave" prompt from opening by itself until the party has touched it (or it is
// resolved), so nothing is skipped by accident. Fixtures with `leavesOnWave` go when a wave begins.
import * as THREE from 'three';
import { UNITS } from './units/index.js';
import { ok, part, glow, mat, person, robe, hood, eyes, box, cyl, sphere, torus, ico } from './units/kit.js';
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

  /** A wave began: merchants and the like pack up. */
  waveStarted() { for (const f of [...this.list]) if (f.leavesOnWave) this.remove(f); }

  update(dt) {
    const g = this.g, r2 = TOUCH_RANGE ** 2;
    for (const f of [...this.list]) {
      f.update?.(f, dt);
      if (f.dead || !f.onTouch) continue;
      const near = g.party.units.some(u => (u.x - f.x) ** 2 + (u.y - f.y) ** 2 < r2);
      if (!near) { f.armed = true; continue; }
      if (!f.armed) continue;
      f.armed = false; // walk away and back to use it again
      f.visited = true;
      f.onTouch(f);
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

// ---------- Events ----------

export const INTERMISSIONS = {
  rest: { name: 'Rest', run() {} },

  /** Gold and items scattered around the party. */
  lootPile: {
    name: 'Loot Pile',
    run({ g }, cfg) {
      const p = g.party;
      const ring = () => { const a = g.rng() * Math.PI * 2, r = 2 + g.rng() * 2.5; return [p.x + Math.cos(a) * r, p.y + Math.sin(a) * r]; };
      for (let i = 0; i < (cfg.coins ?? 8); i++) { const [x, y] = ring(); if (!g.map.isSolidAt(x, y)) g.coins.drop(x, y, cfg.coinValue ?? 3); }
      const items = g.data.drops.table.filter(t => t.pickup);
      for (let i = 0; i < (cfg.items ?? 1) && items.length; i++) {
        const [x, y] = ring(), t = items[Math.floor(g.rng() * items.length)];
        if (!g.map.isSolidAt(x, y)) g.drops.spawn(t.pickup, x, y);
      }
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
        name: 'Time Bomb', ...spotNear(g), model: m.root, holdsReady: true, labelHeight: 2.1, labelClass: 'bomb',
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
          if (!hasTag(g, 'demolitionist')) { f.visited = false; g.hud.toast('Only a Demolitionist knows how to disarm this!'); return; }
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
};
