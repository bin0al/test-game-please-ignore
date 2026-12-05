// Paralyzer (Frigid, Poison): darts that freeze enemies in place.
import { ok, person, part, robe, brimHat, cone, capsule } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'paralyzer', name: 'Paralyzer', tags: ['frigid', 'poison'],
  description: 'Spends an alarming amount of time testing poison on rats. Probably not in a great place mentally, but nobody is brave enough to ask.',
  ability: 'Throws poisoned darts that stop enemies from moving for a while and chill them. Bosses shrug it off quickly.',
  hp: 9, cooldown: 2.2,
  model(g) {
    const coat = ok(260, 0.1, 0.16);
    const p = person({ skin: ok(60, 0.08, 0.82), torso: coat, arms: coat, legs: coat, hands: ok(30, 0.3, 0.25) }, shadow(g));
    robe(p, coat, { length: 0.55 });
    brimHat(p, ok(260, 0.08, 0.12), { brim: 0.3, height: 0.14 });
    p.attach.head.add(part(cone(0.07, 0.26, 6), ok(70, 0.15, 0.82), [0, -0.04, 0.24], [Math.PI / 2, 0, 0]));
    const rat = part(capsule(0.045, 0.1), ok(0, 0, 0.5), [0.2, 0.26, -0.02], [0, 0, Math.PI / 2]);
    p.attach.torso.add(rat);
    p.attach.torso.add(part(cone(0.008, 0.14, 4), ok(0, 0.4, 0.75), [0.08, 0.24, -0.06], [0, 0, Math.PI / 2 + 0.4]));
    return p;
  },
  attack(u, k) {
    const range = u.range(7);
    const target = k.nearest(u.x, u.y, range, e => e.paralyzed <= 0) ?? k.nearest(u.x, u.y, range);
    if (!target) return false;
    u.face(target.x, target.y);
    k.projectile({
      x: u.x, y: u.y, angle: Math.atan2(target.y - u.y, target.x - u.x), speed: 13, life: 1, shape: 'dart', color: ok(100, 0.5, 0.7),
      onHit(p, e) {
        k.hit(e, u.dmg(1.5), u.src);
        if (e.dead) return;
        k.paralyze(e, 3);
        k.chill(e, 3);
        k.applyDot(e, 'poison', u.dmg(0.6), 4, u.src);
      },
    });
    return true;
  },
};
