// Fusilladier (Demolitionist, Ballistic): a 16-missile salvo at random enemies.
import { ok, person, part, box, cyl, sphere, group } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'fusilladier', name: 'Fusilladier', tags: ['demolitionist', 'ballistic'],
  description: "Has a giant pack of missiles in reserve. *Does* know the meaning of overkill; it's his favorite word.",
  ability: 'Unleashes a salvo of missiles at random enemies. Each one explodes on impact. 16-round magazine.',
  hp: 13, defense: 0.5, cooldown: 0.12, castPose: false,
  magazine: { size: 16, reloadSeconds: 4.5 },
  model(g) {
    const olive = ok(105, 0.2, 0.36);
    const p = person({ skin: ok(45, 0.3, 0.66), torso: olive, arms: olive, legs: ok(105, 0.15, 0.28) }, shadow(g));
    p.attach.head.add(part(sphere(0.19, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), olive, [0, 0.03, 0]));
    const pod = group(part(box(0.42, 0.36, 0.2), ok(105, 0.12, 0.3), [0, 0.12, -0.08]));
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++)
      pod.add(part(cyl(0.035, 0.035, 0.04, 6), ok(20, 0.65, 0.5), [-0.15 + i * 0.1, 0.32, -0.15 + j * 0.05 + 0.04]));
    p.attach.back.add(pod);
    return p;
  },
  attack(u, k) {
    const range = u.range(10);
    const target = k.random(u.x, u.y, range);
    if (!target) return false;
    const base = Math.atan2(target.y - u.y, target.x - u.x);
    k.projectile({
      x: u.x, y: u.y - 0.1, angle: base + (k.g.rng() - 0.5) * 1.6, speed: 7, life: 2.5, shape: 'missile', color: ok(40, 0.2, 0.75),
      height: 1.1, lock: target,
      steer(p, dt) {
        p.speed = Math.min(14, p.speed + 14 * dt);
        if (p.lock && !p.lock.dead) k.turnToward(p, p.lock.x, p.lock.y, 5, dt);
      },
      onHit(p) { p.dead = true; k.explode(p.x, p.y, 0.9, u.dmg(1.5), u.src, { color: k.colors.burn }); },
      onEnd(p, why) { if (why !== 'hit') k.explode(p.x, p.y, 0.9, u.dmg(1.5), u.src, { color: k.colors.burn }); },
    });
    return true;
  },
};
