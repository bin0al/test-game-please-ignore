// Alchemist (Occult, Healing): unreliable remedies thrown at allies.
import { ok, person, part, robe, sphere, cyl, torus, glow } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'alchemist', name: 'Alchemist', tags: ['occult', 'healing'], support: true,
  description: "Studies chemistry and the natural world to find hidden remedies. Don't bring him along if you need to pass a drug test in the near future; his limited reliability is why he's an alchemist, and not a chemist!",
  ability: 'Regularly throws a remedy at a hurt ally. Usually it heals. Sometimes it does something else.',
  hp: 8, cooldown: 4,
  model(g) {
    const p = person({ skin: ok(60, 0.3, 0.75), torso: ok(95, 0.25, 0.38), arms: ok(95, 0.25, 0.38), legs: ok(60, 0.2, 0.3) }, shadow(g));
    robe(p, ok(75, 0.25, 0.33), { length: 0.42, trim: ok(70, 0.45, 0.6) });
    for (const sx of [-1, 1]) p.attach.head.add(part(torus(0.045, 0.015, 4, 10), ok(60, 0.4, 0.55), [sx * 0.065, 0.05, 0.15]));
    p.attach.head.add(part(cyl(0.18, 0.18, 0.03, 12), ok(40, 0.25, 0.35), [0, 0.06, 0], [0.2, 0, 0], [1, 1, 1]));
    p.attach.handR.add(part(sphere(0.07, 8, 6), glow(ok(130, 0.6, 0.7)), [0, -0.03, 0]));
    return p;
  },
  attack(u, k) {
    const party = k.g.party.units;
    const target = k.g.party.mostHurt() ?? party[Math.floor(k.g.rng() * party.length)];
    if (!target) return false;
    u.face(target.x, target.y);
    k.projectile({
      x: u.x, y: u.y, shape: 'flask', color: ok(130, 0.55, 0.7), spin: 8,
      lob: { x: target.x, y: target.y, seconds: 0.45, peak: 1.6 },
      onEnd() {
        if (!target.alive) return;
        const r = k.g.rng();
        if (r < 0.5) { k.heal(target, u.power(3), { source: u }); return; }
        const pick = Math.floor((r - 0.5) / 0.125);
        if (pick === 0) { target.takeDamage(1, { ignoreInvuln: true, fromEnemy: false }); k.g.fx.ring(target.x, target.y, 0.8, k.colors.poison, 0.3); }
        else if (pick === 1) k.buff(target, { key: 'alchemist:speed', stat: 'attackSpeed', value: u.power(0.3), duration: 8, source: u });
        else if (pick === 2) k.buff(target, { key: 'alchemist:damage', stat: 'damage', value: u.power(0.3), duration: 8, source: u });
        else k.buff(target, { key: 'alchemist:vulnerable', stat: 'vulnerability', value: 0.3, duration: 8, source: u, debuff: true });
      },
    });
    return true;
  },
};
