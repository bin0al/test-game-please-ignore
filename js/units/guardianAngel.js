// Guardian Angel (Healing, Divine): brings a fallen ally back, once every 30 seconds.
import { ok, person, part, robe, torus, sphere, glow, mat } from './kit.js';
import { shadow, color } from './common.js';

const COOLDOWN = 30;

export default {
  id: 'guardianAngel', name: 'Guardian Angel', tags: ['healing', 'divine'], support: true,
  description: 'A holy being, dedicated to protecting life. Fortunately, not biblically accurate.',
  ability: 'Once every 30 seconds, when an ally falls, resurrects them and heals them a little.',
  hp: 10, hover: 0.3,
  model(g) {
    const white = ok(90, 0.06, 0.94), gold = ok(85, 0.6, 0.72);
    const p = person({ skin: ok(55, 0.3, 0.78), torso: white, arms: white, legs: white }, shadow(g));
    robe(p, white, { length: 0.55, trim: gold });
    const halo = part(torus(0.14, 0.022, 4, 16), glow(gold), [0, 0.3, 0], [Math.PI / 2, 0, 0]);
    p.attach.head.add(halo);
    for (const sx of [-1, 1]) {
      const wing = part(sphere(0.3, 8, 5), mat(white, { transparent: true, opacity: 0.9 }), [sx * 0.22, 0.12, -0.08], [0, sx * 0.5, sx * -0.5], [0.12, 0.7, 0.42]);
      p.attach.back.add(wing);
    }
    p.halo = halo;
    return p;
  },
  init(u) { u.state.last = -COOLDOWN; },
  animate(u) {
    const ready = u.g.time - u.state.last >= COOLDOWN;
    u.model.halo.scale.setScalar(ready ? 1 + Math.sin(u.g.time * 4) * 0.08 : 0.6);
    u.model.halo.rotation.z = u.g.time;
  },
  onAllyDown(u, ally, k) {
    if (!u.alive || k.g.time - u.state.last < COOLDOWN) return false;
    u.state.last = k.g.time;
    ally.hp = 1;
    ally.invuln = 1.5;
    k.heal(ally, u.power(2), { source: u });
    k.g.fx.skyBeam(ally.x, ally.y, 0.5, color(k, 'fx.holy'), 0.6);
    k.g.hud.toast(`${u.name} saved ${ally.name}`);
    return true;
  },
};
