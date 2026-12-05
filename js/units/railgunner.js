// Railgunner (Discharging, Ballistic): one huge piercing shot, then a long reload.
import { ok, person, part, box, torus, cyl, group, glow } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'railgunner', name: 'Railgunner', tags: ['discharging', 'ballistic'],
  description: 'Carries a giant rifle with magnetic coils along the side. When asked about how he powers it, he begins muttering about the casimir effect and corruption in academia.',
  ability: 'Fires a piercing shot that arcs energy from every enemy it passes through. Single-round magazine.',
  hp: 11, cooldown: 0.5, castPose: false,
  magazine: { size: 1, reloadSeconds: 3.5 },
  model(g) {
    const coat = ok(240, 0.08, 0.28);
    const p = person({ skin: ok(45, 0.25, 0.7), torso: coat, arms: coat, legs: ok(240, 0.08, 0.2) }, shadow(g));
    for (const sx of [-1, 1]) p.attach.head.add(part(cyl(0.04, 0.04, 0.04, 8), glow(ok(195, 0.6, 0.7), 1), [sx * 0.065, 0.04, 0.15], [Math.PI / 2, 0, 0]));
    p.attach.head.add(part(box(0.3, 0.03, 0.3), ok(240, 0.05, 0.2), [0, 0.04, 0], [0, 0, 0], [1.1, 1, 1.1]));
    const rifle = group(part(box(0.07, 0.09, 0.9), ok(240, 0.05, 0.3), [0, 0, 0.3]));
    for (let i = 0; i < 4; i++) rifle.add(part(torus(0.07, 0.016, 4, 10), glow(ok(195, 0.6, 0.65), 1), [0, 0, 0.12 + i * 0.16]));
    p.attach.handR.add(rifle);
    p.pose = 'aim';
    return p;
  },
  attack(u, k) {
    const range = u.range(12);
    const target = k.nearest(u.x, u.y, range);
    if (!target) return false;
    u.face(target.x, target.y);
    const angle = Math.atan2(target.y - u.y, target.x - u.x), len = range * 1.2;
    k.g.fx.beam(u.x, u.y, u.x + Math.cos(angle) * len, u.y + Math.sin(angle) * len, 0.28, ok(195, 0.55, 0.85), 0.35);
    let origins = 0;
    for (const { e } of k.lineHits(u.x, u.y, angle, len, 0.35)) {
      k.hit(e, u.dmg(5), u.src);
      if (!e.dead && origins++ < 8) k.chain(e, u.dmg(1.5), 2, 3, u.src);
    }
    return true;
  },
};
