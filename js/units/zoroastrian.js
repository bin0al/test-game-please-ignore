// Zoroastrian (Occult, Blazing): sacred fire anywhere on the field.
// Capstones: Pure Soul (fire four times as often on five enemies at once, burns twice as hard) and
// Tainted Soul (his fire, and his retribution, arc into chained lightning that spreads the flames).
import { ok, person, part, robe, cyl, oct, glow, haze } from './kit.js';
import { shadow } from './common.js';

const FIRE = { damage: 2.5, burnDps: 1.2, burnSeconds: 3, cooldown: 2.2 };
const RETRIBUTION = { burnDps: 1.5, burnSeconds: 4 };
// Pure Soul: `rate` times as often; hits the target and its `extra` nearest enemies; every burn he
// causes (attack and retribution) is `burnMult` times as strong.
const PURE = { rate: 4, extra: 4, burnMult: 2, nearRadius: 6 };
// Tainted Soul: lightning chains from each enemy his fire strikes, and (on retribution) from every
// enemy on the field, setting everything it reaches alight. Only the first `fxChains` of a
// retribution are drawn, to keep big crowds cheap.
const TAINTED = { chainDamage: 1, hops: 2, reach: 3, fxChains: 25 };

const DEEP_BLUE = () => ok(255, 0.75, 0.45);

/** A target anywhere on the field, favoring enemies already suffering. */
const pick = (u, k) => k.random(u.x, u.y, Infinity, en => k.hasDot(en)) ?? k.random(u.x, u.y, Infinity);

function ignite(u, k, e, burnMult = 1, color = k.colors.burn) {
  k.g.fx.flashDisc(e.x, e.y, 0.7, color, 0.35);
  k.g.fx.skyBeam(e.x, e.y, 0.18, color, 0.25);
  k.hit(e, u.dmg(FIRE.damage), u.src);
  if (!e.dead) k.applyDot(e, 'burn', u.dmg(FIRE.burnDps) * burnMult, FIRE.burnSeconds, u.src);
}

/** Tainted Soul: a burning chain from `from`. */
function taintedChain(u, k, from, noFx = false) {
  k.chain(from, u.dmg(TAINTED.chainDamage), TAINTED.hops, TAINTED.reach, u.src, {
    color: DEEP_BLUE(), noFx,
    onHit: e => k.applyDot(e, 'burn', u.dmg(FIRE.burnDps), FIRE.burnSeconds, u.src),
  });
}

function retribution(u, k, burnMult = 1) {
  for (const e of k.enemiesNear(0, 0, Infinity)) k.applyDot(e, 'burn', u.dmg(RETRIBUTION.burnDps) * burnMult, RETRIBUTION.burnSeconds, u.src);
  k.g.hud.toast(`${u.name}: retribution!`);
}

export default {
  id: 'zoroastrian', name: 'Zoroastrian', tags: ['occult', 'blazing'],
  description: "Believer in the purifying strength of fire, worshipper of Ahura Mazda. Doesn't drive Japanese cars.",
  ability: 'Sets random enemies ablaze, anywhere on the field, favoring those already suffering. When a teammate dies, sets every enemy alight.',
  hp: 9, cooldown: FIRE.cooldown,
  model(g, unit) {
    const cap = unit?.capstone?.id, tainted = cap === 'taintedSoul';
    const cloth = tainted ? ok(250, 0.04, 0.5) : ok(80, 0.08, 0.9);
    const p = person({ skin: ok(55, 0.3, 0.7), torso: cloth, arms: cloth, legs: tainted ? ok(250, 0.04, 0.45) : ok(80, 0.08, 0.85) }, shadow(g));
    robe(p, tainted ? ok(250, 0.04, 0.48) : ok(80, 0.08, 0.88), { length: 0.5, trim: tainted ? ok(250, 0.1, 0.3) : ok(70, 0.5, 0.6) });
    p.attach.head.add(part(cyl(0.15, 0.17, 0.12, 10), tainted ? ok(250, 0.04, 0.55) : ok(80, 0.08, 0.92), [0, 0.13, 0]));
    const flame = part(oct(0.09), glow(tainted ? DEEP_BLUE() : ok(55, 0.85, 0.68)), [0, 0.16, 0], [0, 0, 0], [1, 1.6, 1]);
    p.attach.handL.add(flame);
    p.flame = flame;
    if (cap === 'pureSoul') {
      // Sunlight falling on him from just above his head.
      p.group.add(haze(cyl(0.14, 0.42, 2, 14, 1, true), ok(75, 0.6, 0.85), 0.1, [0, 1, 0]));
      p.group.add(haze(cyl(0.05, 0.2, 2, 10, 1, true), ok(80, 0.6, 0.92), 0.13, [0, 1, 0]));
    }
    return p;
  },
  animate(u) { u.model.flame.rotation.y = u.g.time * 5; u.model.flame.scale.y = 1.5 + Math.sin(u.g.time * 13) * 0.25; },
  attack(u, k) {
    const e = pick(u, k);
    if (!e) return false;
    ignite(u, k, e);
    return true;
  },
  onAllyDied(u, ally, k) { retribution(u, k); },
  capstones: [
    {
      id: 'pureSoul', name: 'Pure Soul', addTags: ['divine'],
      summary: 'A true adherent, almost a peer of the Ahura; His dedication is unmatched, his faith is unshakeable, and his war against the darkness is just beginning.',
      ability: 'Rapidly sets random enemies ablaze, along with the 4 enemies nearest each. His burns are twice as strong. When a teammate dies, sets every enemy alight.',
      cooldown: FIRE.cooldown / PURE.rate,
      attack(u, k) {
        const e = pick(u, k);
        if (!e) return false;
        const near = k.nearestN(e.x, e.y, PURE.nearRadius, PURE.extra, o => o !== e);
        for (const t of [e, ...near]) ignite(u, k, t, PURE.burnMult);
        return true;
      },
      onAllyDied(u, ally, k) { retribution(u, k, PURE.burnMult); },
    },
    {
      id: 'taintedSoul', name: 'Tainted Soul', addTags: ['discharging'],
      summary: "Touched by Ahriman, this former adherent has turned against the light. His misdirected wrath is nearly as powerful as his lost faith; It's certainly more dangerous.",
      ability: 'Sets random enemies ablaze; lightning chains from each one, setting more enemies alight. When a teammate dies, sets every enemy alight and lightning chains from all of them.',
      attack(u, k) {
        const e = pick(u, k);
        if (!e) return false;
        ignite(u, k, e, 1, DEEP_BLUE());
        taintedChain(u, k, e); // arcs on even if the fire killed it
        return true;
      },
      onAllyDied(u, ally, k) {
        retribution(u, k);
        k.enemiesNear(0, 0, Infinity).forEach((e, i) => { if (!e.dead) taintedChain(u, k, e, i >= TAINTED.fxChains); });
      },
    },
  ],
};
