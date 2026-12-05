// Homeopath (Healing, Enchanting): a large heal that trickles in over 20 seconds.
import { ok, person, part, torus, cyl, sphere } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'homeopath', name: 'Homeopath', tags: ['healing', 'enchanting'], support: true,
  description: 'Believes in the power of highly diluted natural medicines. Claims of healing are not tested by the FDA.',
  ability: 'Gives a hurt ally a large heal that happens gradually over 20 seconds.',
  hp: 9, cooldown: 9,
  model(g) {
    const p = person({ skin: ok(50, 0.25, 0.75), torso: ok(130, 0.2, 0.5), arms: ok(130, 0.2, 0.5), legs: ok(60, 0.15, 0.6) }, shadow(g));
    for (const sx of [-1, 1]) p.attach.head.add(part(torus(0.045, 0.01, 4, 10), ok(30, 0.3, 0.3), [sx * 0.065, 0.03, 0.155]));
    p.attach.head.add(part(sphere(0.18, 10, 6), ok(40, 0.2, 0.75), [0, 0.06, -0.04], [0, 0, 0], [1, 0.75, 1]));
    p.attach.handR.add(part(cyl(0.035, 0.04, 0.1, 6), ok(30, 0.5, 0.35), [0, 0, 0]));
    p.attach.handR.add(part(cyl(0.015, 0.015, 0.06, 6), ok(0, 0, 0.9), [0, 0.07, 0]));
    p.attach.torso.add(part(sphere(0.05, 6, 4), ok(140, 0.5, 0.45), [0.08, 0.12, 0.14]));
    return p;
  },
  attack(u, k) {
    const target = k.g.party.mostHurt(a => !a.hots.length);
    if (!target) return false;
    u.face(target.x, target.y);
    const total = u.power(8);
    target.hots.push({ perSecond: total / 20, remaining: 20, source: u });
    k.g.fx.ring(target.x, target.y, 0.9, k.colors.heal, 0.6);
    return true;
  },
};
