// Red Plumber (Interdimensional, Blazing): bouncing fireballs. A nod, not a copy.
import { ok, person, part, sphere, cyl, box } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'redPlumber', name: 'Red Plumber', tags: ['interdimensional', 'blazing'],
  description: "A strange, mustachio'd man clutching a large flower made of flame. Keeps on asking for the ability to jump.",
  ability: 'Throws fireballs at nearby enemies. They bounce to two more enemies and set them alight.',
  hp: 10, cooldown: 1.5,
  model(g) {
    const red = ok(25, 0.75, 0.5), blue = ok(255, 0.6, 0.4);
    const p = person({ skin: ok(50, 0.45, 0.75), torso: blue, arms: red, legs: blue, hands: ok(0, 0, 0.95) }, shadow(g));
    // Overall straps and buttons
    for (const sx of [-1, 1]) {
      p.attach.torso.add(part(box(0.05, 0.22, 0.02), blue, [sx * 0.08, 0.12, 0.13]));
      p.attach.torso.add(part(sphere(0.022, 6, 4), ok(90, 0.7, 0.75), [sx * 0.08, 0.04, 0.155]));
    }
    p.attach.torso.add(part(sphere(0.155, 10, 6), red, [0, 0.16, 0], [0, 0, 0], [1, 0.6, 0.95]));
    // Cap with a forward brim
    p.attach.head.add(part(sphere(0.18, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), red, [0, 0.03, -0.01]));
    p.attach.head.add(part(cyl(0.12, 0.12, 0.025, 10), red, [0, 0.04, 0.14], [0, 0, 0], [1, 1, 0.75]));
    // Nose and mustache
    p.attach.head.add(part(sphere(0.055, 8, 6), ok(45, 0.5, 0.72), [0, -0.02, 0.17]));
    p.attach.head.add(part(box(0.16, 0.04, 0.04), ok(40, 0.4, 0.2), [0, -0.075, 0.15]));
    return p;
  },
  attack(u, k) {
    const target = k.nearest(u.x, u.y, u.range(6));
    if (!target) return false;
    u.face(target.x, target.y);
    k.projectile({
      x: u.x, y: u.y, angle: Math.atan2(target.y - u.y, target.x - u.x), speed: 9, life: 1.2, shape: 'orb', scale: 1.1,
      color: k.colors.burn, spin: 10, pierce: Infinity, bounces: 2,
      onHit(p, e) {
        k.hit(e, u.dmg(2), u.src);
        if (!e.dead) k.applyDot(e, 'burn', u.dmg(1), 3, u.src);
        const next = p.bounces > 0 && k.nearest(p.x, p.y, 4, o => !p.hits.has(o));
        if (next) { p.bounces--; p.angle = Math.atan2(next.y - p.y, next.x - p.x); p.life = 1; }
        else p.dead = true;
      },
    });
    return true;
  },
};
