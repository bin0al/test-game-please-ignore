// Railgunner (Discharging, Ballistic): one huge piercing shot, then a long reload.
// Capstones: Liquid-Cooled (half the reload, each shot chills enemies around him) and Nuclear
// (a poison aura, and shots that poison what they pass through).
import { ok, person, part, box, torus, cyl, group, glow, sphere, robe } from './kit.js';
import { shadow } from './common.js';

const SHOT = { range: 12, damage: 5, chainDamage: 1.5, reload: 3.5 };
// Liquid-Cooled: the reload is halved (Ballistic's 4-tag synergy then cuts what's left, so both
// together leave 10% of the original), and every shot chills enemies within `chillRadius` of him.
const COOLED = { reload: SHOT.reload * 0.5, chillRadius: 4.5, chillSeconds: 2.5 };
// Nuclear: enemies within `auraRadius` get a weak poison every `auraEvery` seconds; enemies the
// shot passes through get a strong one.
const NUCLEAR = { auraRadius: 3, auraEvery: 0.5, auraDps: 0.5, auraSeconds: 2, shotDps: 2, shotSeconds: 5, crackleEvery: 0.12 };

const GREEN = () => ok(140, 0.75, 0.7);

function shoot(u, k, onHit) {
  const range = u.range(SHOT.range);
  const target = k.nearest(u.x, u.y, range);
  if (!target) return false;
  u.face(target.x, target.y);
  const nuclear = u.capstone?.id === 'nuclear';
  const angle = Math.atan2(target.y - u.y, target.x - u.x), len = range * 1.2;
  k.g.fx.beam(u.x, u.y, u.x + Math.cos(angle) * len, u.y + Math.sin(angle) * len, 0.28, nuclear ? GREEN() : ok(195, 0.55, 0.85), 0.35);
  let origins = 0;
  for (const { e } of k.lineHits(u.x, u.y, angle, len, 0.35)) {
    k.hit(e, u.dmg(SHOT.damage), u.src);
    if (!e.dead) onHit?.(e);
    if (!e.dead && origins++ < 8) k.chain(e, u.dmg(SHOT.chainDamage), 2, 3, u.src);
  }
  return true;
}

export default {
  id: 'railgunner', name: 'Railgunner', tags: ['discharging', 'ballistic'],
  description: 'Carries a giant rifle powered by electromagnetism. When asked about how he powers it, he begins muttering about the Casimir effect and corruption in academia.',
  ability: 'Fires a piercing shot that arcs energy from every enemy it passes through. Single-round magazine.',
  hp: 11, cooldown: 0.5, castPose: false,
  magazine: { size: 1, reloadSeconds: SHOT.reload },
  model(g, unit) {
    const cap = unit?.capstone?.id, cooled = cap === 'liquidCooled', nuclear = cap === 'nuclear';
    const coat = cooled ? ok(220, 0.25, 0.4) : ok(240, 0.08, 0.28);
    const lit = nuclear ? GREEN() : ok(195, 0.6, 0.65);
    const p = person({ skin: ok(45, 0.25, 0.7), torso: coat, arms: coat, legs: ok(240, 0.08, 0.2), hands: cooled ? ok(220, 0.15, 0.25) : null }, shadow(g));
    for (const sx of [-1, 1]) p.attach.head.add(part(cyl(0.04, 0.04, 0.04, 8), glow(nuclear ? lit : ok(195, 0.6, 0.7), 1), [sx * 0.065, 0.04, 0.15], [Math.PI / 2, 0, 0]));
    if (cooled) {
      // Beanie with a folded band and a bobble, and a thick padded coat with a high collar.
      const knit = ok(200, 0.35, 0.55);
      p.attach.head.add(part(sphere(0.18, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), knit, [0, 0.05, -0.01], [0, 0, 0], [1, 1.05, 1]));
      p.attach.head.add(part(cyl(0.185, 0.185, 0.06, 12), ok(200, 0.3, 0.45), [0, 0.07, -0.01]));
      p.attach.head.add(part(sphere(0.05, 6, 4), ok(0, 0, 0.92), [0, 0.25, -0.01]));
      p.torso.scale.set(1.25, 1.05, 1.25);
      robe(p, coat, { length: 0.3, width: 0.24 });
      p.attach.torso.add(part(cyl(0.13, 0.16, 0.1, 10), ok(220, 0.2, 0.33), [0, 0.27, 0]));
      for (const y of [0.12, -0.02]) p.attach.torso.add(part(torus(0.19, 0.02, 4, 12), ok(220, 0.2, 0.33), [0, y, 0], [Math.PI / 2, 0, 0]));
    } else p.attach.head.add(part(box(0.3, 0.03, 0.3), ok(240, 0.05, 0.2), [0, 0.04, 0], [0, 0, 0], [1.1, 1, 1.1]));
    const rifle = group(part(box(0.07, 0.09, 0.9), ok(240, 0.05, 0.3), [0, 0, 0.3]));
    for (let i = 0; i < 4; i++) rifle.add(part(torus(0.07, 0.016, 4, 10), glow(lit, 1), [0, 0, 0.12 + i * 0.16]));
    if (cooled) for (const sx of [-1, 1]) rifle.add(part(cyl(0.025, 0.025, 0.5, 6), ok(200, 0.2, 0.8), [sx * 0.07, 0.03, 0.32], [Math.PI / 2, 0, 0]));
    p.attach.handR.add(rifle);
    p.pose = 'aim';
    return p;
  },
  attack(u, k) { return shoot(u, k); },
  capstones: [
    {
      id: 'liquidCooled', name: 'Liquid-Cooled', addTags: ['frigid'],
      summary: 'Through advanced cooling using liquid nitrogen, the Railgunner can now fire much more often. Inefficient shielding results in nearby enemies having frost inflicted after each shot. Three cheers for ineffective safety measures!',
      ability: 'Fires a piercing shot that arcs energy from every enemy it passes through, reloading twice as fast. Each shot chills enemies around him. Single-round magazine.',
      magazine: { size: 1, reloadSeconds: COOLED.reload },
      attack(u, k) {
        if (!shoot(u, k)) return false;
        const r = COOLED.chillRadius;
        k.g.fx.ring(u.x, u.y, r, k.colors.chill, 0.4);
        for (const e of k.enemiesNear(u.x, u.y, r)) k.chill(e, COOLED.chillSeconds);
        return true;
      },
    },
    {
      id: 'nuclear', name: 'Nuclear', addTags: ['poison'],
      summary: 'He heard someone talking about depleted uranium being dense, and extremely good for effective projectiles. He only had enriched uranium on-hand; Hopefully that works just as well! If he ever had hair, he would have already noticed it falling out.',
      ability: 'Fires a piercing shot that arcs energy and leaves strong poison in every enemy it passes through. Enemies near him are slowly poisoned. Single-round magazine.',
      attack(u, k) { return shoot(u, k, e => k.applyDot(e, 'poison', u.dmg(NUCLEAR.shotDps), NUCLEAR.shotSeconds, u.src)); },
      update(u, k, dt) {
        const s = u.state;
        if ((s.aura = (s.aura ?? 0) - dt) <= 0) {
          s.aura = NUCLEAR.auraEvery;
          for (const e of k.enemiesNear(u.x, u.y, NUCLEAR.auraRadius)) k.applyDot(e, 'poison', u.dmg(NUCLEAR.auraDps), NUCLEAR.auraSeconds, u.src);
        }
        // Static-y green crackle over his body.
        if ((s.crackle = (s.crackle ?? 0) - dt) <= 0) {
          s.crackle = NUCLEAR.crackleEvery * (0.5 + k.g.rng());
          const a = k.g.rng() * Math.PI * 2, r = 0.25 + k.g.rng() * 0.2;
          k.g.fx.lightning(u.x + Math.cos(a) * r, u.y + Math.sin(a) * r, u.x - Math.cos(a) * r * 0.6, u.y - Math.sin(a) * r * 0.6, GREEN(), 0.03);
        }
      },
    },
  ],
};
