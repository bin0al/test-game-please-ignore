// Neoplatonist (Occult, Divine): a beam of light that refracts into colors.
import { ok, person, part, robe, sphere, tet, glow } from './kit.js';
import { shadow } from './common.js';

// White splits into a pair of opposing hues; each of those splits into the hues on either side.
const FIRST_HUE = 40, SPREAD = 45;

export default {
  id: 'neoplatonist', name: 'Neoplatonist', tags: ['occult', 'divine'],
  description: "Constantly using metaphors based on light. Still can't achieve henosis; tries not to think about it too much.",
  ability: 'Fires a beam of light that splits and refracts through enemies.',
  hp: 9, cooldown: 2.6,
  model(g) {
    const p = person({ skin: ok(55, 0.3, 0.74), torso: ok(85, 0.06, 0.92), arms: ok(55, 0.3, 0.74), legs: ok(85, 0.06, 0.9) }, shadow(g));
    robe(p, ok(85, 0.06, 0.92), { length: 0.48, trim: ok(80, 0.55, 0.68) });
    p.attach.head.add(part(sphere(0.18, 10, 6), ok(60, 0.15, 0.85), [0, 0.04, -0.03], [0, 0, 0], [1, 0.8, 1]));
    p.attach.handR.add(part(tet(0.1), glow(ok(90, 0.1, 0.95), 0.85), [0, 0.05, 0.05]));
    const sun = part(sphere(0.08, 8, 6), glow(ok(90, 0.5, 0.9)), [0, 0.42, 0]);
    p.attach.head.add(sun);
    return p;
  },
  attack(u, k) {
    const target = k.nearest(u.x, u.y, u.range(8));
    if (!target) return false;
    u.face(target.x, target.y);
    const visited = new Set([target]);
    k.g.fx.beam(u.x, u.y, target.x, target.y, 0.16, ok(90, 0.05, 0.97), 0.3);
    k.hit(target, u.dmg(2.5), u.src);
    const refract = (from, hues, depth) => {
      const next = k.nearestN(from.x, from.y, 4.5, 2, e => !visited.has(e));
      next.forEach((e, i) => {
        visited.add(e);
        const hue = hues[i];
        k.g.fx.beam(from.x, from.y, e.x, e.y, 0.12 - depth * 0.03, ok(hue, 0.75, 0.68), 0.3);
        k.hit(e, u.dmg(2.5 * (depth === 1 ? 0.7 : 0.5)), u.src);
        if (depth < 2) refract(e, [hue - SPREAD, hue + SPREAD], depth + 1);
      });
    };
    refract(target, [FIRST_HUE, FIRST_HUE + 180], 1);
    return true;
  },
};
