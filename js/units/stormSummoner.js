// Storm Summoner (Frigid, Discharging): a storm of frost and lightning.
import { ok, person, part, robe, hood, sphere, group } from './kit.js';
import { shadow } from './common.js';

export default {
  id: 'stormSummoner', name: 'Storm Summoner', tags: ['frigid', 'discharging'],
  description: 'Obsessed with winter storms. Once started sobbing in joy when lightning struck nearby during a blizzard.',
  ability: 'Summons a large storm on the strongest enemy. Enemies inside are chilled and struck by chaining lightning.',
  hp: 10, cooldown: 8,
  model(g) {
    const grey = ok(230, 0.18, 0.45);
    const p = person({ skin: ok(50, 0.2, 0.72), torso: grey, arms: grey, legs: ok(230, 0.15, 0.3) }, shadow(g));
    robe(p, grey, { length: 0.5, trim: ok(225, 0.4, 0.8) });
    hood(p, ok(230, 0.2, 0.38));
    const cloud = group();
    for (const [x, y, r] of [[0, 0, 0.12], [0.1, -0.02, 0.09], [-0.1, -0.02, 0.09], [0.04, 0.05, 0.08]]) cloud.add(part(sphere(r, 8, 6), ok(230, 0.1, 0.7), [x, y, 0]));
    cloud.position.y = 0.48;
    p.attach.head.add(cloud);
    p.cloud = cloud;
    return p;
  },
  animate(u) { u.model.cloud.position.x = Math.sin(u.g.time * 1.3) * 0.05; },
  attack(u, k) {
    const target = k.strongest(u.x, u.y, u.range(10));
    if (!target) return false;
    u.face(target.x, target.y);
    let n = 0;
    const z = k.zone({
      x: target.x, y: target.y, radius: 2.6, duration: 5, interval: 0.25, color: k.colors.chill,
      onTick(zz, list) {
        if (n++ % 2 === 0) for (const e of list) k.chill(e, 1.5);
        if (!list.length || k.g.rng() > 0.6) return;
        const e = list[Math.floor(k.g.rng() * list.length)];
        k.g.fx.skyBeam(e.x, e.y, 0.12, k.colors.lightning, 0.2);
        k.hit(e, u.dmg(1.5), u.src);
        if (!e.dead) k.chain(e, u.dmg(1), 2, 3, u.src);
      },
    });
    k.g.fx.pulse(z.x, z.y, z.radius, k.colors.lightning, 5);
    return true;
  },
};
