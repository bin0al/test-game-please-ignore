// Esotericist (Occult, Arcane): glyphs that circle enemies.
import { ok, person, part, robe, pointHat, box, glow } from './kit.js';
import { shadow, color } from './common.js';

export default {
  id: 'esotericist', name: 'Esotericist', tags: ['occult', 'arcane'],
  description: "Knower of the unknown, speaker of unspeakable truths. Can't pull himself away from books on abstract nonsense long enough to use any of it.",
  ability: 'Periodically summons strange glyphs that orbit enemies, damaging everything they touch.',
  hp: 8, cooldown: 4.5,
  model(g) {
    const p = person({ skin: ok(50, 0.25, 0.72), torso: ok(260, 0.4, 0.3), arms: ok(260, 0.4, 0.3), legs: ok(260, 0.3, 0.25) }, shadow(g));
    robe(p, ok(260, 0.4, 0.28), { length: 0.5, trim: ok(300, 0.4, 0.6) });
    pointHat(p, ok(260, 0.4, 0.3), { height: 0.5 });
    p.attach.handR.add(part(box(0.16, 0.2, 0.06), ok(30, 0.35, 0.35), [0, 0, 0.04]));
    const glyph = part(box(0.12, 0.12, 0.02), glow(ok(300, 0.5, 0.75)), [0.3, 0.3, 0]);
    p.attach.head.add(glyph);
    p.glyph = glyph;
    return p;
  },
  animate(u) {
    const t = u.g.time, gl = u.model.glyph;
    gl.position.set(Math.cos(t * 2) * 0.32, 0.25 + Math.sin(t * 3) * 0.05, Math.sin(t * 2) * 0.32);
    gl.rotation.set(t * 2, t * 3, 0);
  },
  attack(u, k) {
    const range = u.range(8);
    const first = k.random(u.x, u.y, range);
    if (!first) return false;
    const n = 3 + Math.floor((u.level - 1) / 2);
    const c = color(k, 'fx.arcane');
    for (let i = 0; i < n; i++) {
      const anchor = i === 0 ? first : (k.random(u.x, u.y, range) ?? first);
      const phase = i / n * Math.PI * 2;
      k.projectile({
        x: anchor.x, y: anchor.y, speed: 0, life: 5, shape: 'glyph', color: c, ignoreWalls: true, pierce: Infinity,
        rehitSeconds: 0.5, hitRadius: 0.25, height: 0.7, spin: 4, anchor, phase,
        steer(p, dt) {
          if (p.anchor.dead) p.anchor = k.nearest(p.x, p.y, 6);
          if (!p.anchor) { p.life = 0; return; }
          p.phase += dt * 3.2;
          p.x = p.anchor.x + Math.cos(p.phase) * (p.anchor.radius + 0.7);
          p.y = p.anchor.y + Math.sin(p.phase) * (p.anchor.radius + 0.7);
          p.angle = p.phase + Math.PI / 2;
        },
        onHit(p, e) { k.hit(e, u.dmg(1.2), u.src); },
      });
    }
    return true;
  },
};
