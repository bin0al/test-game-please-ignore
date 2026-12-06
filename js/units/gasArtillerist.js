// Gas Artillerist (Demolitionist, Poison): shells that leave poison gas.
import { ok, person, part, robe, sphere, cyl, box } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'gasArtillerist', name: 'Gas Artillerist', tags: ['demolitionist', 'poison'],
  description: 'World War 1 enthusiast, to an uncomfortable degree. Considers the Geneva Conventions a personal attack.',
  ability: 'Shells dense groups of enemies. The shells leave behind clouds of poison gas.',
  hp: 12, cooldown: 6,
  model(g) {
    const khaki = ok(85, 0.22, 0.45);
    const p = person({ skin: ok(240, 0.05, 0.25), torso: khaki, arms: khaki, legs: ok(85, 0.18, 0.35) }, shadow(g));
    robe(p, khaki, { length: 0.4 });
    p.attach.head.add(part(sphere(0.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), ok(110, 0.15, 0.35), [0, 0.05, 0], [0, 0, 0], [1, 0.8, 1]));
    p.attach.head.add(part(cyl(0.28, 0.28, 0.02, 14), ok(110, 0.15, 0.35), [0, 0.06, 0]));
    for (const sx of [-1, 1]) p.attach.head.add(part(cyl(0.045, 0.045, 0.03, 10), ok(200, 0.2, 0.65), [sx * 0.07, 0.02, 0.155], [Math.PI / 2, 0, 0]));
    p.attach.head.add(part(cyl(0.05, 0.06, 0.1, 8), ok(240, 0.05, 0.2), [0, -0.08, 0.17], [Math.PI / 2 - 0.4, 0, 0]));
    p.attach.back.add(part(box(0.16, 0.24, 0.12), ok(85, 0.2, 0.3), [0, -0.05, -0.02]));
    return p;
  },
  attack(u, k) {
    const target = k.densest(u.x, u.y, u.range(11));
    if (!target) return false;
    u.face(target.x, target.y);
    const tx = target.x, ty = target.y;
    k.projectile({
      x: u.x, y: u.y, shape: 'shell', color: ok(100, 0.1, 0.4), lob: { x: tx, y: ty, seconds: 1, peak: 4 },
      onEnd() {
        // Each blast leaves a gas cloud (Demolitionist's split makes several smaller ones).
        k.explode(tx, ty, 1.4, u.dmg(3), u.src, {
          color: ok(70, 0.3, 0.6),
          onBlast: (x, y, s) => k.zone({
            x, y, radius: 2 * s, duration: 6, interval: 0.5, color: k.colors.poison,
            onTick: (z, list) => { for (const e of list) k.applyDot(e, 'poison', u.dmg(0.8), 3, u.src); },
          }),
        });
      },
    });
    return true;
  },
};
