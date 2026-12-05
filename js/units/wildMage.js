// Wild Mage (Discharging, Arcane): a different spell every cast, and every hit chains.
import { ok, person, part, robe, cone, staff, sphere, glow, mat } from './kit.js';
import { shadow } from './common.js';

const MAX_CHAIN_ORIGINS = 6;

export default {
  id: 'wildMage', name: 'Wild Mage', tags: ['discharging', 'arcane'],
  description: 'Crackling with raw, barely-contained magical power. Extremely smug about his gifts.',
  ability: 'Casts an ever-changing spell: a bolt, a blast, a swipe, a beam from the sky, a nova or a piercing ray. Every enemy hit chains lightning.',
  hp: 9, cooldown: 2,
  model(g) {
    const p = person({ skin: ok(50, 0.25, 0.72), torso: ok(300, 0.4, 0.4), arms: ok(300, 0.4, 0.4), legs: ok(300, 0.3, 0.3) }, shadow(g));
    const robeMat = mat(ok(300, 0.45, 0.42)).clone();
    const r = robe(p, ok(300, 0.45, 0.42), { length: 0.5 });
    r.material = robeMat;
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      p.attach.head.add(part(cone(0.04, 0.16, 4), ok(85, 0.5, 0.85), [Math.cos(a) * 0.12, 0.12, Math.sin(a) * 0.12 - 0.02], [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6]));
    }
    staff(p, ok(30, 0.3, 0.3), sphere(0.07, 8, 6), glow(ok(265, 0.4, 0.9)));
    p.robeMat = robeMat;
    return p;
  },
  animate(u) { u.model.robeMat.color.copy(ok(u.g.time * 90, 0.45, 0.45)); },
  attack(u, k) {
    const range = u.range(8);
    const target = k.nearest(u.x, u.y, range);
    if (!target) return false;
    u.face(target.x, target.y);
    const c = ok(k.g.rng() * 360, 0.6, 0.72);
    let origins = 0;
    const chainFrom = e => { if (!e.dead && origins++ < MAX_CHAIN_ORIGINS) k.chain(e, u.dmg(1), 2, 3, u.src, { color: c }); };
    const angle = Math.atan2(target.y - u.y, target.x - u.x);
    switch (Math.floor(k.g.rng() * 6)) {
      case 0: // single bolt
        k.projectile({ x: u.x, y: u.y, angle, speed: 12, life: 1, color: c, onHit: (p, e) => { k.hit(e, u.dmg(2.5), u.src); chainFrom(e); } });
        break;
      case 1: // exploding bolt
        k.projectile({ x: u.x, y: u.y, angle, speed: 10, life: 1, color: c, scale: 1.4,
          onHit: p => k.explode(p.x, p.y, 1.4, u.dmg(2), u.src, { color: c, onEnemy: chainFrom }) });
        break;
      case 2: { // swipe
        const arc = 140 * Math.PI / 180, reach = 2.4;
        k.g.fx.swing(u.x, u.y, angle, arc, reach, c);
        for (const e of k.enemiesNear(u.x, u.y, reach)) {
          let d = Math.atan2(e.y - u.y, e.x - u.x) - angle;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          if (Math.abs(d) <= arc / 2) { k.hit(e, u.dmg(3), u.src); chainFrom(e); }
        }
        break;
      }
      case 3: { // beam from the sky
        const e = k.random(u.x, u.y, range) ?? target;
        k.g.fx.skyBeam(e.x, e.y, 0.4, c, 0.35);
        k.hit(e, u.dmg(3), u.src); chainFrom(e);
        break;
      }
      case 4: // nova around the caster
        k.explode(u.x, u.y, 2.8, u.dmg(2.5), u.src, { color: c, onEnemy: chainFrom });
        break;
      default: { // piercing ray
        const len = 9;
        k.g.fx.beam(u.x, u.y, u.x + Math.cos(angle) * len, u.y + Math.sin(angle) * len, 0.3, c, 0.3);
        for (const { e } of k.lineHits(u.x, u.y, angle, len, 0.4)) { k.hit(e, u.dmg(2), u.src); chainFrom(e); }
      }
    }
    return true;
  },
};
