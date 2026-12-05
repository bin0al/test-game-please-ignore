// Boltcaller (Discharging, Enchanting): wires everyone's weapons to chain lightning.
import { ok, person, part, torus, cyl, box } from './kit.js';
import { shadow, enchanter } from './common.js';

export default {
  id: 'boltcaller', name: 'Boltcaller', tags: ['discharging', 'enchanting'], support: true,
  description: 'Can usually be seen attaching wires to various weapons in erratic, nonsensical ways. Somehow, this still works to devastating effect.',
  ability: "Enchants an ally's attacks to chain between enemies. Chained hits carry the ally's other enchantments.",
  hp: 9, cooldown: 3,
  model(g) {
    const overall = ok(225, 0.25, 0.42);
    const p = person({ skin: ok(45, 0.3, 0.7), torso: overall, arms: overall, legs: overall, hands: ok(90, 0.75, 0.72) }, shadow(g));
    for (const sx of [-1, 1]) p.attach.head.add(part(cyl(0.045, 0.045, 0.04, 8), ok(30, 0.3, 0.3), [sx * 0.065, 0.06, 0.15], [Math.PI / 2, 0, 0]));
    p.attach.head.add(part(box(0.18, 0.03, 0.02), ok(30, 0.3, 0.3), [0, 0.06, 0.17]));
    for (const [c, r, y] of [[ok(90, 0.75, 0.7), 0.14, 0.02], [ok(25, 0.7, 0.5), 0.11, 0.12], [ok(265, 0.4, 0.7), 0.09, -0.08]])
      p.attach.back.add(part(torus(r, 0.014, 4, 12), c, [0, y, -0.04], [0.3, 0.4, 0]));
    p.attach.handR.add(part(box(0.04, 0.22, 0.04), ok(240, 0.05, 0.6), [0, 0.06, 0.04]));
    return p;
  },
  attack: enchanter('bolt', u => u.power(0.5), 10, k => k.colors.lightning),
};
