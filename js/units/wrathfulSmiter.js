// Wrathful Smiter (Discharging, Divine): prays; enemies get struck by chaining light.
import { ok, person, part, robe, hood, cyl, glow } from './kit.js';
import { shadow, color } from './common.js';

export default {
  id: 'wrathfulSmiter', name: 'Wrathful Smiter', tags: ['discharging', 'divine'],
  description: "Usually seen praying. His enemies seem to drop dead, but nobody is quite sure if it's related.",
  ability: 'Calls down a beam of light on a random enemy, which chains between enemies.',
  hp: 11, cooldown: 2.2, castPose: false,
  model(g) {
    const brown = ok(50, 0.3, 0.33);
    const p = person({ skin: ok(45, 0.3, 0.65), torso: brown, arms: brown, legs: brown }, shadow(g));
    robe(p, brown, { length: 0.55 });
    hood(p, ok(50, 0.3, 0.28));
    for (const sx of [-1, 1]) p.attach.head.add(part(cyl(0.02, 0.02, 0.01, 6), glow(ok(85, 0.7, 0.85)), [sx * 0.05, 0.02, 0.16], [Math.PI / 2, 0, 0]));
    p.body.add(part(cyl(0.16, 0.16, 0.03, 10), ok(70, 0.3, 0.6), [0, 0.52, 0]));
    p.pose = 'pray';
    return p;
  },
  attack(u, k) {
    const e = k.random(u.x, u.y, u.range(9));
    if (!e) return false;
    const holy = color(k, 'fx.holy');
    k.g.fx.skyBeam(e.x, e.y, 0.35, holy, 0.4);
    k.hit(e, u.dmg(3), u.src);
    k.chain(e, u.dmg(2), 3, 3.5, u.src, { color: holy });
    return true;
  },
};
