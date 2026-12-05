// Firecaller (Blazing, Enchanting): sets allies' weapons on fire.
import { ok, person, part, robe, hood, box, glow } from './kit.js';
import { shadow, enchanter } from './common.js';

export default {
  id: 'firecaller', name: 'Firecaller', tags: ['blazing', 'enchanting'], support: true,
  description: 'Wants nothing more than to set swords on fire. There are certainly worse things to do with pyromania.',
  ability: "Enchants an ally's attacks to set enemies alight.",
  hp: 9, cooldown: 3,
  model(g) {
    const red = ok(30, 0.65, 0.42);
    const p = person({ skin: ok(45, 0.3, 0.68), torso: red, arms: red, legs: ok(30, 0.4, 0.3) }, shadow(g));
    robe(p, red, { length: 0.46, trim: ok(60, 0.7, 0.6) });
    hood(p, ok(30, 0.55, 0.36));
    const sword = part(box(0.04, 0.5, 0.06), ok(240, 0.05, 0.75), [0, 0.25, 0.05]);
    const fire = part(box(0.09, 0.42, 0.1), glow(ok(55, 0.85, 0.65), 0.7), [0, 0.28, 0.05]);
    p.attach.handR.add(sword, fire);
    p.fire = fire;
    return p;
  },
  animate(u) { u.model.fire.scale.set(1 + Math.sin(u.g.time * 17) * 0.15, 1 + Math.sin(u.g.time * 11) * 0.1, 1); },
  attack: enchanter('fire', u => u.power(1), 10, k => k.colors.burn),
};
