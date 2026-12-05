// Kabbalist (Occult, Enchanting): blesses allies' hits with unpredictable extra damage.
import { ok, person, part, robe, cyl, cone, staff, sphere, glow } from './kit.js';
import { shadow, enchanter, color } from './common.js';

export default {
  id: 'kabbalist', name: 'Kabbalist', tags: ['occult', 'enchanting'], support: true,
  description: "Well-read on several ancient sources of wisdom. Makes others uncomfortable by implying they'll all merge into one being someday.",
  ability: "Enchants an ally's attacks to deal a random amount of extra damage.",
  hp: 8, cooldown: 3,
  model(g) {
    const p = person({ skin: ok(50, 0.25, 0.72), torso: ok(250, 0.15, 0.14), arms: ok(250, 0.15, 0.14), legs: ok(250, 0.1, 0.12) }, shadow(g));
    robe(p, ok(250, 0.15, 0.15), { length: 0.52 });
    p.attach.head.add(part(cyl(0.25, 0.25, 0.03, 12), ok(250, 0.1, 0.12), [0, 0.11, 0]));
    p.attach.head.add(part(cyl(0.14, 0.15, 0.2, 10), ok(250, 0.1, 0.12), [0, 0.22, 0]));
    p.attach.head.add(part(cone(0.12, 0.22, 8), ok(0, 0, 0.92), [0, -0.16, 0.08], [Math.PI, 0, 0]));
    staff(p, ok(40, 0.3, 0.35), sphere(0.07, 8, 6), glow(ok(260, 0.4, 0.85)));
    return p;
  },
  attack: enchanter('kabbalist', u => ({ min: u.power(0.5), max: u.power(2.5) }), 10, k => color(k, 'fx.arcane')),
};
