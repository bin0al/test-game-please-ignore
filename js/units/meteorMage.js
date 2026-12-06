// Meteor Mage (Blazing, Demolitionist): meteors that leave burning ground.
import { ok, person, part, robe, pointHat, oct, staff, dodeca, glow } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'meteorMage', name: 'Meteor Mage', tags: ['blazing', 'demolitionist'],
  description: 'A magical practitioner obsessed with falling stars. He must have made *so* many wishes by now.',
  ability: 'Calls a meteor down on the strongest enemy, leaving burning ground that sets enemies alight.',
  hp: 9, cooldown: 6.5,
  model(g) {
    const indigo = ok(275, 0.45, 0.25);
    const p = person({ skin: ok(50, 0.25, 0.72), torso: indigo, arms: indigo, legs: indigo }, shadow(g));
    robe(p, indigo, { length: 0.52, trim: ok(85, 0.6, 0.7) });
    pointHat(p, indigo, { height: 0.48 });
    for (const [x, y, z] of [[0.08, 0.3, 0.06], [-0.05, 0.42, 0.02], [0.03, 0.22, 0.14]]) p.attach.head.add(part(oct(0.03), glow(ok(85, 0.8, 0.8)), [x, y, z]));
    staff(p, ok(30, 0.3, 0.3), dodeca(0.09), glow(ok(45, 0.8, 0.6)));
    return p;
  },
  attack(u, k) {
    const target = k.strongest(u.x, u.y, u.range(10));
    if (!target) return false;
    u.face(target.x, target.y);
    const tx = target.x, ty = target.y;
    k.g.fx.pulse(tx, ty, 1.8 * (1 + k.mods.area), k.colors.burn, 0.7);
    k.projectile({
      x: tx - 2.5, y: ty - 1.5, shape: 'rock', color: ok(40, 0.7, 0.5), spin: 6,
      lob: { x: tx, y: ty, seconds: 0.7, peak: 0, startHeight: 10 },
      onEnd() {
        // Each blast leaves burning ground (Demolitionist's split makes several smaller patches).
        k.explode(tx, ty, 1.8, u.dmg(5), u.src, {
          color: k.colors.burn,
          onBlast: (x, y, s) => k.zone({
            x, y, radius: 1.4 * s, duration: 4, interval: 0.5, color: k.colors.burn,
            onTick: (z, list) => { for (const e of list) k.applyDot(e, 'burn', u.dmg(1.2), 2, u.src); },
          }),
        });
      },
    });
    return true;
  },
};
