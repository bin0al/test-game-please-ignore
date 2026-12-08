// White Mage (Healing, Interdimensional): the classic hooded healer.
// Capstones: Reflect (also shields units; a shield chills and repays the next hit) and Curaga (heals
// and cleanses the whole party for half as much).
import { ok, person, part, robe, cone, sphere, cyl, staff, glow, haze, oct } from './kit.js';
import { shadow } from './common.js';

const HEAL = 2.5;
// Reflect: one shield cast every `every` seconds (divided by attack speed) on a random unshielded
// unit, herself included. A shield adds `defense` and lasts until its holder is hit: then the
// attacker is chilled and takes the hit's damage (before defense) back, and the shield breaks.
const REFLECT = { every: 1, defense: 1, chillSeconds: 2.5 };
// Curaga: every unit is healed for half the normal amount, scaled by Arcane's damage synergy too.
const CURAGA = { share: 0.5 };

const needs = a => a.hp < a.maxHp - 0.01 || a.dots.length || a.buffs.some(b => b.debuff);

/** The shield's bubble on a protected unit. */
const bubble = () => haze(sphere(0.55, 12, 8), ok(200, 0.4, 0.85), 0.16, [0, 0.7, 0], [0, 0, 0], [1, 1.25, 1]);

function shield(u, k) {
  const choices = k.g.party.units.filter(a => !a.buffs.some(b => b.key === 'reflect'));
  if (!choices.length) return;
  const a = choices[Math.floor(k.g.rng() * choices.length)];
  k.buff(a, {
    key: 'reflect', stat: 'defense', value: REFLECT.defense, duration: Infinity, source: u, visual: bubble, silent: true,
    onHurt(unit, hit, enemy, k2, b) {
      unit.buffs = unit.buffs.filter(x => x !== b);
      unit.statsChanged();
      k2.g.fx.ring(unit.x, unit.y, 0.9, ok(200, 0.4, 0.85), 0.3);
      if (!enemy || enemy.dead || !enemy.def) return;
      k2.g.fx.beam(unit.x, unit.y, enemy.x, enemy.y, 0.08, ok(200, 0.4, 0.85), 0.2);
      k2.chill(enemy, REFLECT.chillSeconds, u);
      k2.hit(enemy, hit, u.src);
    },
  });
  k.g.fx.ring(a.x, a.y, 0.8, ok(200, 0.4, 0.85), 0.35);
}

export default {
  id: 'whiteMage', name: 'White Mage', tags: ['healing', 'interdimensional'], support: true,
  description: 'A dedicated healer. Keeps adding "aga" to the end of random words for some reason.',
  ability: 'Heals a hurt ally and clears their negative effects.',
  hp: 9, cooldown: 3.5,
  model(g, unit) {
    const cap = unit?.capstone?.id;
    const white = ok(80, 0.05, 0.93), red = ok(25, 0.7, 0.5);
    const p = person({ skin: ok(0, 0, 0.1), torso: white, arms: white, legs: white, hands: ok(50, 0.25, 0.75) }, shadow(g));
    robe(p, white, { length: 0.52, width: 0.32 });
    // Red triangle trim around the hem and sleeves.
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      p.body.add(part(cone(0.045, 0.09, 3), red, [Math.sin(a) * 0.31, 0.12, Math.cos(a) * 0.31], [0, a, 0]));
    }
    // Pointed hood with red trim, face in shadow, two bright eyes.
    p.attach.head.add(part(sphere(0.21, 10, 8), white, [0, 0.01, -0.03], [0, 0, 0], [1, 1.05, 1.05]));
    p.attach.head.add(part(cone(0.13, 0.3, 8), white, [0, 0.26, -0.06], [-0.35, 0, 0]));
    p.attach.head.add(part(cyl(0.165, 0.165, 0.035, 12), red, [0, 0.0, 0.07], [Math.PI / 2 - 0.15, 0, 0], [1, 1, 1.1]));
    p.attach.head.add(part(sphere(0.15, 10, 8), ok(0, 0, 0.06), [0, -0.01, 0.07], [0, 0, 0], [0.95, 0.95, 0.5]));
    for (const sx of [-1, 1]) p.attach.head.add(part(sphere(0.022, 6, 4), glow(ok(90, 0.6, 0.85)), [sx * 0.055, 0.01, 0.15]));
    staff(p, ok(40, 0.25, 0.55), cone(0.05, 0.14, 6), glow(ok(150, 0.4, 0.85)));
    if (cap === 'reflect') p.body.add(haze(sphere(0.6, 14, 10), ok(200, 0.4, 0.85), 0.1, [0, 0.72, 0], [0, 0, 0], [1, 1.2, 1]));
    if (cap === 'curaga') {
      // Faint white sparkles (they twinkle in the capstone's animate).
      p.sparkles = [];
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        const s = part(oct(0.03), glow(ok(90, 0.05, 0.97), 0.9), [Math.cos(a) * 0.36, 0.25 + (i % 4) * 0.3, Math.sin(a) * 0.36]);
        p.sparkles.push(s); p.body.add(s);
      }
    }
    return p;
  },
  attack(u, k) {
    const target = k.g.party.mostHurt(needs) ?? k.g.party.units.find(needs);
    if (!target) return false;
    u.face(target.x, target.y);
    target.cleanse();
    k.heal(target, u.power(HEAL), { source: u });
    k.g.fx.skyBeam(target.x, target.y, 0.3, k.colors.heal, 0.3);
    return true;
  },
  capstones: [
    {
      id: 'reflect', name: 'Reflect', addTags: ['frigid'],
      summary: 'Contrary to popular belief, the White Mage has more than just healing spells. 3 of them, in fact! This is the good one.',
      ability: 'Heals a hurt ally and clears their negative effects. Also shields units: a shield adds 1 defense, and the next enemy to hit them is chilled and takes that damage back.',
      update(u, k, dt) {
        u.state.shieldTimer = (u.state.shieldTimer ?? 0) - dt;
        if (u.state.shieldTimer > 0) return;
        u.state.shieldTimer = u.cooldown(REFLECT.every);
        shield(u, k);
      },
    },
    {
      id: 'curaga', name: 'Curaga', addTags: ['arcane'],
      summary: 'After walking in circles for 17 hours and fighting 10,582 wolves, the White Mage can finally afford a worthwhile healing spell!',
      ability: 'Heals every unit for half as much and clears their negative effects. Arcane synergies make it stronger too.',
      attack(u, k) {
        const units = k.g.party.units;
        if (!units.some(needs)) return false;
        const amount = u.power(HEAL) * CURAGA.share * (1 + k.mods.arcaneDamage);
        for (const a of units) {
          a.cleanse();
          k.heal(a, amount, { source: u, silent: true });
          k.g.fx.skyBeam(a.x, a.y, 0.2, k.colors.heal, 0.3);
        }
        return true;
      },
      animate(u) {
        const t = u.g.time;
        u.model.sparkles.forEach((s, i) => s.scale.setScalar(Math.max(0.05, Math.sin(t * 2.5 + i * 1.9)) * 1.1));
      },
    },
  ],
};
