// Combat Medic (Healing, Blazing): big heals, delivered with fire.
import { ok, person, part, box, sphere, cyl } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'combatMedic', name: 'Combat Medic', tags: ['healing', 'blazing'], support: true,
  description: 'A healer accustomed to saving lives in the heat of combat. His patients seem less than grateful, for some reason.',
  ability: 'Heals the most hurt ally for a large amount. Healed allies are briefly set alight.',
  hp: 12, defense: 0.5, cooldown: 8,
  model(g) {
    const olive = ok(115, 0.25, 0.38);
    const p = person({ skin: ok(45, 0.3, 0.65), torso: olive, arms: olive, legs: ok(115, 0.2, 0.3) }, shadow(g));
    p.attach.head.add(part(sphere(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), olive, [0, 0.04, 0], [0, 0, 0], [1, 0.75, 1]));
    p.attach.head.add(part(cyl(0.22, 0.22, 0.02, 12), olive, [0, 0.04, 0]));
    const kit = part(box(0.26, 0.24, 0.12), ok(0, 0, 0.9), [0, 0, -0.04]);
    p.attach.back.add(kit);
    p.attach.back.add(part(box(0.14, 0.04, 0.01), ok(150, 0.6, 0.5), [0, 0, -0.105]));
    p.attach.back.add(part(box(0.04, 0.14, 0.01), ok(150, 0.6, 0.5), [0, 0, -0.105]));
    p.attach.torso.add(part(cyl(0.16, 0.16, 0.06, 10), ok(0, 0, 0.9), [0.2, 0.1, 0], [0, 0, Math.PI / 2 - 0.3], [0.35, 1, 0.35]));
    p.attach.handR.add(part(cyl(0.02, 0.02, 0.18, 6), ok(200, 0.1, 0.8), [0, 0, 0.06], [Math.PI / 2, 0, 0]));
    return p;
  },
  attack(u, k) {
    const target = k.g.party.mostHurt(a => a.hp < a.maxHp * 0.8);
    if (!target) return false;
    u.face(target.x, target.y);
    k.heal(target, u.power(6), { source: u });
    // The "unaffected by DoT synergies" burn: written straight onto the unit.
    target.dots.push({ dps: 0.4, remaining: 2, tick: 0.5 });
    k.g.fx.ring(target.x, target.y, 0.9, k.colors.burn, 0.5);
    return true;
  },
};
