// Glorious Sunface (Interdimensional, Divine): golden rings that spin in place. A nod, not a copy.
import { ok, person, part, cyl, cone, box, glow } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'gloriousSunface', name: 'Glorious Sunface', tags: ['interdimensional', 'divine'],
  description: 'A holy man in rags. Keeps assuming a T-pose, and staring expectantly for some sort of response.',
  ability: 'Throws a golden ring at the nearest enemy. The ring lingers, spinning in place and hitting repeatedly.',
  hp: 14, cooldown: 2.4,
  model(g) {
    const skin = ok(50, 0.3, 0.6), gold = ok(80, 0.65, 0.7), rag = ok(60, 0.12, 0.45);
    const p = person({ skin, torso: skin, arms: skin, legs: skin }, shadow(g));
    p.body.add(part(cyl(0.16, 0.19, 0.16, 8), rag, [0, 0.5, 0]));
    const mask = new Array(12).fill(0).map((_, i) => {
      const a = i / 12 * Math.PI * 2;
      return part(cone(0.035, 0.14, 4), gold, [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.15], [0, 0, a - Math.PI / 2]);
    });
    p.attach.head.add(part(cyl(0.15, 0.15, 0.04, 14), glow(gold, 1), [0, 0, 0.16], [Math.PI / 2, 0, 0]), ...mask);
    for (const sx of [-1, 1]) p.attach.head.add(part(box(0.05, 0.015, 0.01), ok(0, 0, 0.1), [sx * 0.055, 0.03, 0.185]));
    return p;
  },
  animate(u, dt) {
    u.state.idle = u.moving > 0.2 ? 0 : (u.state.idle ?? 0) + dt;
    u.model.pose = u.state.idle > 1.5 ? 'tpose' : 'walk';
  },
  castPose: false,
  attack(u, k) {
    const target = k.nearest(u.x, u.y, u.range(7));
    if (!target) return false;
    u.face(target.x, target.y);
    const tx = target.x, ty = target.y, gold = ok(80, 0.7, 0.72);
    const radius = 0.9 * (1 + k.mods.area);
    k.projectile({
      x: u.x, y: u.y, angle: Math.atan2(ty - u.y, tx - u.x), speed: 11, life: 2, shape: 'ring', color: gold, pierce: Infinity, spin: 9,
      steer(p) {
        if ((p.x - tx) ** 2 + (p.y - ty) ** 2 > 0.3 ** 2 && p.t < 1.5) return;
        p.dead = true;
        k.projectile({
          x: p.x, y: p.y, speed: 0, life: 1.6, shape: 'ring', color: gold, scale: radius / 0.34, height: 0.3, spin: 14,
          pierce: Infinity, rehitSeconds: 0.25, hitRadius: radius, ignoreWalls: true,
          onHit(_, e) { k.hit(e, u.dmg(0.8), u.src); },
        });
      },
      onHit(_, e) { k.hit(e, u.dmg(1), u.src); },
    });
    return true;
  },
};
