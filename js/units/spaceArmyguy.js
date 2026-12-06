// Space Armyguy (Interdimensional, Ballistic): explosive bolts, 30-round magazine. A nod, not a copy.
// Capstones: Janitor (gold, a glaive sweep up close) and Heretical (red, more rounds, bigger blasts).
import { ok, person, part, sphere, box, cyl, torus, cone } from './kit.js';
import { shadow } from './common.js';

const BOLT = { range: 8, blast: 0.6, spread: 0.1 };
// Heretical: 15 more rounds, bigger blasts, wider spread.
const HERETIC = { magazine: 45, blast: 0.9, spread: 0.35 };
// Janitor: a wide glaive sweep, used only when an enemy is within reach; slow to come back.
const SWEEP = { reach: 2.7, arc: 2.8, damage: 8, cooldown: 4 };

function fire(u, k, { blast, spread }) {
  const target = k.nearest(u.x, u.y, u.range(BOLT.range));
  if (!target) return false;
  u.face(target.x, target.y);
  const a = Math.atan2(target.y - u.y, target.x - u.x) + (k.g.rng() - 0.5) * spread;
  k.projectile({
    x: u.x, y: u.y, angle: a, speed: 16, life: 1, shape: 'bolt', color: ok(70, 0.4, 0.75), height: 0.9,
    onHit(p) { k.explode(p.x, p.y, blast, u.dmg(1), u.src, { color: k.colors.burn }); },
  });
  return true;
}

function sweep(u, k) {
  const target = k.nearest(u.x, u.y, SWEEP.reach);
  if (!target) return false;
  u.face(target.x, target.y);
  const angle = Math.atan2(target.y - u.y, target.x - u.x);
  k.g.fx.swing(u.x, u.y, angle, SWEEP.arc, SWEEP.reach, ok(80, 0.6, 0.75));
  for (const e of k.enemiesNear(u.x, u.y, SWEEP.reach + 0.5)) {
    let da = Math.atan2(e.y - u.y, e.x - u.x) - angle;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.hypot(e.x - u.x, e.y - u.y) <= SWEEP.reach + e.radius && Math.abs(da) <= SWEEP.arc / 2) k.hit(e, u.dmg(SWEEP.damage), u.src);
  }
  return true;
}

export default {
  id: 'spaceArmyguy', name: 'Space Armyguy', tags: ['interdimensional', 'ballistic'],
  description: 'A hulking soldier wearing high-tech armor, covered in wax seals. Won\'t stop screaming about heresy and chaos.',
  ability: 'Rapidly fires explosive bolts at the nearest enemy. 30-round magazine.',
  hp: 22, defense: 1, scale: 1.25, cooldown: 0.16, castPose: false,
  magazine: { size: 30, reloadSeconds: 3 },
  model(g, unit) {
    const cap = unit?.capstone?.id, janitor = cap === 'janitor', heretic = cap === 'heretical';
    const armor = janitor ? ok(80, 0.6, 0.62) : heretic ? ok(25, 0.7, 0.4) : ok(262, 0.6, 0.38);
    const trim = janitor ? ok(60, 0.45, 0.45) : heretic ? ok(0, 0, 0.1) : ok(80, 0.6, 0.62);
    const dark = heretic ? ok(0, 0, 0.12) : ok(260, 0.1, 0.18);
    const p = person({ skin: armor, torso: armor, arms: armor, legs: armor, hands: dark }, shadow(g));
    p.torso.scale.set(1.35, 1.05, 1.25);
    p.attach.head.add(part(box(0.2, 0.1, 0.06), dark, [0, -0.06, 0.13]));
    for (const sx of [-1, 1]) {
      p.attach.head.add(part(sphere(0.03, 6, 4), heretic ? ok(30, 0.9, 0.6) : ok(140, 0.7, 0.6), [sx * 0.07, 0.03, 0.16]));
      p.attach.torso.add(part(sphere(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), armor, [sx * 0.27, 0.16, 0], [0, 0, sx * -0.35], [1, 0.8, 1.1]));
      p.attach.torso.add(part(torus(0.165, heretic ? 0.024 : 0.015, 4, 14), trim, [sx * 0.27, 0.16, 0], [Math.PI / 2, sx * -0.35, 0]));
    }
    if (!heretic) {
      // Purity seals: red wax with parchment strips
      for (const [x, y] of [[0.08, 0.12], [-0.27, 0.22]]) {
        p.attach.torso.add(part(cyl(0.04, 0.04, 0.02, 8), ok(20, 0.7, 0.4), [x, y, 0.19], [Math.PI / 2, 0, 0]));
        p.attach.torso.add(part(box(0.05, 0.12, 0.01), ok(80, 0.25, 0.85), [x, y - 0.08, 0.19]));
      }
    }
    p.attach.back.add(part(box(0.32, 0.3, 0.14), armor, [0, 0.04, -0.06]));
    for (const sx of [-1, 1]) p.attach.back.add(part(cyl(0.04, 0.04, 0.1, 6), dark, [sx * 0.1, 0.2, -0.08]));
    if (heretic) {
      // Spikes along the black trim: pauldron rims, backpack and helmet.
      for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
        const a = (i - 1) * 0.6;
        p.attach.torso.add(part(cone(0.025, 0.12, 4), trim, [sx * (0.27 + Math.sin(a) * 0.05), 0.3, Math.cos(a) * 0.08 - 0.02], [0, 0, sx * -0.35]));
      }
      for (const x of [-0.12, 0, 0.12]) p.attach.back.add(part(cone(0.03, 0.14, 4), trim, [x, 0.26, -0.06]));
      p.attach.back.add(part(box(0.34, 0.03, 0.16), trim, [0, 0.19, -0.06]));
      for (const sx of [-1, 1]) p.attach.head.add(part(cone(0.03, 0.14, 4), trim, [sx * 0.15, 0.1, 0], [0, 0, sx * -0.6]));
    }
    if (janitor) {
      // Helmet with a tall red crest, and a golden glaive with his gun mounted beside the blade.
      p.attach.head.add(part(sphere(0.185, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), armor, [0, 0.02, -0.01], [0, 0, 0], [1, 1, 1.05]));
      const plume = ok(25, 0.75, 0.45);
      for (let i = 0; i < 5; i++) {
        const a = (i / 4 - 0.5) * 2.2; // an arc of tufts from brow to nape
        p.attach.head.add(part(box(0.07, 0.16, 0.1), plume, [0, 0.12 + Math.cos(a) * 0.12, Math.sin(a) * 0.16], [a, 0, 0]));
      }
      const glaive = ok(80, 0.65, 0.66);
      p.attach.handR.add(part(cyl(0.025, 0.025, 1.5, 6), glaive, [0, 0.35, 0.05]));
      p.attach.handR.add(part(cone(0.06, 0.34, 4), ok(80, 0.15, 0.85), [0, 1.26, 0.05], [0, 0, 0], [1, 1, 0.3]));
      p.attach.handR.add(part(box(0.07, 0.24, 0.1), dark, [0.08, 1.0, 0.05]));
      p.attach.handR.add(part(box(0.12, 0.04, 0.12), glaive, [0, 1.08, 0.05]));
    } else p.attach.handR.add(part(box(0.1, 0.12, 0.36), dark, [0, 0, 0.12]));
    p.pose = 'aim';
    return p;
  },
  attack(u, k) { return fire(u, k, BOLT); },
  capstones: [
    {
      id: 'janitor', name: 'Janitor', addTags: ['divine'],
      summary: "After thousands of years of peerless bravery in the face of evil and corruption, he's been promoted. At last, he's ready to face down the forces of evil, mop in hand. Gains a powerful close range sweeping attack.",
      ability: 'Rapidly fires explosive bolts at the nearest enemy. 30-round magazine. When enemies get close, sweeps a wide arc with his glaive for heavy damage.',
      update(u, k, dt) {
        u.state.sweepTimer = (u.state.sweepTimer ?? 0) - dt;
        if (u.state.sweepTimer <= 0 && sweep(u, k)) u.state.sweepTimer = u.cooldown(SWEEP.cooldown);
      },
    },
    {
      id: 'heretical', name: 'Heretical', addTags: ['demolitionist'],
      summary: 'XP for the XP gods, gold for the gold shop! His firearm now holds 15 extra rounds, has larger explosions, and spreads out over a wider area. Not a bad trade for his soul!',
      ability: 'Rapidly fires explosive bolts with large blasts, scattered around the nearest enemy. 45-round magazine.',
      magazine: { size: HERETIC.magazine, reloadSeconds: 3 },
      attack(u, k) { return fire(u, k, HERETIC); },
    },
  ],
};
