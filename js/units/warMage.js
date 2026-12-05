// War Mage (Arcane, Demolitionist): huge magical explosions on crowds.
import { ok, person, part, robe, sphere, box, staff, cone, glow } from './kit.js';
import { shadow, color } from './common.js';

export default {
  id: 'warMage', name: 'War Mage', tags: ['arcane', 'demolitionist'],
  description: 'Seems bored until he\'s surrounded. Watches nuclear detonation test footage several times a week; Both his friends and his enemies are concerned.',
  ability: 'Targets dense groups of enemies with huge magical explosions.',
  hp: 12, defense: 0.5, cooldown: 5,
  model(g) {
    const steel = ok(240, 0.06, 0.55), red = ok(20, 0.6, 0.38);
    const p = person({ skin: ok(45, 0.25, 0.68), torso: steel, arms: red, legs: red }, shadow(g));
    robe(p, red, { length: 0.45, trim: steel });
    p.attach.head.add(part(sphere(0.19, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), steel, [0, 0.01, 0]));
    p.attach.head.add(part(cone(0.05, 0.22, 6), red, [0, 0.27, -0.03]));
    for (const sx of [-1, 1]) p.attach.torso.add(part(box(0.16, 0.06, 0.2), steel, [sx * 0.2, 0.2, 0], [0, 0, sx * -0.35]));
    staff(p, ok(30, 0.2, 0.25), sphere(0.1, 8, 6), glow(ok(15, 0.75, 0.58)));
    return p;
  },
  attack(u, k) {
    const target = k.densest(u.x, u.y, u.range(9));
    if (!target) return false;
    u.face(target.x, target.y);
    const x = target.x, y = target.y, c = color(k, 'fx.arcane');
    k.g.fx.pulse(x, y, 2.4 * (1 + k.mods.area), c, 0.5);
    k.zone({ x, y, radius: 0.1, duration: 0.5, visual: false, onEnd: () => k.explode(x, y, 2.4, u.dmg(6), u.src, { color: c }) });
    return true;
  },
};
