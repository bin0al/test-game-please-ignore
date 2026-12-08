// War Mage (Arcane, Demolitionist): huge magical explosions on crowds.
// Capstones: Temporal (survivors are chilled and stuck outside of time) and Harvester (kills by his
// explosions can heal the whole party).
import { ok, person, part, robe, sphere, box, staff, cone, glow, cyl, torus } from './kit.js';
import { shadow, color } from './common.js';

const BLAST = { range: 9, radius: 2.4, damage: 6, delay: 0.5 };
// Temporal: enemies a blast hits are chilled and stuck for `seconds` (bosses `bossSeconds`). While
// stuck they don't move, deal no damage and their DoTs pause (see combat.stick).
const TEMPORAL = { seconds: 5, bossSeconds: 1, chillSeconds: 2.5 };
// Harvester: each enemy his blasts kill has `chance` to heal every unit by `heal` (Healing synergies apply).
const HARVEST = { chance: 0.5, heal: 1 };

/** A delayed blast on the densest group. opts go to explode(). */
function blast(u, k, opts = {}, src = u.src) {
  const target = k.densest(u.x, u.y, u.range(BLAST.range));
  if (!target) return false;
  u.face(target.x, target.y);
  const x = target.x, y = target.y, c = opts.color ?? color(k, 'fx.arcane');
  k.g.fx.pulse(x, y, BLAST.radius * (1 + k.mods.area), c, BLAST.delay);
  k.later(BLAST.delay, () => k.explode(x, y, BLAST.radius, u.dmg(BLAST.damage), src, { ...opts, color: c }));
  return true;
}

export default {
  id: 'warMage', name: 'War Mage', tags: ['arcane', 'demolitionist'],
  description: 'Seems bored until he\'s surrounded. Watches nuclear detonation test footage several times a week; both his friends and his enemies are concerned.',
  ability: 'Targets dense groups of enemies with huge magical explosions.',
  hp: 12, defense: 0.5, cooldown: 5,
  model(g, unit) {
    const cap = unit?.capstone?.id, temporal = cap === 'temporal', harvester = cap === 'harvester';
    const steel = ok(240, 0.06, 0.55);
    const robeColor = temporal ? ok(295, 0.45, 0.38) : harvester ? ok(240, 0.04, 0.3) : ok(20, 0.6, 0.38);
    const accent = harvester ? ok(140, 0.3, 0.78) : steel;
    const p = person({ skin: harvester ? ok(75, 0.12, 0.8) : ok(45, 0.25, 0.68), torso: steel, arms: robeColor, legs: robeColor }, shadow(g));
    robe(p, robeColor, { length: 0.45, trim: accent });
    p.attach.head.add(part(sphere(0.19, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), steel, [0, 0.01, 0]));
    p.attach.head.add(part(cone(0.05, 0.22, 6), harvester ? accent : robeColor, [0, 0.27, -0.03]));
    if (harvester) {
      // More spikes: a ring of them around the helmet.
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2 + Math.PI / 6;
        p.attach.head.add(part(cone(0.035, 0.16, 5), steel, [Math.sin(a) * 0.14, 0.13, Math.cos(a) * 0.14], [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5]));
      }
    }
    for (const sx of [-1, 1]) p.attach.torso.add(part(box(0.16, 0.06, 0.2), steel, [sx * 0.2, 0.2, 0], [0, 0, sx * -0.35]));
    if (temporal) {
      // A plain clock (hands only, no numbers) in place of the orb.
      const s = staff(p, ok(30, 0.2, 0.25));
      s.add(part(cyl(0.12, 0.12, 0.025, 16), ok(60, 0.15, 0.88), [0, 0.86, 0], [Math.PI / 2, 0, 0]));
      s.add(part(torus(0.12, 0.018, 4, 16), ok(80, 0.5, 0.6), [0, 0.86, 0]));
      const hand = (len, w) => {
        const pivot = part(box(0.001, 0.001, 0.001), ok(0, 0, 0.1), [0, 0.86, 0.015]);
        pivot.add(part(box(w, len, 0.01), ok(0, 0, 0.12), [0, len / 2, 0]));
        s.add(pivot);
        return pivot;
      };
      p.clock = { minute: hand(0.1, 0.014), hour: hand(0.065, 0.02) };
      p.clock.hour.rotation.z = 2;
    } else staff(p, ok(30, 0.2, 0.25), sphere(0.1, 8, 6), glow(harvester ? ok(140, 0.85, 0.62) : ok(15, 0.75, 0.58)));
    return p;
  },
  attack(u, k) { return blast(u, k); },
  capstones: [
    {
      id: 'temporal', name: 'Temporal', addTags: ['frigid'],
      summary: "Much to his chagrin, some enemies stubbornly survived the War Mage's onslaught. After much dangerous experimentation with The Void, these survivors will be left stranded outside of time.",
      ability: 'Targets dense groups of enemies with huge explosions. Survivors are chilled and stuck outside of time: frozen in place, harmless, with their burns and poisons paused.',
      attack(u, k) {
        return blast(u, k, {
          color: color(k, 'fx.time'),
          onEnemy: e => { k.chill(e, TEMPORAL.chillSeconds); k.stick(e, TEMPORAL.seconds, TEMPORAL.bossSeconds); },
        });
      },
      animate(u) {
        const t = u.g.time;
        u.model.clock.minute.rotation.z = -t * 1.5;
        u.model.clock.hour.rotation.z = 2 - t * 0.125;
      },
    },
    {
      id: 'harvester', name: 'Harvester', addTags: ['healing'],
      summary: "After a personal crisis, the War Mage realized that all of the death and destruction he had wrought was wrong. It was a waste of life. He made a solemn promise to himself; As he continues his murderous rampage, he was going to put his foe's deaths to *much* better use.",
      ability: 'Targets dense groups of enemies with huge explosions. Each enemy they kill has a 50% chance to heal every unit by 1.',
      apply(u) { u.harvestSrc = { unit: u }; },
      attack(u, k) { return blast(u, k, { color: ok(140, 0.6, 0.6) }, u.harvestSrc); },
      onEnemyKilled(u, e, k, src) {
        if (src !== u.harvestSrc || k.g.rng() >= HARVEST.chance) return;
        k.g.fx.ring(e.x, e.y, 0.5, k.colors.heal, 0.4);
        for (const a of k.g.party.units) k.heal(a, HARVEST.heal, { silent: true, source: u });
      },
    },
  ],
};
