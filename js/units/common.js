// Attack patterns shared by several units.
import { ok } from './kit.js';

export const shadow = g => g.data.color('shadow').three;
export const color = (k, key) => k.g.data.color(key).three;

/**
 * Enchanting units: every cooldown, give one ally that attacks (and doesn't have this
 * enchantment yet) the enchantment for `seconds`. value(u) is its strength.
 */
export function enchanter(type, value, seconds, fxColor) {
  return (u, k) => {
    const allies = k.g.party.units.filter(a => a !== u && !a.def.support && !a.enchant(type));
    if (!allies.length) return false;
    const a = allies[Math.floor(k.g.rng() * allies.length)];
    k.buff(a, { key: `enchant:${type}`, stat: 'enchant', enchant: type, value: value(u), duration: seconds, source: u });
    k.g.fx.beam(u.x, u.y, a.x, a.y, 0.06, fxColor(k), 0.3);
    u.face(a.x, a.y);
    return true;
  };
}

/** Straight shot from the unit toward an enemy. */
export function shoot(u, k, target, spec) {
  u.face(target.x, target.y);
  return k.projectile({ x: u.x, y: u.y, angle: Math.atan2(target.y - u.y, target.x - u.x), ...spec });
}

/** Random hue color, for things that should look unpredictable. */
export const randomHue = (k, s = 0.6, l = 0.72) => ok(k.g.rng() * 360, s, l);
