// Glorious Sunface (Interdimensional, Divine): golden rings that spin in place. A nod, not a copy.
// Capstones: Shattered (flail of rings, golden circles when hit) and Perfect (a homing orb of light).
import * as THREE from 'three';
import { ok, person, part, cyl, cone, box, glow, torus, oct, sphere, group, haze } from './kit.js';
import { shadow } from './common.js';

const GOLD = () => ok(80, 0.7, 0.72);

// Shattered: flail swings 1-3s apart (before attack speed), hitting a golden arc in front of him.
// Being hit sends a wave of golden circles toward the attacker, laid out as a flower of life (19
// circles), at most once every `retaliateEvery` seconds (divided by attack speed).
const FLAIL = { reach: 2.4, arc: 2.4, damage: 3, minSeconds: 1, maxSeconds: 3 };
const FLOWER = { radius: 0.75, damage: 1, waveSeconds: 0.6, retaliateEvery: 2.5 };
// Perfect: a slow orb of light that homes in on the toughest enemy, piercing everything, and sprays
// small homing bolts at random enemies while it lasts.
const ORB = { range: 10, speed: 3, turn: 2.5, seconds: 4, damage: 3, rehit: 0.5, cooldown: 4.5 };
const SPARK = { every: 0.15, range: 7, speed: 12, turn: 8, damage: 0.4 };

/** The mask disc with its bottom quarter snapped off along a jagged line (faces +z). */
function brokenDisc(r, depth) {
  const cut = -r * 0.5, start = -Math.asin(0.5), end = Math.PI + Math.asin(0.5);
  const shape = new THREE.Shape();
  shape.moveTo(Math.cos(start) * r, cut);
  shape.absarc(0, 0, r, start, end, false);
  // Jagged break back across the bottom.
  [[-0.08, 0.6], [-0.03, 0.3], [0.02, 0.7], [0.07, 0.35]].forEach(([x, k]) => shape.lineTo(x * r / 0.15, cut + (k - 0.5) * r * 0.25));
  shape.lineTo(Math.cos(start) * r, cut);
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 14 });
}

function animate(u, dt) {
  u.state.idle = u.moving > 0.2 ? 0 : (u.state.idle ?? 0) + dt;
  u.model.pose = u.state.idle > 1.5 ? 'tpose' : 'walk';
}

/** Circle centers of a flower of life (19 circles, radius r), nearest the origin first along +x. */
function flowerOfLife(r) {
  const out = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const x = (i + j / 2) * r, y = j * Math.sqrt(3) / 2 * r;
    if (Math.hypot(x, y) <= 2 * r + 1e-6) out.push([x, y]);
  }
  return out;
}

function retaliate(u, k, source) {
  const g = k.g;
  if (g.time - (u.state.lastRetaliate ?? -99) < u.cooldown(FLOWER.retaliateEvery)) return;
  u.state.lastRetaliate = g.time;
  const angle = source ? Math.atan2(source.y - u.y, source.x - u.x) : u.facing;
  const r = FLOWER.radius * (1 + k.mods.area), c = Math.cos(angle), s = Math.sin(angle);
  const cx = u.x + c * (2 * r + 0.3), cy = u.y + s * (2 * r + 0.3), gold = GOLD();
  const circles = flowerOfLife(r).map(([x, y]) => ({ x: cx + x * c - y * s, y: cy + x * s + y * c }));
  const dist = p => Math.hypot(p.x - u.x, p.y - u.y);
  const near = Math.min(...circles.map(dist)), far = Math.max(...circles.map(dist));
  for (const p of circles) {
    // Each circle appears in turn, outward from him: a wave of golden circles.
    k.later((dist(p) - near) / (far - near) * FLOWER.waveSeconds, () => {
      g.fx.pulse(p.x, p.y, r, gold, 0.7);
      g.fx.flashDisc(p.x, p.y, r, gold, 0.3);
      for (const e of k.enemiesNear(p.x, p.y, r)) k.hit(e, u.dmg(FLOWER.damage), u.src);
    });
  }
}

function flail(u, k) {
  const target = k.nearest(u.x, u.y, FLAIL.reach);
  if (!target) return false;
  u.face(target.x, target.y);
  const angle = Math.atan2(target.y - u.y, target.x - u.x), gold = GOLD();
  k.g.fx.swing(u.x, u.y, angle, FLAIL.arc, FLAIL.reach, gold);
  for (const e of k.enemiesNear(u.x, u.y, FLAIL.reach + 0.5)) {
    const d = Math.hypot(e.x - u.x, e.y - u.y);
    let da = Math.atan2(e.y - u.y, e.x - u.x) - angle;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (d <= FLAIL.reach + e.radius && Math.abs(da) <= FLAIL.arc / 2) k.hit(e, u.dmg(FLAIL.damage), u.src);
  }
  return true;
}

function orb(u, k) {
  const target = k.strongest(u.x, u.y, u.range(ORB.range));
  if (!target) return false;
  u.face(target.x, target.y);
  const gold = ok(85, 0.6, 0.85), spark = GOLD();
  k.projectile({
    x: u.x, y: u.y, angle: Math.atan2(target.y - u.y, target.x - u.x), speed: ORB.speed, life: ORB.seconds,
    shape: 'orb', color: gold, scale: 2.2, hitRadius: 0.4, pierce: Infinity, rehitSeconds: ORB.rehit, ignoreWalls: true, height: 0.9,
    lock: target, sparkTimer: 0,
    steer(p, dt) {
      if (!p.lock || p.lock.dead) p.lock = k.strongest(p.x, p.y, u.range(ORB.range));
      if (p.lock) k.turnToward(p, p.lock.x, p.lock.y, ORB.turn, dt);
      if ((p.sparkTimer -= dt) > 0) return;
      p.sparkTimer = u.cooldown(SPARK.every);
      const e = k.random(p.x, p.y, SPARK.range);
      if (!e) return;
      k.projectile({
        x: p.x, y: p.y, angle: Math.atan2(e.y - p.y, e.x - p.x) + (k.g.rng() - 0.5) * 1.5, speed: SPARK.speed, life: 1,
        shape: 'orb', color: spark, scale: 0.45, ignoreWalls: true, height: 0.9, lock: e,
        steer(q, dt2) { if (!q.lock.dead) k.turnToward(q, q.lock.x, q.lock.y, SPARK.turn, dt2); },
        onHit(_, h) { k.hit(h, u.dmg(SPARK.damage), u.src); },
      });
    },
    onHit(_, e) { k.hit(e, u.dmg(ORB.damage), u.src); },
  });
  return true;
}

export default {
  id: 'gloriousSunface', name: 'Glorious Sunface', tags: ['interdimensional', 'divine'],
  description: 'A holy man in rags. Keeps assuming a T-pose, and staring expectantly for some sort of response.',
  ability: 'Throws a golden ring at the nearest enemy. The ring lingers, spinning in place and hitting repeatedly.',
  hp: 14, cooldown: 2.4,
  model(g, unit) {
    const cap = unit?.capstone?.id, shattered = cap === 'shattered', perfect = cap === 'perfect';
    const skin = shattered ? ok(45, 0.22, 0.48) : perfect ? ok(60, 0.35, 0.72) : ok(50, 0.3, 0.6);
    const gold = perfect ? ok(85, 0.75, 0.8) : ok(80, 0.65, 0.7);
    const rag = shattered ? ok(55, 0.1, 0.3) : perfect ? ok(70, 0.15, 0.62) : ok(60, 0.12, 0.45);
    const p = person({ skin, torso: skin, arms: skin, legs: skin }, shadow(g));
    p.body.add(part(cyl(0.16, 0.19, 0.16, 8), rag, [0, 0.5, 0]));
    // Sun mask: a disc ringed with rays. Shattered's has its bottom quarter broken away.
    const rays = new Array(12).fill(0).map((_, i) => i / 12 * Math.PI * 2)
      .filter(a => !shattered || Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2))) > Math.PI / 4 + 0.01)
      .map(a => part(cone(0.035, 0.14, 4), gold, [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.15], [0, 0, a - Math.PI / 2]));
    p.attach.head.add(shattered ? part(brokenDisc(0.15, 0.04), glow(gold, 1), [0, 0, 0.14])
      : part(cyl(0.15, 0.15, 0.04, 14), glow(gold, 1), [0, 0, 0.16], [Math.PI / 2, 0, 0]), ...rays);
    for (const sx of [-1, 1]) p.attach.head.add(part(box(0.05, 0.015, 0.01), ok(0, 0, 0.1), [sx * 0.055, 0.03, 0.185]));
    if (shattered) {
      // Golden tattoos: bands around the chest and hips, marks on the brow.
      for (const [y, r] of [[0.1, 0.155], [-0.05, 0.16]]) p.attach.torso.add(part(torus(r, 0.012, 3, 14), gold, [0, y, 0], [Math.PI / 2, 0, 0]));
      for (const sx of [-1, 1]) p.attach.torso.add(part(box(0.02, 0.14, 0.01), gold, [sx * 0.07, 0.03, 0.15]));
      p.attach.head.add(part(box(0.1, 0.012, 0.01), gold, [0, 0.11, 0.13], [-0.6, 0, 0]));
      // Flail: a short haft, a chain and three golden rings.
      const flailGroup = group(
        part(cyl(0.025, 0.025, 0.3, 6), ok(40, 0.3, 0.3), [0, 0.05, 0.04], [0.4, 0, 0]),
        part(cyl(0.008, 0.008, 0.28, 4), ok(80, 0.1, 0.5), [0, -0.12, 0.12], [0.4, 0, 0]),
      );
      for (let i = 0; i < 3; i++) flailGroup.add(part(torus(0.07, 0.014, 4, 14), glow(gold, 1), [0, -0.3, 0.17], [0.3 + i * 0.9, i * 1.1, 0]));
      p.attach.handR.add(flailGroup);
    }
    if (perfect) {
      // Sparkles: glints around him that twinkle (see the capstone's animate).
      p.sparkles = [];
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * Math.PI * 2;
        const s = part(oct(0.035), glow(ok(90, 0.5, 0.95), 0.95), [Math.cos(a) * 0.38, 0.35 + (i % 3) * 0.35, Math.sin(a) * 0.38]);
        p.sparkles.push(s); p.body.add(s);
      }
      p.body.add(haze(sphere(0.48, 10, 8), ok(85, 0.5, 0.85), 0.12, [0, 0.7, 0], [0, 0, 0], [1, 1.3, 1]));
    }
    return p;
  },
  animate,
  castPose: false,
  attack(u, k) {
    const target = k.nearest(u.x, u.y, u.range(7));
    if (!target) return false;
    u.face(target.x, target.y);
    const tx = target.x, ty = target.y, gold = GOLD();
    const radius = 0.9 * (1 + k.mods.area);
    k.projectile({
      x: u.x, y: u.y, angle: Math.atan2(ty - u.y, tx - u.x), speed: 11, life: 2, shape: 'ring', color: gold, pierce: Infinity, spin: 9,
      steer(p) {
        if ((p.x - tx) ** 2 + (p.y - ty) ** 2 > 0.3 ** 2 && p.t < 1.5) return;
        p.dead = true;
        k.projectile({
          x: p.x, y: p.y, speed: 0, life: 1.6, shape: 'ring', color: gold, scale: radius / 0.34, height: 0.3, spin: 14,
          pierce: Infinity, rehitSeconds: 0.25, hitRadius: radius, ignoreWalls: true,
          onHit(_, e) { k.hit(e, u.dmg(0.8), u.src); },
        });
      },
      onHit(_, e) { k.hit(e, u.dmg(1), u.src); },
    });
    return true;
  },
  capstones: [
    {
      id: 'shattered', name: 'Shattered', addTags: ['occult'],
      summary: "He has seen that which wasn't meant to be understood, and his faith didn't survive. Brutalizes his enemies with a golden flail of rings, and retaliates with an eruption of golden circles when hit.",
      ability: 'Swings a golden flail at close enemies, at an unsteady pace. When hit, sends a wave of golden circles toward the attacker.',
      castPose: true,
      cooldown: (u, k) => FLAIL.minSeconds + k.g.rng() * (FLAIL.maxSeconds - FLAIL.minSeconds),
      attack: flail,
      onHurt(u, dmg, source, k) { retaliate(u, k, source); },
    },
    {
      id: 'perfect', name: 'Perfect', addTags: ['arcane'],
      summary: "He has seen that which wasn't meant to be understood, and now knows what must be done. His righteous pursuit of this noble goal empowers him with abilities no mortal should possess.",
      ability: 'Sends a slow orb of light after the toughest enemy. It passes through everything in its way, and rapidly fires small homing bolts at random enemies.',
      cooldown: ORB.cooldown,
      attack: orb,
      animate(u, dt) {
        animate(u, dt);
        const t = u.g.time;
        u.model.sparkles.forEach((s, i) => {
          s.scale.setScalar(Math.max(0.05, Math.sin(t * 3 + i * 2.3)) * 1.2);
          s.rotation.y = t * 2 + i;
        });
      },
    },
  ],
};
