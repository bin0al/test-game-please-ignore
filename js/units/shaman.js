// Shaman (Poison, Divine): flasks with unpredictable results.
import { ok, person, part, robe, sphere, cyl } from './kit.js';
import { shadow } from './common.js';

// One of these happens to every enemy that steps in a given puddle (plus poison).
const EFFECTS = ['teleport', 'slowForever', 'weakenForever', 'haste', 'empower', 'taunt', 'charm', 'fear', 'instakill'];

export default {
  id: 'shaman', name: 'Shaman', tags: ['poison', 'divine'],
  description: 'Won\'t stop offering unusual mushrooms and teas to teammates. They might give you the answers in your never-ending search for meaning. They might get your brain rearranged by a Mesoamerican 6D demon. Impossible to say without trying.',
  ability: 'Throws flasks that shatter into a puddle. Enemies in it are poisoned, and something unpredictable happens to them.',
  hp: 11, cooldown: 3.2,
  model(g) {
    const earth = ok(110, 0.25, 0.32);
    const p = person({ skin: ok(45, 0.3, 0.6), torso: earth, arms: earth, legs: ok(60, 0.2, 0.3) }, shadow(g));
    robe(p, earth, { length: 0.5, trim: ok(330, 0.4, 0.55) });
    p.attach.head.add(part(sphere(0.3, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), ok(25, 0.65, 0.48), [0, 0.08, 0], [0, 0, 0], [1, 0.6, 1]));
    for (const [x, z] of [[0.12, 0.1], [-0.14, 0.05], [0.02, -0.16], [-0.05, 0.17], [0.17, -0.08]])
      p.attach.head.add(part(sphere(0.035, 6, 4), ok(0, 0, 0.95), [x, 0.12 + 0.07 * (1 - Math.hypot(x, z) / 0.3), z]));
    p.attach.handR.add(part(sphere(0.07, 8, 6), ok(60, 0.4, 0.5), [0, -0.02, 0.03]));
    p.attach.handR.add(part(cyl(0.025, 0.03, 0.08, 6), ok(60, 0.4, 0.5), [0, 0.07, 0.03]));
    return p;
  },
  attack(u, k) {
    const target = k.random(u.x, u.y, u.range(7));
    if (!target) return false;
    u.face(target.x, target.y);
    const tx = target.x, ty = target.y;
    const effect = EFFECTS[Math.floor(k.g.rng() * EFFECTS.length)];
    const hue = k.g.rng() * 360;
    k.projectile({
      x: u.x, y: u.y, shape: 'flask', color: ok(hue, 0.6, 0.65), spin: 10, lob: { x: tx, y: ty, seconds: 0.55, peak: 1.8 },
      onEnd() {
        const affected = new Set();
        k.zone({
          x: tx, y: ty, radius: 1, duration: 0.5, interval: 0.1, color: ok(hue, 0.55, 0.6),
          onTick(z, list) {
            for (const e of list) {
              if (affected.has(e) || e.dead) continue;
              affected.add(e);
              k.applyDot(e, 'poison', u.dmg(0.8), 4, u.src);
              applyEffect(e, effect, u, k);
            }
          },
        });
      },
    });
    return true;
  },
};

function applyEffect(e, effect, u, k) {
  const g = k.g;
  e.statusSrc = u.src;
  switch (effect) {
    case 'teleport': {
      const d = Math.hypot(e.x - g.party.x, e.y - g.party.y);
      const pt = g.map.spawnPoint(g.party.x, g.party.y, d + 3, d + 8, g.rng);
      if (pt) { g.fx.ring(e.x, e.y, 0.8, k.colors.buff, 0.3); e.x = pt.x; e.y = pt.y; }
      break;
    }
    case 'slowForever': e.speedPerm *= 0.7; break;
    case 'weakenForever': e.powerPerm *= 0.6; break;
    case 'haste': e.haste = 4; break;
    case 'empower': e.empower = 4; break;
    case 'taunt': e.taunt = 4; break;
    case 'charm': e.charm = 5; break;
    case 'fear': e.fear = 4; break;
    case 'instakill':
      if ((e.def.heavy || e.def.boss)) break;
      g.enemies.kill(e, u.src);
      k.explode(e.x, e.y, 1.4, u.dmg(3), u.src, { color: k.colors.poison });
      break;
  }
}
