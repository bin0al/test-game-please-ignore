// Gas Artillerist (Demolitionist, Poison): shells that leave poison gas.
// Capstones: White Phosphorus (gas that also burns) and Weird Science (gas with grabbing tentacles).
import { ok, person, part, robe, sphere, cyl, box, oct, cone, glow } from './kit.js';
import { shadow } from './common.js';

const CLOUD = { radius: 2, seconds: 6 };
// White Phosphorus: slightly bigger clouds that both poison and burn.
const PHOSPHORUS = { radiusMult: 1.25, burn: 0.8 };
// Weird Science: longer clouds that reach out with tentacles for enemies outside them and drag
// them in. Each cloud grabs once every `every` seconds, reaching `reach` tiles past its edge.
const WEIRD = { seconds: 10, every: 1.1, reach: 4, pullSpeed: 7, bossPull: 0.35 };

/** One shell at the densest group. cloud(x, y, scale) makes the gas each blast leaves. */
function shell(u, k, color, cloud) {
  const target = k.densest(u.x, u.y, u.range(11));
  if (!target) return false;
  u.face(target.x, target.y);
  const tx = target.x, ty = target.y;
  k.projectile({
    x: u.x, y: u.y, shape: 'shell', color, lob: { x: tx, y: ty, seconds: 1, peak: 4 },
    onEnd() {
      // Each blast leaves a gas cloud (Demolitionist's split makes several smaller ones).
      k.explode(tx, ty, 1.4, u.dmg(3), u.src, { color: ok(70, 0.3, 0.6), onBlast: cloud });
    },
  });
  return true;
}

/** Weird Science: a tentacle from the cloud's edge to an enemy, dragging it into the cloud. */
function grab(k, z, e) {
  const color = ok(310, 0.3, 0.32);
  const f = k.g.fx.beam(z.x, z.y, e.x, e.y, 0.14, color, 3);
  f.sustain = true; f.persistent = true;
  z.grabs.push({ e, f, wave: k.g.rng() * 6 });
}

function updateGrabs(k, z, dt) {
  const g = k.g;
  for (const gr of z.grabs) {
    const e = gr.e, dx = z.x - e.x, dy = z.y - e.y, d = Math.hypot(dx, dy);
    if (e.dead || d < z.radius * 0.5 || z.life <= 0) { g.fx.release(gr.f); gr.done = true; continue; }
    const step = Math.min(d, WEIRD.pullSpeed * ((e.def.heavy || e.def.boss) ? WEIRD.bossPull : 1) * dt);
    e.x += dx / d * step; e.y += dy / d * step;
    // The tentacle starts at the cloud's edge nearest the enemy and wriggles a little.
    const ex = z.x - dx / d * z.radius * 0.8, ey = z.y - dy / d * z.radius * 0.8;
    g.fx.setBeam(gr.f, ex, ey, e.x, e.y, 0.12 + 0.05 * Math.sin(g.time * 14 + gr.wave));
  }
  z.grabs = z.grabs.filter(gr => !gr.done);
}

export default {
  id: 'gasArtillerist', name: 'Gas Artillerist', tags: ['demolitionist', 'poison'],
  description: 'World War 1 enthusiast, to an uncomfortable degree. Considers the Geneva Conventions a personal attack.',
  ability: 'Shells dense groups of enemies. The shells leave behind clouds of poison gas.',
  hp: 12, cooldown: 6,
  model(g, unit) {
    const cap = unit?.capstone?.id;
    const modern = cap === 'whitePhosphorus';
    const khaki = modern ? ok(95, 0.2, 0.42) : ok(85, 0.22, 0.45);
    const p = person({ skin: ok(240, 0.05, 0.25), torso: khaki, arms: khaki, legs: modern ? ok(95, 0.16, 0.33) : ok(85, 0.18, 0.35), hands: modern ? ok(0, 0, 0.18) : null }, shadow(g));
    robe(p, khaki, { length: 0.4 });
    if (modern) {
      // Modern kit: rounded ballistic helmet, one-piece visor mask with a side filter, plate carrier.
      const helmet = ok(100, 0.16, 0.36), plate = ok(95, 0.18, 0.33);
      p.attach.head.add(part(sphere(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), helmet, [0, 0.07, -0.02], [0, 0, 0], [1.05, 0.9, 1.08]));
      p.attach.head.add(part(box(0.2, 0.065, 0.04), glow(ok(200, 0.25, 0.7), 1), [0, 0.01, 0.16]));
      p.attach.head.add(part(cyl(0.045, 0.05, 0.06, 8), ok(0, 0, 0.22), [0, -0.08, 0.16], [Math.PI / 2, 0, 0]));
      p.attach.head.add(part(cyl(0.045, 0.045, 0.06, 8), ok(95, 0.15, 0.28), [0.11, -0.07, 0.11], [Math.PI / 2, 0, 0.6]));
      p.attach.torso.add(part(box(0.33, 0.28, 0.33), plate, [0, 0.06, 0]));
      for (const x of [-0.08, 0, 0.08]) p.attach.torso.add(part(box(0.06, 0.08, 0.03), ok(95, 0.16, 0.27), [x, 0, 0.175]));
      p.attach.back.add(part(box(0.18, 0.22, 0.1), plate, [0, -0.05, -0.04]));
      return p;
    }
    const helmet = ok(110, 0.15, 0.35);
    p.attach.head.add(part(sphere(0.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), helmet, [0, 0.05, 0], [0, 0, 0], [1, 0.8, 1]));
    p.attach.head.add(part(cyl(0.28, 0.28, 0.02, 14), helmet, [0, 0.06, 0]));
    for (const sx of [-1, 1]) p.attach.head.add(part(cyl(0.045, 0.045, 0.03, 10), ok(200, 0.2, 0.65), [sx * 0.07, 0.02, 0.155], [Math.PI / 2, 0, 0]));
    p.attach.head.add(part(cyl(0.05, 0.06, 0.1, 8), ok(240, 0.05, 0.2), [0, -0.08, 0.17], [Math.PI / 2 - 0.4, 0, 0]));
    p.attach.back.add(part(box(0.16, 0.24, 0.12), ok(85, 0.2, 0.3), [0, -0.05, -0.02]));
    if (cap === 'weirdScience') {
      // Charms and wards: trinkets dangling on strings from the brim, paper wards on the coat.
      const string = ok(60, 0.1, 0.75);
      const charms = [ok(300, 0.4, 0.55), ok(150, 0.4, 0.5), ok(60, 0.5, 0.6), ok(20, 0.4, 0.45)];
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2 + 0.3, x = Math.sin(a) * 0.26, z = Math.cos(a) * 0.26, len = 0.08 + (i % 3) * 0.03;
        p.attach.head.add(part(cyl(0.004, 0.004, len, 3), string, [x, 0.05 - len / 2, z]));
        const charm = i % 2 ? oct(0.025) : cone(0.022, 0.05, 4);
        p.attach.head.add(part(charm, i % 4 === 0 ? glow(charms[0], 1) : charms[i % 4], [x, 0.04 - len, z], [Math.PI, 0, 0]));
      }
      const paper = ok(75, 0.25, 0.82), ink = ok(0, 0.5, 0.35);
      for (const [x, y, r] of [[0.09, 0.08, 0.15], [-0.1, -0.02, -0.2], [0.02, -0.18, 0.05]]) {
        p.attach.torso.add(part(box(0.06, 0.13, 0.01), paper, [x, y, 0.165], [0, 0, r]));
        p.attach.torso.add(part(box(0.02, 0.07, 0.012), ink, [x, y, 0.168], [0, 0, r]));
      }
      for (const sx of [-1, 1]) p.attach.torso.add(part(oct(0.03), charms[1], [sx * 0.15, 0.2, 0.12]));
    }
    return p;
  },
  attack(u, k) {
    return shell(u, k, ok(100, 0.1, 0.4), (x, y, s) => k.zone({
      x, y, radius: CLOUD.radius * s, duration: CLOUD.seconds, interval: 0.5, color: k.colors.poison,
      onTick: (z, list) => { for (const e of list) k.applyDot(e, 'poison', u.dmg(0.8), 3, u.src); },
    }));
  },
  capstones: [
    {
      id: 'whitePhosphorus', name: 'White Phosphorus', addTags: ['blazing'],
      summary: 'Finally updated his war crimes for the modern era! His poison gas is replaced with toxic white smoke that both inflicts poison and sets enemies alight.',
      ability: 'Shells dense groups of enemies. The shells leave behind clouds of white smoke that poison enemies and set them alight.',
      attack(u, k) {
        return shell(u, k, ok(90, 0.05, 0.85), (x, y, s) => k.zone({
          x, y, radius: CLOUD.radius * PHOSPHORUS.radiusMult * s, duration: CLOUD.seconds, interval: 0.5, color: ok(90, 0.04, 0.95),
          onTick: (z, list) => {
            for (const e of list) {
              k.applyDot(e, 'poison', u.dmg(0.8), 3, u.src);
              k.applyDot(e, 'burn', u.dmg(PHOSPHORUS.burn), 3, u.src);
            }
          },
        }));
      },
    },
    {
      id: 'weirdScience', name: 'Weird Science', addTags: ['occult'],
      summary: "War is hell; Why not lean into it? Unspeakable eldritch forces enter our world under the veil of his toxic clouds, seeking to take what is theirs.",
      ability: 'Shells dense groups of enemies, leaving long-lasting poison clouds. Tentacles reach out of the clouds and drag nearby enemies in.',
      attack(u, k) {
        return shell(u, k, ok(300, 0.15, 0.35), (x, y, s) => k.zone({
          x, y, radius: CLOUD.radius * s, duration: WEIRD.seconds, interval: 0.5, color: k.colors.poison,
          grabs: [], grabTimer: WEIRD.every * k.g.rng(),
          onTick: (z, list) => { for (const e of list) k.applyDot(e, 'poison', u.dmg(0.8), 3, u.src); },
          onFrame(z, dt) {
            updateGrabs(k, z, dt);
            if ((z.grabTimer -= dt) > 0) return;
            z.grabTimer = WEIRD.every;
            const held = new Set(z.grabs.map(gr => gr.e));
            const r2 = z.radius * z.radius;
            const e = k.nearest(z.x, z.y, z.radius + WEIRD.reach, o => !held.has(o) && (o.x - z.x) ** 2 + (o.y - z.y) ** 2 > r2);
            if (e) grab(k, z, e);
          },
          onEnd(z) { for (const gr of z.grabs) k.g.fx.release(gr.f); z.grabs = []; },
        }));
      },
    },
  ],
};
