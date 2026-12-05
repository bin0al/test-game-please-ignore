// Magic Gunslinger (Arcane, Ballistic): homing bullets that curve from enemy to enemy. 6 rounds.
import { ok, person, part, brimHat, cone, box, cyl } from './kit.js';
import { shadow, color } from './common.js';

const TURN_RATE = 6; // radians per second

export default {
  id: 'magicGunslinger', name: 'Magic Gunslinger', tags: ['arcane', 'ballistic'],
  description: "Keeps on trying to lean into a cowboy aesthetic, but not quite confident enough to pull it off. At least his custom revolver is pretty well-made.",
  ability: 'Fires homing magical bullets that pierce through enemies, curving toward the next one ahead. 6-round magazine.',
  hp: 10, cooldown: 0.35, castPose: false,
  magazine: { size: 6, reloadSeconds: 0.9 },
  model(g) {
    const p = person({ skin: ok(45, 0.3, 0.68), torso: ok(60, 0.15, 0.75), arms: ok(60, 0.15, 0.75), legs: ok(250, 0.3, 0.3), hands: ok(35, 0.35, 0.35) }, shadow(g));
    brimHat(p, ok(45, 0.35, 0.42), { brim: 0.38, crown: 0.17, height: 0.2, band: ok(20, 0.5, 0.3) });
    p.attach.torso.add(part(cone(0.3, 0.3, 10), ok(25, 0.5, 0.42), [0, 0.12, 0]));
    p.attach.handR.add(part(box(0.05, 0.08, 0.2), ok(240, 0.05, 0.3), [0, 0, 0.08]));
    p.attach.handR.add(part(cyl(0.04, 0.04, 0.05, 8), ok(80, 0.5, 0.6), [0, 0.01, 0.04], [0, 0, Math.PI / 2]));
    p.pose = 'aim';
    return p;
  },
  attack(u, k) {
    const range = u.range(8);
    const target = k.nearest(u.x, u.y, range);
    if (!target) return false;
    u.face(target.x, target.y);
    k.projectile({
      x: u.x, y: u.y, angle: Math.atan2(target.y - u.y, target.x - u.x), speed: 13, life: 1.6, pierce: 3, shape: 'bullet',
      color: color(k, 'fx.arcane'), lock: target,
      steer(p, dt) {
        if (!p.lock || p.lock.dead || p.hits.has(p.lock)) {
          // Lock onto the enemy closest to the current path ahead.
          let best = null, bs = Infinity;
          const cx = Math.cos(p.angle), cy = Math.sin(p.angle);
          for (const e of k.enemiesNear(p.x, p.y, 6)) {
            if (p.hits.has(e)) continue;
            const dx = e.x - p.x, dy = e.y - p.y, ahead = dx * cx + dy * cy;
            if (ahead <= 0) continue;
            const s = Math.abs(-dx * cy + dy * cx) * 2 + ahead;
            if (s < bs) { bs = s; best = e; }
          }
          p.lock = best;
        }
        if (p.lock) k.turnToward(p, p.lock.x, p.lock.y, TURN_RATE, dt);
      },
      onHit(p, e) { k.hit(e, u.dmg(1.5), u.src); },
    });
    return true;
  },
};
