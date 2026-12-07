// Run rules: the knobs a level (or later, a challenge) can turn for one run, such as party size,
// which units can show up, stat changes and enemy scaling. Resolved once when a run starts, from
// game.json's `rules` and then the level's `rules` (later layers win; lists are replaced, not
// merged). Leaving a key out keeps the normal game. Bonuses are additive fractions like every
// other bonus: `"enemy": { "hp": 2 }` means +200% enemy HP, on top of Enemy Strength.
import { UNITS } from './units/index.js';
import { TAG_BY_ID, computeMods } from './tags.js';

export const MAX_PARTY_CAP = 20; // no rule or upgrade raises the party past this

export const DEFAULT_RULES = {
  maxPartySize: null,     // total party cap (at most MAX_PARTY_CAP); null = 7 + Party Size upgrades
  shopUpgrades: true,     // false: the run ignores every shop upgrade (a clean challenge)
  units: { only: null, exclude: [] },     // unit ids that can be recruited or start the run
  startTags: { only: null, exclude: [] }, // tag ids offered on the starting-tag screen
  levelUpChoices: null,   // null = game.json levelUpChoices (Unit Choices upgrades still add)
  rerolls: null,          // rerolls per run; null = game.json perRun + Reroll upgrades
  banishes: null,         // banishes per run; null = Banish upgrades
  partyMods: {},          // added to the party's mods (same keys as tags.js computeMods)
  goldGain: 0,            // added to Gold Gain
  enemy: { hp: 0, damage: 0, spawns: 0, rewards: 0 }, // added to Enemy Strength / Enemy Spawns
  relics: { only: null, exclude: [] },    // relic ids boss chests can offer
  // How level-ups work: 'normal'; 'single' (one card, no reroll, banish or skip); 'recruitsOnly'
  // (only new units, even with a full party, where taking one replaces a unit you pick; no skip).
  levelUps: 'normal',
  favoredOnly: false,     // only units with the favored tag (Tag Favor is on even if not bought)
  tagPicks: true,         // false: Tag Favor and Tag Banish are off for the run
  chooseStartUnit: false, // true: Run setup picks the starting unit (among the starting tag's units)
  maxTagTiers: false,     // true: every tag the party has counts as reaching its top tier (not Interdimensional's penalties)
  // For the dungeon crawl mode (not written yet). By default enemies live in rooms and wake when
  // the party enters, and cleared rooms stay cleared, so XP is limited and floors can't be farmed.
  dungeon: {
    enemyStream: false,   // true: enemies also trickle in from off screen, as in survival
    roomsRespawn: false,  // true: cleared rooms fill up again after the party leaves
  },
};

const LEVEL_UPS = ['normal', 'single', 'recruitsOnly'];

/**
 * Challenges: optional presets picked on the run setup screen (one at a time). Each is just a
 * rules layer on top of the level's. They don't change rewards.
 */
export const CHALLENGES = [
  { id: 'oneManArmy', name: 'One-Man Army', description: "Your party size is locked to 1, and you choose your unit. Its tags are all at their top tier (except Interdimensional).", rules: { maxPartySize: 1, chooseStartUnit: true, maxTagTiers: true } },
  { id: 'monogamist', name: 'Monogamist', description: 'Only units with your favored tag appear. Tag Favor is on for this run.', rules: { favoredOnly: true } },
  { id: 'potluck', name: 'Potluck', description: "Level-ups offer a single unit, with no reroll, banish or skip. Tag Favor and Tag Banish are off.", rules: { levelUps: 'single', tagPicks: false } },
  { id: 'swapMeat', name: 'Swap Meat', description: "Level-ups only offer new recruits, and units never level up. With a full party, a recruit replaces a unit you choose. No skipping.", rules: { levelUps: 'recruitsOnly' } },
];
export const CHALLENGE_BY_ID = Object.fromEntries(CHALLENGES.map(c => [c.id, c]));

// Mods that only the shop sets (shop.js applyShopMods), so computeMods doesn't list them.
const SHOP_ONLY_MODS = { damage: 0, maxHp: 0, defense: 0, moveSpeed: 0, pickupRange: 0, goldGain: 0 };

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over ?? {})) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

/** Problems with a rules object (unknown keys, unit ids, tag ids or mod names), as strings. */
export function checkRules(rules, where) {
  const out = [];
  if (!rules) return out;
  for (const k of Object.keys(rules)) if (!(k in DEFAULT_RULES)) out.push(`${where}: unknown rule "${k}".`);
  const unitIds = new Set(UNITS.map(u => u.id));
  for (const key of ['only', 'exclude']) {
    for (const id of rules.units?.[key] ?? []) if (!unitIds.has(id)) out.push(`${where}: rules.units.${key} names unknown unit "${id}".`);
    for (const id of rules.startTags?.[key] ?? []) if (!TAG_BY_ID[id]) out.push(`${where}: rules.startTags.${key} names unknown tag "${id}".`);
  }
  if (rules.maxPartySize > MAX_PARTY_CAP) out.push(`${where}: rules.maxPartySize ${rules.maxPartySize} is over the cap of ${MAX_PARTY_CAP}; using ${MAX_PARTY_CAP}.`);
  const mods = { ...computeMods({}), ...SHOP_ONLY_MODS };
  for (const k of Object.keys(rules.partyMods ?? {})) if (!(k in mods)) out.push(`${where}: rules.partyMods has unknown mod "${k}".`);
  for (const k of Object.keys(rules.enemy ?? {})) if (!(k in DEFAULT_RULES.enemy)) out.push(`${where}: rules.enemy has unknown key "${k}".`);
  if (rules.levelUps && !LEVEL_UPS.includes(rules.levelUps)) out.push(`${where}: rules.levelUps should be one of ${LEVEL_UPS.join(', ')}.`);
  for (const k of Object.keys(rules.dungeon ?? {})) if (!(k in DEFAULT_RULES.dungeon)) out.push(`${where}: rules.dungeon has unknown key "${k}".`);
  return out;
}

/** The rules for a run on `level` (plus a challenge's, if one is picked), with helpers for the places that read them. */
export function resolveRules(game, level, challengeId = null) {
  const r = merge(merge(merge(DEFAULT_RULES, game.rules), level.rules), CHALLENGE_BY_ID[challengeId]?.rules);
  r.challenge = CHALLENGE_BY_ID[challengeId] ?? null;
  if (r.maxPartySize != null) r.maxPartySize = Math.min(r.maxPartySize, MAX_PARTY_CAP);
  const only = r.units.only && new Set(r.units.only), exclude = new Set(r.units.exclude ?? []);
  r.unitAllowed = def => (!only || only.has(def.id)) && !exclude.has(def.id);
  const tagOnly = r.startTags.only && new Set(r.startTags.only), tagExclude = new Set(r.startTags.exclude ?? []);
  // A starting tag needs at least one recruitable unit that has it.
  const relicOnly = r.relics.only && new Set(r.relics.only), relicExclude = new Set(r.relics.exclude ?? []);
  r.relicAllowed = relic => (!relicOnly || relicOnly.has(relic.id)) && !relicExclude.has(relic.id);
  r.startTagAllowed = id => (!tagOnly || tagOnly.has(id)) && !tagExclude.has(id) && UNITS.some(u => r.unitAllowed(u) && u.tags.includes(id));
  return r;
}

/** Adds the rules' party mods into a freshly computed mods object. */
export function applyRuleMods(mods, rules) {
  for (const [k, v] of Object.entries(rules?.partyMods ?? {})) {
    if (typeof v === 'number') mods[k] = (mods[k] ?? 0) + v;
    else mods[k] = v; // flags (true/false) replace
  }
  return mods;
}
