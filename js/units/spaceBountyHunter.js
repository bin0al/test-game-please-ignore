// Space Bounty Hunter (Interdimensional, Arcane): arm cannon that charges while nothing is near.
// Capstones: Gravity Armor (purple suit, adds homing missiles) and Zero Armor (no suit: a fast
// paralyzing pistol, and the party moves faster).
import { ok, person, part, sphere, cyl, glow, box, cone, capsule, torus } from './kit.js';
import { shadow, color } from './common.js';

const RANGE = 3.5, CHARGE_SECONDS = 3, CHARGE_GAIN = 2; // fully charged = 3x range and damage
// Gravity Armor: a slow homing missile at the toughest enemy in range, every `cooldown` seconds.
const MISSILE = { range: 12, speed: 6, turn: 4, seconds: 3.5, blast: 1.3, damage: 5, cooldown: 2.5 };
// Zero Armor: an 8-round energy pistol that paralyzes what it hits, aimed at enemies that aren't
// paralyzed yet. The party moves 20% faster while she's in it.
const PISTOL = { range: 7, damage: 1.2, paralyze: 1, cooldown: 0.22, magazine: 8, reload: 0.8, moveSpeed: 0.2 };

function missile(u, k) {
  const target = k.strongest(u.x, u.y, u.range(MISSILE.range));
  if (!target) return false;
  const spawnAngle = Math.atan2(target.y - u.y, target.x - u.x) + (k.g.rng() < 0.5 ? -1 : 1) * 0.8;
  k.projectile({
    x: u.x, y: u.y, angle: spawnAngle, speed: MISSILE.speed, life: MISSILE.seconds, shape: 'missile', color: ok(300, 0.35, 0.7),
    height: 0.9, lock: target,
    steer(p, dt) {
      if (!p.lock || p.lock.dead) p.lock = k.strongest(p.x, p.y, u.range(MISSILE.range));
      if (p.lock) k.turnToward(p, p.lock.x, p.lock.y, MISSILE.turn, dt);
      if (Math.floor(p.t * 20) !== Math.floor((p.t - dt) * 20)) k.g.fx.ring(p.x, p.y, 0.15, ok(300, 0.2, 0.8), 0.25, 0.9);
    },
    onEnd(p, reason) { k.explode(p.x, p.y, MISSILE.blast, u.dmg(MISSILE.damage), u.src, { color: color(k, 'fx.arcane') }); },
  });
  return true;
}

function pistol(u, k) {
  const range = u.range(PISTOL.range);
  const target = k.nearest(u.x, u.y, range, e => e.paralyzed <= 0) ?? k.nearest(u.x, u.y, range);
  if (!target) return false;
  u.face(target.x, target.y);
  k.projectile({
    x: u.x, y: u.y, angle: Math.atan2(target.y - u.y, target.x - u.x), speed: 17, life: 0.7, shape: 'bullet', color: ok(140, 0.7, 0.75), height: 0.8,
    onHit(p, e) {
      k.hit(e, u.dmg(PISTOL.damage), u.src);
      if (!e.dead) k.paralyze(e, PISTOL.paralyze);
    },
  });
  return true;
}

/** Zero Armor's look: a slim bodysuit, a blonde ponytail, and some very low-poly vanity. */
function zeroModel(g) {
  const suit = ok(235, 0.55, 0.62), deep = ok(245, 0.55, 0.38), hair = ok(85, 0.6, 0.8), skin = ok(50, 0.3, 0.78);
  const p = person({ skin, torso: suit, arms: suit, legs: suit, hands: deep }, shadow(g));
  p.torso.scale.set(0.82, 1, 0.78);
  // Hair: a cap over the back of the head, bangs and a long ponytail with a tie.
  p.attach.head.add(part(sphere(0.185, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), hair, [0, 0.01, -0.02], [-0.35, 0, 0]));
  p.attach.head.add(part(box(0.24, 0.05, 0.06), hair, [0, 0.11, 0.12], [0.3, 0, 0]));
  p.attach.head.add(part(torus(0.035, 0.015, 4, 8), deep, [0, 0.05, -0.19], [0.2, 0, 0]));
  p.attach.head.add(part(capsule(0.045, 0.42), hair, [0, -0.18, -0.24], [0.25, 0, 0]));
  p.attach.head.add(part(cone(0.05, 0.1, 6), hair, [0, -0.45, -0.3], [Math.PI + 0.25, 0, 0]));
  for (const sx of [-1, 1]) p.attach.head.add(part(sphere(0.02, 6, 4), ok(220, 0.5, 0.35), [sx * 0.055, 0.02, 0.155]));
  // The suit's "tactical" features: two absurdly pointy pyramids, as low-poly as the 90s allowed.
  for (const sx of [-1, 1]) p.attach.torso.add(part(cone(0.075, 0.16, 4), suit, [sx * 0.065, 0.12, 0.13], [Math.PI / 2, 0, Math.PI / 4]));
  // Belt, wrist bands, and a dainty energy pistol.
  p.attach.torso.add(part(cyl(0.135, 0.135, 0.04, 10), deep, [0, -0.13, 0], [0, 0, 0], [1, 1, 0.95]));
  p.attach.handR.add(part(box(0.05, 0.07, 0.16), ok(240, 0.1, 0.3), [0, 0, 0.06]));
  p.attach.handR.add(part(sphere(0.03, 6, 4), glow(ok(140, 0.7, 0.7), 1), [0, 0.01, 0.15]));
  return p;
}

export default {
  id: 'spaceBountyHunter', name: 'Space Bounty Hunter', tags: ['interdimensional', 'arcane'],
  description: 'A silent soldier, with an energy cannon on her right arm. Keeps wanting to go off on her own to explore.',
  ability: 'Fires a short energy beam at the nearest enemy. With no enemies close, the beam charges, growing in range and damage.',
  hp: 12, defense: 0.5, cooldown: 1.1,
  model(g, unit) {
    const cap = unit?.capstone?.id;
    if (cap === 'zeroArmor') return zeroModel(g);
    const gravity = cap === 'gravityArmor';
    // Gravity Armor swaps the orange and yellow for purple.
    const orange = gravity ? ok(300, 0.5, 0.45) : ok(45, 0.75, 0.55), red = ok(25, 0.7, 0.42), yellow = gravity ? ok(295, 0.45, 0.62) : ok(75, 0.7, 0.68);
    const p = person({ skin: red, torso: orange, arms: orange, legs: orange, hands: red }, shadow(g));
    p.attach.head.add(part(sphere(0.19, 10, 8), red, [0, 0, 0]));
    p.attach.head.add(part(sphere(0.12, 10, 6), glow(ok(140, 0.7, 0.55), 1), [0, 0.0, 0.135], [0, 0, 0], [1.15, 0.6, 0.55]));
    for (const sx of [-1, 1]) {
      p.attach.torso.add(part(sphere(0.15, 10, 8), yellow, [sx * 0.24, 0.17, 0]));
      p.attach.head.add(part(cyl(0.02, 0.02, 0.12, 6), ok(0, 0, 0.6), [sx * 0.15, -0.08, 0.05], [0.4, 0, 0]));
    }
    const cannon = part(cyl(0.08, 0.07, 0.3, 8), gravity ? ok(300, 0.3, 0.35) : ok(30, 0.5, 0.45), [0, 0, 0.08], [Math.PI / 2, 0, 0]);
    p.attach.handR.add(cannon);
    const charge = part(sphere(0.08, 8, 6), glow(ok(300, 0.5, 0.8), 0.9), [0, 0, 0.25]);
    charge.visible = false;
    p.attach.handR.add(charge);
    p.charge = charge;
    return p;
  },
  animate(u) {
    const c = u.state.charging ? Math.min(1, (u.g.time - u.state.chargeStart) / CHARGE_SECONDS) : 0;
    u.model.charge.visible = c > 0;
    u.model.charge.scale.setScalar(0.5 + c * 1.6 + Math.sin(u.g.time * 20) * 0.1);
    u.model.pose = c > 0 ? 'aim' : 'walk';
  },
  attack(u, k) {
    const base = u.range(RANGE);
    let c = 0;
    let target = k.nearest(u.x, u.y, base);
    if (!target) {
      if (!u.state.charging) { u.state.charging = true; u.state.chargeStart = k.g.time; }
      c = Math.min(1, (k.g.time - u.state.chargeStart) / CHARGE_SECONDS);
      target = k.nearest(u.x, u.y, base * (1 + CHARGE_GAIN * c));
      if (!target) return false;
    } else if (u.state.charging) c = Math.min(1, (k.g.time - u.state.chargeStart) / CHARGE_SECONDS);
    u.state.charging = false;
    const angle = Math.atan2(target.y - u.y, target.x - u.x);
    const length = Math.hypot(target.x - u.x, target.y - u.y) + 0.6, width = 0.25 + 0.35 * c;
    u.face(target.x, target.y);
    for (const { e } of k.lineHits(u.x, u.y, angle, length, width)) k.hit(e, u.dmg(2 * (1 + CHARGE_GAIN * c)), u.src);
    k.g.fx.beam(u.x, u.y, u.x + Math.cos(angle) * length, u.y + Math.sin(angle) * length, width, c > 0.5 ? color(k, 'fx.arcane') : ok(60, 0.8, 0.7), 0.2 + c * 0.15);
    return true;
  },
  capstones: [
    {
      id: 'gravityArmor', name: 'Gravity Armor', addTags: ['demolitionist'],
      summary: 'After yet again losing all of her good gear at the start of the game, the bounty hunter finally found all the good stuff again. How do all these different planets manage to have her favorite, custom-built pieces of gear on-hand, anyway?',
      ability: 'Fires a charging energy beam at the nearest enemy. Also launches slow homing missiles at the toughest enemy in range.',
      update(u, k, dt) {
        u.state.missileTimer = (u.state.missileTimer ?? 0) - dt;
        if (u.state.missileTimer <= 0 && missile(u, k)) u.state.missileTimer = u.cooldown(MISSILE.cooldown);
      },
    },
    {
      id: 'zeroArmor', name: 'Zero Armor', addTags: ['ballistic'],
      summary: 'I promise, shedding the armor and staging an assault wearing a tight bodysuit is a wise tactical decision. Her sidearm will probably be just as powerful as 4 different beams and 400 pounds of explosives.',
      ability: 'Rapidly fires an energy pistol that paralyzes enemies for a moment, aiming at ones that can still move. 8-round magazine. The party moves 20% faster.',
      partyMoveSpeed: PISTOL.moveSpeed,
      cooldown: PISTOL.cooldown, castPose: false,
      magazine: { size: PISTOL.magazine, reloadSeconds: PISTOL.reload },
      attack: pistol,
      animate(u) { u.model.pose = u.aimTime > 0 ? 'aim' : 'walk'; },
    },
  ],
};
