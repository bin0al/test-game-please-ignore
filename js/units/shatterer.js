// Shatterer (Frigid, Demolitionist): smashes armored enemies, ignoring their defense.
import { ok, person, part, box, cyl, cone, group } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'shatterer', name: 'Shatterer', tags: ['frigid', 'demolitionist'],
  description: "Is it the sound? The tactile sensation? In either case, he hasn't found a rigid material he hasn't enjoyed cracking.",
  ability: 'Smashes the toughest nearby enemy, ignoring defense and chilling everything caught in the impact.',
  hp: 15, defense: 1, scale: 1.1, cooldown: 2.4,
  model(g) {
    const steel = ok(225, 0.15, 0.5), ice = ok(215, 0.45, 0.82);
    const p = person({ skin: ok(45, 0.3, 0.62), torso: steel, arms: ok(225, 0.15, 0.4), legs: ok(225, 0.12, 0.3) }, shadow(g));
    p.torso.scale.set(1.3, 1, 1.2);
    p.attach.head.add(part(box(0.2, 0.12, 0.08), ok(30, 0.3, 0.3), [0, -0.12, 0.1]));
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) p.attach.torso.add(part(cone(0.035, 0.14, 4), ice, [sx * (0.2 + i * 0.05), 0.24, -0.02 + i * 0.03], [0, 0, sx * -0.6]));
    const hammer = group();
    hammer.add(part(cyl(0.025, 0.025, 0.6, 6), ok(30, 0.3, 0.35), [0, 0.2, 0]));
    hammer.add(part(box(0.26, 0.15, 0.15), steel, [0, 0.5, 0]));
    p.attach.handR.add(hammer);
    return p;
  },
  attack(u, k) {
    const target = k.strongest(u.x, u.y, u.range(5), e => e.armor * 1000 + e.hp);
    if (!target) return false;
    u.face(target.x, target.y);
    k.g.fx.skyBeam(target.x, target.y, 0.35, k.colors.chill, 0.2);
    k.explode(target.x, target.y, 1.0, u.dmg(3.5), u.src, { color: k.colors.chill, ignoreArmor: true, onEnemy: e => k.chill(e, 3) });
    return true;
  },
};
