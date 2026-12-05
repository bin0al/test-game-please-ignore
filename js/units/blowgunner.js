// Blowgunner (Poison, Ballistic): rapid poison darts at enemies not yet poisoned.
import { ok, person, part, cyl, hood } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'blowgunner', name: 'Blowgunner', tags: ['poison', 'ballistic'],
  description: 'Speaks very rarely. Walks very quietly. Never explains what\'s in the darts. Victims don\'t get the chance to explain the effects.',
  ability: 'Rapidly fires poison darts at the nearest enemies that aren\'t poisoned yet. 8-dart quiver.',
  hp: 8, cooldown: 0.3, castPose: false,
  magazine: { size: 8, reloadSeconds: 2 },
  model(g) {
    const green = ok(140, 0.25, 0.25);
    const p = person({ skin: ok(45, 0.3, 0.55), torso: green, arms: green, legs: ok(140, 0.2, 0.2) }, shadow(g));
    hood(p, ok(140, 0.2, 0.18));
    p.attach.head.add(part(cyl(0.19, 0.19, 0.04, 10), ok(30, 0.35, 0.4), [0, 0.08, 0], [-0.15, 0, 0]));
    p.attach.handR.add(part(cyl(0.018, 0.018, 0.7, 6), ok(60, 0.3, 0.5), [0, 0.04, 0.28], [Math.PI / 2, 0, 0]));
    p.attach.torso.add(part(cyl(0.05, 0.05, 0.3, 8), ok(40, 0.3, 0.35), [-0.14, 0.05, -0.15], [0.3, 0, 0.3]));
    p.pose = 'aim';
    return p;
  },
  attack(u, k) {
    const range = u.range(7);
    const target = k.nearest(u.x, u.y, range, e => !e.dots.poison) ?? k.nearest(u.x, u.y, range);
    if (!target) return false;
    u.face(target.x, target.y);
    k.projectile({
      x: u.x, y: u.y, angle: Math.atan2(target.y - u.y, target.x - u.x), speed: 15, life: 0.8, shape: 'dart', color: ok(140, 0.5, 0.65),
      onHit(p, e) { k.hit(e, u.dmg(0.5), u.src); if (!e.dead) k.applyDot(e, 'poison', u.dmg(0.8), 4, u.src); },
    });
    return true;
  },
};
