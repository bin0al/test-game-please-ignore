// Frostcaller (Frigid, Enchanting): over-chilled steel.
import { ok, person, part, robe, cone, box, glow } from './kit.js';
import { shadow, enchanter } from './common.js';

export default {
  id: 'frostcaller', name: 'Frostcaller', tags: ['frigid', 'enchanting'], support: true,
  description: 'Not happy until all nearby steel is emitting vapor from being overcooled. Always tries talking people into sticking their tongues to their swords.',
  ability: "Enchants an ally's attacks to chill enemies.",
  hp: 9, cooldown: 3,
  model(g) {
    const pale = ok(210, 0.35, 0.78);
    const p = person({ skin: ok(50, 0.2, 0.75), torso: pale, arms: pale, legs: ok(215, 0.3, 0.55) }, shadow(g));
    robe(p, pale, { length: 0.5, trim: ok(0, 0, 0.95) });
    p.attach.head.add(part(cone(0.13, 0.28, 8), ok(0, 0, 0.95), [0, -0.18, 0.07], [Math.PI + 0.2, 0, 0]));
    p.attach.head.add(part(cone(0.19, 0.18, 8), ok(215, 0.3, 0.6), [0, 0.15, 0]));
    p.attach.handR.add(part(box(0.04, 0.5, 0.06), ok(215, 0.25, 0.85), [0, 0.25, 0.05]));
    p.attach.handR.add(part(box(0.09, 0.44, 0.1), glow(ok(215, 0.5, 0.9), 0.45), [0, 0.27, 0.05]));
    return p;
  },
  attack: enchanter('frost', () => 1, 10, k => k.colors.chill),
};
