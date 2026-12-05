// White Mage (Healing, Interdimensional): the classic hooded healer.
import { ok, person, part, robe, cone, sphere, cyl, staff, glow } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'whiteMage', name: 'White Mage', tags: ['healing', 'interdimensional'], support: true,
  description: 'A dedicated healer. Keeps adding "aga" to the end of random words for some reason.',
  ability: 'Heals a hurt ally and clears their negative effects.',
  hp: 9, cooldown: 3.5,
  model(g) {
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
    return p;
  },
  attack(u, k) {
    const needs = a => a.hp < a.maxHp - 0.01 || a.dots.length || a.buffs.some(b => b.debuff);
    const target = k.g.party.mostHurt(needs) ?? k.g.party.units.find(needs);
    if (!target) return false;
    u.face(target.x, target.y);
    target.cleanse();
    k.heal(target, u.power(2.5), { source: u });
    k.g.fx.skyBeam(target.x, target.y, 0.3, k.colors.heal, 0.3);
    return true;
  },
};
