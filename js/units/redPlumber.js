// Red Plumber (Interdimensional, Blazing): bouncing fireballs. A nod, not a copy.
// Capstones: Mushroom-Loving (more drops; healing drops become party-healing mushrooms) and
// Hammer-Wielding (also throws a piercing hammer that knocks enemies back).
import { ok, person, part, sphere, cyl, box } from './kit.js';
import { shadow } from './common.js';

// Mushroom-Loving: items drop this much more often (added to the drop chance bonuses), and
// healing drops become green mushrooms (see Drops.resolve in js/pickups.js).
const MUSHROOM = { dropChance: 0.3 };
// Hammer-Wielding: a one-round magazine; `reload` seconds (Ballistic synergy shortens it).
const HAMMER = { range: 7, damage: 4, pierce: 5, knockback: 1.5, speed: 10, reload: 8 };

function throwHammer(u, k) {
  const target = k.nearest(u.x, u.y, u.range(HAMMER.range));
  if (!target) return false;
  u.face(target.x, target.y);
  u.model.castTime = 0.25;
  k.projectile({
    x: u.x, y: u.y, angle: Math.atan2(target.y - u.y, target.x - u.x), speed: HAMMER.speed, life: 1.3,
    shape: 'hammer', color: ok(250, 0.06, 0.22), scale: 1.4, spin: 16, tumble: true, pierce: HAMMER.pierce, hitRadius: 0.3,
    onHit(p, e) {
      k.hit(e, u.dmg(HAMMER.damage), u.src);
      k.knockback(e, p.angle, HAMMER.knockback);
    },
  });
  return true;
}

export default {
  id: 'redPlumber', name: 'Red Plumber', tags: ['interdimensional', 'blazing'],
  description: "A strange, mustachio'd man clutching a large flower made of flame. Keeps on asking for the ability to jump.",
  ability: 'Throws fireballs at nearby enemies. They bounce to two more enemies and set them alight.',
  hp: 10, cooldown: 1.5,
  model(g, unit) {
    const cap = unit?.capstone?.id;
    const red = ok(25, 0.75, 0.5), blue = ok(255, 0.6, 0.4);
    const p = person({ skin: ok(50, 0.45, 0.75), torso: blue, arms: red, legs: blue, hands: ok(0, 0, 0.95) }, shadow(g));
    // Overall straps and buttons
    for (const sx of [-1, 1]) {
      p.attach.torso.add(part(box(0.05, 0.22, 0.02), blue, [sx * 0.08, 0.12, 0.13]));
      p.attach.torso.add(part(sphere(0.022, 6, 4), ok(90, 0.7, 0.75), [sx * 0.08, 0.04, 0.155]));
    }
    p.attach.torso.add(part(sphere(0.155, 10, 6), red, [0, 0.16, 0], [0, 0, 0], [1, 0.6, 0.95]));
    // Cap with a forward brim
    p.attach.head.add(part(sphere(0.18, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), red, [0, 0.03, -0.01]));
    p.attach.head.add(part(cyl(0.12, 0.12, 0.025, 10), red, [0, 0.04, 0.14], [0, 0, 0], [1, 1, 0.75]));
    // Nose and mustache
    p.attach.head.add(part(sphere(0.055, 8, 6), ok(45, 0.5, 0.72), [0, -0.02, 0.17]));
    p.attach.head.add(part(box(0.16, 0.04, 0.04), ok(40, 0.4, 0.2), [0, -0.075, 0.15]));
    if (cap === 'mushroomLoving') {
      // A green spotted mushroom held up in his left hand.
      const spot = ok(90, 0.1, 0.95);
      p.attach.handL.add(part(cyl(0.04, 0.05, 0.1, 8), ok(80, 0.2, 0.88), [0, 0.06, 0]));
      p.attach.handL.add(part(sphere(0.11, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), ok(140, 0.7, 0.55), [0, 0.1, 0], [0, 0, 0], [1, 0.85, 1]));
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2 + 0.4;
        p.attach.handL.add(part(sphere(0.026, 6, 4), spot, [Math.cos(a) * 0.075, 0.15, Math.sin(a) * 0.075], [0, 0, 0], [1, 0.6, 1]));
      }
      p.attach.handL.add(part(sphere(0.03, 6, 4), spot, [0, 0.195, 0], [0, 0, 0], [1, 0.5, 1]));
    }
    if (cap === 'hammerWielding') {
      // A black steel hammer in his right hand.
      const steel = ok(250, 0.06, 0.18);
      p.attach.handR.add(part(cyl(0.022, 0.022, 0.34, 6), ok(30, 0.3, 0.3), [0, 0.12, 0.02]));
      p.attach.handR.add(part(box(0.1, 0.1, 0.24), steel, [0, 0.3, 0.02]));
    }
    return p;
  },
  attack(u, k) {
    const target = k.nearest(u.x, u.y, u.range(6));
    if (!target) return false;
    u.face(target.x, target.y);
    k.projectile({
      x: u.x, y: u.y, angle: Math.atan2(target.y - u.y, target.x - u.x), speed: 9, life: 1.2, shape: 'orb', scale: 1.1,
      color: k.colors.burn, spin: 10, pierce: Infinity, bounces: 2,
      onHit(p, e) {
        k.hit(e, u.dmg(2), u.src);
        if (!e.dead) k.applyDot(e, 'burn', u.dmg(1), 3, u.src);
        const next = p.bounces > 0 && k.nearest(p.x, p.y, 4, o => !p.hits.has(o));
        if (next) { p.bounces--; p.angle = Math.atan2(next.y - p.y, next.x - p.x); p.life = 1; }
        else p.dead = true;
      },
    });
    return true;
  },
  capstones: [
    {
      id: 'mushroomLoving', name: 'Mushroom-Loving', addTags: ['healing'],
      summary: 'Has a knack for finding edible mushrooms that heal the entire party!',
      ability: 'Throws bouncing fireballs. Items drop 30% more often, and healing items become green mushrooms that heal every unit.',
      dropChance: MUSHROOM.dropChance, mushrooms: true,
    },
    {
      id: 'hammerWielding', name: 'Hammer-Wielding', addTags: ['ballistic'],
      summary: 'Found a hammer! And... Another? Wait, where is he even holding these things?',
      ability: 'Throws bouncing fireballs. Also hurls a hammer at the nearest enemy that pierces 5 enemies and knocks them back, then takes 8 seconds to find another.',
      update(u, k, dt) {
        // The hammer is a one-round magazine of its own; reloadLeft also shows "reloading" in the HUD.
        if (u.reloadLeft > 0) { u.reloadLeft -= dt; return; }
        if (throwHammer(u, k)) u.reloadLeft = u.reloadTime(HAMMER.reload);
      },
    },
  ],
};
