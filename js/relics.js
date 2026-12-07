// Relics: run-long buffs chosen from boss chests (data/relics.json). Each relic has a rarity, whose
// weight sets how often it is rolled, and `mods` that add to the party's mods like a synergy tier.
// The run's relics are a list of ids in g.relics (repeats stack). Run rules can narrow the pool
// (`relics.only` / `relics.exclude`), so modes and challenges can offer their own sets.
import { computeMods } from './tags.js';

// Mods only the shop or relics set, so computeMods doesn't list them.
export const EXTRA_MODS = ['damage', 'maxHp', 'defense', 'moveSpeed', 'pickupRange', 'goldGain'];

/** Content problems in data/relics.json, as strings. */
export function checkRelics(data, colors) {
  const out = [], known = new Set([...Object.keys(computeMods({})), ...EXTRA_MODS]);
  for (const [id, r] of Object.entries(data.rarities)) {
    if (!(r.weight >= 0)) out.push(`relics.json: rarity "${id}" needs a weight.`);
    if (r.color && !colors[r.color]) out.push(`relics.json: rarity "${id}" uses unknown palette color "${r.color}".`);
  }
  const ids = new Set();
  for (const r of data.relics) {
    if (ids.has(r.id)) out.push(`relics.json: duplicate relic id "${r.id}".`);
    ids.add(r.id);
    if (!data.rarities[r.rarity]) out.push(`relics.json: relic "${r.id}" has unknown rarity "${r.rarity}".`);
    for (const k of Object.keys(r.mods ?? {})) if (!known.has(k)) out.push(`relics.json: relic "${r.id}" has unknown mod "${k}".`);
  }
  return out;
}

/** Adds the run's relics into a freshly computed mods object. */
export function applyRelicMods(mods, relics, relicById) {
  for (const id of relics ?? []) {
    for (const [k, v] of Object.entries(relicById[id]?.mods ?? {})) {
      if (typeof v === 'number') mods[k] = (mods[k] ?? 0) + v;
      else mods[k] = v;
    }
  }
  return mods;
}

/**
 * Up to n different relics for a chest: a rarity is rolled by weight (among rarities that still
 * have relics to give), then a relic of that rarity. `allowed(relic)` filters the pool.
 */
export function rollRelics(g, n, allowed) {
  const { rarities, relics } = g.data.relics, out = [];
  let pool = relics.filter(allowed);
  while (out.length < n && pool.length) {
    const tiers = Object.entries(rarities).filter(([id]) => pool.some(r => r.rarity === id));
    let roll = g.rng() * tiers.reduce((a, [, t]) => a + t.weight, 0), tier = tiers[tiers.length - 1][0];
    for (const [id, t] of tiers) { roll -= t.weight; if (roll < 0) { tier = id; break; } }
    const some = pool.filter(r => r.rarity === tier), pick = some[Math.floor(g.rng() * some.length)];
    out.push(pick);
    pool = pool.filter(r => r !== pick);
  }
  return out;
}
