// Guardian Angel (Healing, Divine): brings a fallen ally back, once every 30 seconds.
// Capstones: Vindicative (judgement on every enemy when an ally falls) and Beneficent (blessings
// that revive their holder).
import { ok, person, part, robe, torus, sphere, glow, mat, cyl, oct } from './kit.js';
import { shadow, color } from './common.js';

const COOLDOWN = 30;
// Vindicative: when any party member hits 0 HP (saved or not), every enemy is struck and catches
// holy fire, a stacking burn separate from normal burns.
const JUDGEMENT = { damage: 2, fireDps: 1.5, fireSeconds: 5, beams: 30 };
// Beneficent: while the revive is ready, every `every` seconds (divided by attack speed) blesses one
// unblessed unit for `seconds` (Enchanting stretches it, or makes it last while the angel lives).
// A blessed unit that falls is revived on the spot, separately from the angel's own revive.
const BLESSING = { every: 7, seconds: 20, heal: 2 };

/** The angel's own revive: once every COOLDOWN seconds. */
function revive(u, ally, k) {
  if (!u.alive || k.g.time - u.state.last < COOLDOWN) return false;
  u.state.last = k.g.time;
  ally.hp = 1;
  ally.invuln = 1.5;
  k.heal(ally, u.power(2), { source: u });
  k.g.fx.skyBeam(ally.x, ally.y, 0.5, color(k, 'fx.holy'), 0.6);
  k.g.hud.toast(`${u.name} saved ${ally.name}`);
  return true;
}

function animate(u) {
  const ready = u.g.time - u.state.last >= COOLDOWN;
  u.model.halo.scale.setScalar(ready ? 1 + Math.sin(u.g.time * 4) * 0.08 : 0.6);
  u.model.halo.rotation.z = u.g.time;
}

function judgement(u, k) {
  const g = k.g, enemies = k.enemiesNear(0, 0, Infinity), c = k.colors.holyFire;
  g.fx.flashDisc(u.x, u.y, g.viewRadius?.() ?? 12, c, 0.5);
  // Beams on a sample of enemies (all of them would be too many meshes).
  enemies.forEach((e, i) => { if (i < JUDGEMENT.beams) g.fx.skyBeam(e.x, e.y, 0.2, c, 0.4); });
  for (const e of enemies) {
    k.hit(e, u.dmg(JUDGEMENT.damage), u.src);
    if (!e.dead) k.applyHolyFire(e, u.dmg(JUDGEMENT.fireDps), JUDGEMENT.fireSeconds, u.src);
  }
  g.hud.toast(`${u.name}: judgement!`);
}

function bless(u, k) {
  const choices = k.g.party.units.filter(a => !a.buffs.some(b => b.stat === 'blessing'));
  if (!choices.length) return;
  const a = choices[Math.floor(k.g.rng() * choices.length)], heal = u.power(BLESSING.heal), g = k.g;
  k.buff(a, {
    key: 'blessing', stat: 'blessing', value: 0, duration: BLESSING.seconds, source: u,
    revive(target, k2) {
      target.hp = 1;
      target.invuln = 1.5;
      k2.heal(target, heal, { source: u });
      g.fx.skyBeam(target.x, target.y, 0.5, color(k2, 'fx.holy'), 0.6);
      g.hud.toast(`${target.name} refused to die`);
    },
  });
  g.fx.skyBeam(a.x, a.y, 0.25, color(k, 'fx.holy'), 0.5);
  u.face(a.x, a.y);
}

export default {
  id: 'guardianAngel', name: 'Guardian Angel', tags: ['healing', 'divine'], support: true,
  description: 'A holy being, dedicated to protecting life. Fortunately, not biblically accurate.',
  ability: 'Once every 30 seconds, when an ally falls, resurrects them and heals them a little.',
  hp: 10, hover: 0.3,
  model(g, unit) {
    const cap = unit?.capstone?.id;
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
    if (cap === 'vindicative') {
      // Golden pauldrons, and a pale aura of holy fire licking up around him.
      for (const sx of [-1, 1]) {
        p.attach.torso.add(part(sphere(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), gold, [sx * 0.2, 0.17, 0], [0, 0, sx * -0.4], [1, 0.75, 1.1]));
        p.attach.torso.add(part(torus(0.125, 0.014, 4, 14), ok(80, 0.5, 0.55), [sx * 0.2, 0.17, 0], [Math.PI / 2, sx * -0.4, 0]));
      }
      p.flames = [];
      const fire = glow(ok(95, 0.6, 0.88), 0.4);
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * Math.PI * 2;
        const f = part(oct(0.09), fire, [Math.cos(a) * 0.3, 0.15, Math.sin(a) * 0.3], [0, a, 0], [1, 2.4, 1]);
        p.flames.push(f); p.body.add(f);
      }
    }
    if (cap === 'beneficent') {
      // A shaft of sunlight falling on him from just above his head.
      p.group.add(part(cyl(0.14, 0.42, 2, 14, 1, true), glow(ok(90, 0.5, 0.92), 0.09), [0, 1, 0]));
      p.group.add(part(cyl(0.05, 0.2, 2, 10, 1, true), glow(ok(90, 0.5, 0.95), 0.12), [0, 1, 0]));
    }
    return p;
  },
  init(u) { u.state.last = -COOLDOWN; },
  animate,
  onAllyDown: revive,
  capstones: [
    {
      id: 'vindicative', name: 'Vindicative', addTags: ['blazing'],
      summary: 'A searing beacon of vengeful power. Passes judgement on all enemies when a party member is killed, even if resurrected.',
      ability: 'Once every 30 seconds, when an ally falls, resurrects them. Whenever a party member falls, even if saved, strikes every enemy and sets them alight with holy fire.',
      animate(u) {
        animate(u);
        const t = u.g.time;
        u.model.flames.forEach((f, i) => {
          const h = (t * 1.6 + i * 0.37) % 1;
          f.position.y = 0.1 + h * 0.7;
          f.scale.set(1 - h * 0.7, (2.4 - h * 1.6), 1 - h * 0.7);
        });
      },
      onAllyDown(u, ally, k) {
        if (u.alive) judgement(u, k);
        return revive(u, ally, k);
      },
    },
    {
      id: 'beneficent', name: 'Beneficent', addTags: ['enchanting'],
      summary: 'An unceasing bulwark of grace. Blesses party members with the ability to stare Death in the eyes, and simply say "No".',
      ability: 'Once every 30 seconds, when an ally falls, resurrects them. While that is ready, slowly blesses party members: a blessed unit that falls is revived on the spot.',
      update(u, k, dt) {
        if (k.g.time - u.state.last < COOLDOWN) return;
        u.state.blessTimer = (u.state.blessTimer ?? 0) - dt;
        if (u.state.blessTimer > 0) return;
        u.state.blessTimer = u.cooldown(BLESSING.every);
        bless(u, k);
      },
    },
  ],
};
