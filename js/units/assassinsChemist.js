// Assassin's Chemist (Poison, Enchanting): poisons allies' weapons.
import { ok, person, part, robe, hood, sphere, box } from './kit.js';
import { shadow, enchanter } from './common.js';

export default {
  id: 'assassinsChemist', name: "Assassin's Chemist", tags: ['poison', 'enchanting'], support: true,
  description: 'Keeps offering poison to everyone around them. Somehow, those who politely decline end up finding their enemies affected by poison anyway.',
  ability: "Enchants an ally's attacks to poison enemies.",
  hp: 9, cooldown: 3,
  model(g) {
    const purple = ok(310, 0.3, 0.22);
    const p = person({ skin: ok(45, 0.25, 0.65), torso: purple, arms: purple, legs: ok(310, 0.2, 0.16) }, shadow(g));
    robe(p, purple, { length: 0.48 });
    hood(p, ok(310, 0.3, 0.2), { point: true });
    for (let i = 0; i < 5; i++) {
      const a = -0.9 + i * 0.45;
      p.body.add(part(sphere(0.035, 6, 4), ok(100 + i * 40, 0.6, 0.6), [Math.sin(a) * 0.17, 0.52, Math.cos(a) * 0.17]));
    }
    p.attach.handR.add(part(box(0.03, 0.2, 0.05), ok(240, 0.05, 0.75), [0, 0.1, 0.03]));
    return p;
  },
  attack: enchanter('poison', u => u.power(0.8), 10, k => k.colors.poison),
};
