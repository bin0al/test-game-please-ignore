// Zoroastrianist (Occult, Blazing): sacred fire anywhere on the field.
import { ok, person, part, robe, cyl, oct, glow } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'zoroastrianist', name: 'Zoroastrianist', tags: ['occult', 'blazing'],
  description: "Believer in the purifying strength of fire, worshipper of Ahura Mazda. Doesn't drive japanese cars.",
  ability: 'Sets random enemies ablaze, anywhere on the field, favoring those already suffering. When a teammate dies, sets every enemy alight.',
  hp: 9, cooldown: 2.2,
  model(g) {
    const p = person({ skin: ok(55, 0.3, 0.7), torso: ok(80, 0.08, 0.9), arms: ok(80, 0.08, 0.9), legs: ok(80, 0.08, 0.85) }, shadow(g));
    robe(p, ok(80, 0.08, 0.88), { length: 0.5, trim: ok(70, 0.5, 0.6) });
    p.attach.head.add(part(cyl(0.15, 0.17, 0.12, 10), ok(80, 0.08, 0.92), [0, 0.13, 0]));
    const flame = part(oct(0.09), glow(ok(55, 0.85, 0.68)), [0, 0.16, 0], [0, 0, 0], [1, 1.6, 1]);
    p.attach.handL.add(flame);
    p.flame = flame;
    return p;
  },
  animate(u) { u.model.flame.rotation.y = u.g.time * 5; u.model.flame.scale.y = 1.5 + Math.sin(u.g.time * 13) * 0.25; },
  attack(u, k) {
    const e = k.random(u.x, u.y, Infinity, en => k.hasDot(en)) ?? k.random(u.x, u.y, Infinity);
    if (!e) return false;
    k.g.fx.flashDisc(e.x, e.y, 0.7, k.colors.burn, 0.35);
    k.g.fx.skyBeam(e.x, e.y, 0.18, k.colors.burn, 0.25);
    k.hit(e, u.dmg(2.5), u.src);
    if (!e.dead) k.applyDot(e, 'burn', u.dmg(1.2), 3, u.src);
    return true;
  },
  onAllyDied(u, ally, k) {
    for (const e of k.enemiesNear(0, 0, Infinity)) k.applyDot(e, 'burn', u.dmg(1.5), 4, u.src);
    k.g.hud.toast(`${u.name}: retribution!`);
  },
};
