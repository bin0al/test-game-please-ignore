// Space Bounty Hunter (Interdimensional, Arcane): arm cannon that charges while nothing is near.
import { ok, person, part, sphere, cyl, glow } from './kit.js';
import { shadow, color } from './common.js';

const RANGE = 3.5, CHARGE_SECONDS = 3, CHARGE_GAIN = 2; // fully charged = 3x range and damage

export default {
  id: 'spaceBountyHunter', name: 'Space Bounty Hunter', tags: ['interdimensional', 'arcane'],
  description: 'A silent soldier, with an energy cannon on her right arm. Keeps wanting to go off on her own to explore.',
  ability: 'Fires a short energy beam at the nearest enemy. With no enemies close, the beam charges, growing in range and damage.',
  hp: 12, defense: 0.5, cooldown: 1.1,
  model(g) {
    const orange = ok(45, 0.75, 0.55), red = ok(25, 0.7, 0.42), yellow = ok(75, 0.7, 0.68);
    const p = person({ skin: red, torso: orange, arms: orange, legs: orange, hands: red }, shadow(g));
    p.attach.head.add(part(sphere(0.19, 10, 8), red, [0, 0, 0]));
    p.attach.head.add(part(sphere(0.12, 10, 6), glow(ok(140, 0.7, 0.55), 1), [0, 0.0, 0.135], [0, 0, 0], [1.15, 0.6, 0.55]));
    for (const sx of [-1, 1]) {
      p.attach.torso.add(part(sphere(0.15, 10, 8), yellow, [sx * 0.24, 0.17, 0]));
      p.attach.head.add(part(cyl(0.02, 0.02, 0.12, 6), ok(0, 0, 0.6), [sx * 0.15, -0.08, 0.05], [0.4, 0, 0]));
    }
    const cannon = part(cyl(0.08, 0.07, 0.3, 8), ok(30, 0.5, 0.45), [0, 0, 0.08], [Math.PI / 2, 0, 0]);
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
};
