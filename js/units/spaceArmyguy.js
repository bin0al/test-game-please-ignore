// Space Armyguy (Interdimensional, Ballistic): explosive bolts, 30-round magazine. A nod, not a copy.
import { ok, person, part, sphere, box, cyl, torus } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'spaceArmyguy', name: 'Space Armyguy', tags: ['interdimensional', 'ballistic'],
  description: 'A hulking soldier wearing high-tech armor, covered in wax seals. Won\'t stop screaming about heresy and chaos.',
  ability: 'Rapidly fires explosive bolts at the nearest enemy. 30-round magazine.',
  hp: 22, defense: 1, scale: 1.25, cooldown: 0.16, castPose: false,
  magazine: { size: 30, reloadSeconds: 3 },
  model(g) {
    const blue = ok(262, 0.6, 0.38), gold = ok(80, 0.6, 0.62), dark = ok(260, 0.1, 0.18);
    const p = person({ skin: blue, torso: blue, arms: blue, legs: blue, hands: dark }, shadow(g));
    p.torso.scale.set(1.35, 1.05, 1.25);
    p.attach.head.add(part(box(0.2, 0.1, 0.06), dark, [0, -0.06, 0.13]));
    for (const sx of [-1, 1]) {
      p.attach.head.add(part(sphere(0.03, 6, 4), ok(140, 0.7, 0.6), [sx * 0.07, 0.03, 0.16]));
      p.attach.torso.add(part(sphere(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), blue, [sx * 0.27, 0.16, 0], [0, 0, sx * -0.35], [1, 0.8, 1.1]));
      p.attach.torso.add(part(torus(0.165, 0.015, 4, 14), gold, [sx * 0.27, 0.16, 0], [Math.PI / 2, sx * -0.35, 0]));
    }
    // Purity seals: red wax with parchment strips
    for (const [x, y] of [[0.08, 0.12], [-0.27, 0.22]]) {
      p.attach.torso.add(part(cyl(0.04, 0.04, 0.02, 8), ok(20, 0.7, 0.4), [x, y, 0.19], [Math.PI / 2, 0, 0]));
      p.attach.torso.add(part(box(0.05, 0.12, 0.01), ok(80, 0.25, 0.85), [x, y - 0.08, 0.19]));
    }
    p.attach.back.add(part(box(0.32, 0.3, 0.14), blue, [0, 0.04, -0.06]));
    for (const sx of [-1, 1]) p.attach.back.add(part(cyl(0.04, 0.04, 0.1, 6), dark, [sx * 0.1, 0.2, -0.08]));
    p.attach.handR.add(part(box(0.1, 0.12, 0.36), dark, [0, 0, 0.12]));
    p.pose = 'aim';
    return p;
  },
  attack(u, k) {
    const target = k.nearest(u.x, u.y, u.range(8));
    if (!target) return false;
    u.face(target.x, target.y);
    const a = Math.atan2(target.y - u.y, target.x - u.x) + (k.g.rng() - 0.5) * 0.1;
    k.projectile({
      x: u.x, y: u.y, angle: a, speed: 16, life: 1, shape: 'bolt', color: ok(70, 0.4, 0.75), height: 0.9,
      onHit(p) { k.explode(p.x, p.y, 0.6, u.dmg(1), u.src, { color: k.colors.burn }); },
    });
    return true;
  },
};
