// Tags and their synergy buffs. A tier turns on once the party has that many unique units with
// the tag (2, 3, 4), and every reached tier stays on. Source: docs/units/tag_details.csv.
//
// Unless a buff names its tag ("Arcane units ..."), it helps the whole party. computeMods()
// turns tag counts into one flat object of numbers that the rest of the game reads.

export const TIER_COUNTS = [2, 3, 4];

export const TAGS = [
  {
    id: 'occult', name: 'Occult',
    description: "Initiated into the secret rules governing reality. Some think they're all-knowing. Some simply believe they're mad. The Occultist knows they can only be both.",
    tiers: ['+1 free reroll for each new unit recruited', 'Drops glow, and arrows point to drops off-screen', '+2 choices when picking units'],
  },
  {
    id: 'healing', name: 'Healing',
    description: "Oath-bound to do no harm. I'm sure enabling others to do harm is fine, though.",
    tiers: ['+50% healing', '+100% healing', 'Healing can overheal units up to 150% max HP'],
  },
  {
    id: 'interdimensional', name: 'Interdimensional',
    description: 'Completely alien, yet somehow, familiar. Has to be the center of attention. Their references are out of control, everyone knows that.',
    tiers: ['Interdimensional units −10% damage', 'Interdimensional units −20% damage', 'Interdimensional units −50% max HP'],
  },
  {
    id: 'blazing', name: 'Blazing',
    description: 'Uses the power of fire to burn away those who oppose them. Never successfully convicted of arson.',
    tiers: ['+50% DoT damage', '+100% DoT duration', 'Reapplying a DoT adds to its duration (up to double)'],
  },
  {
    id: 'frigid', name: 'Frigid',
    description: 'Channels the cold to slow their enemies into irrelevance. Works in HVAC/R, never shuts up about it.',
    tiers: ['Chilled enemies are 20% slower', 'Chilled enemies take +20% damage', 'Chill stacks up to 5 times'],
  },
  {
    id: 'discharging', name: 'Discharging',
    description: 'Strikes with electricity, melting groups of foes with raw power. Phone always at 100%.',
    tiers: ['Chains hit +2 enemies', '+50% chain distance', 'Chains hit +2 enemies'],
  },
  {
    id: 'arcane', name: 'Arcane',
    description: "Trained in the art of magical combat. Has read half of The University's library. Accustomed to being bullied by peers.",
    tiers: ['Arcane units +30% attack speed', 'Arcane units +40% damage', '+40% XP gained'],
  },
  {
    id: 'demolitionist', name: 'Demolitionist',
    description: 'Liberal use of explosives can solve most, if not all, problems. The rest can be taken care of by a well-written manifesto.',
    tiers: ['+30% area', '+50% attack range', 'Demolitionist blasts split into 5 smaller blasts, scattered over a slightly larger area'],
  },
  {
    id: 'divine', name: 'Divine',
    description: "Strength through purity. Just don't let them talk about politics.",
    tiers: ['Units regenerate 6 HP per minute', 'Every 30s, units are cleansed of debuffs and DoTs', 'A unit that gets hit instantly resets its attack cooldown'],
  },
  {
    id: 'ballistic', name: 'Ballistic',
    description: 'Wants to talk about their guns. Wants to tinker with their guns. Have they mentioned how much they\'re into guns?',
    tiers: ['+20% attack speed', '+50% attack range', 'Ballistic units reload 80% faster'],
  },
  {
    id: 'enchanting', name: 'Enchanting',
    description: 'Helps others achieve their full potential. Working on their codependence (unsuccessfully).',
    tiers: ['+30% buff duration', '+30% buff strength', 'Buffs last until the unit that cast them dies or leaves'],
  },
  {
    id: 'poison', name: 'Poison',
    description: 'Has a plethora of toxic compounds, from countless sources. Weirdly, always seems to have spare cash and friends stopping by to visit.',
    tiers: ['+50% DoT damage', 'Enemies with a DoT take +50% damage from other hits', 'DoTs tick 50% faster'],
  },
];

export const TAG_BY_ID = Object.fromEntries(TAGS.map(t => [t.id, t]));

/** Highest tier reached (0 = none, 1..3) for a tag count. */
export const tierFor = count => TIER_COUNTS.filter(c => count >= c).length;

/** Everything the tag synergies change, as plain numbers and flags. */
export function computeMods(counts) {
  const t = id => tierFor(counts[id] ?? 0);
  const m = {
    freeRerollPerRecruit: t('occult') >= 1 ? 1 : 0,
    highlightDrops: t('occult') >= 2,
    extraChoices: t('occult') >= 3 ? 2 : 0,

    healing: (t('healing') >= 1 ? 0.5 : 0) + (t('healing') >= 2 ? 1 : 0),
    overhealCap: t('healing') >= 3 ? 1.5 : 1,

    interdimensionalDamage: (t('interdimensional') >= 1 ? -0.1 : 0) + (t('interdimensional') >= 2 ? -0.2 : 0),
    interdimensionalHp: t('interdimensional') >= 3 ? -0.5 : 0,

    dotDamage: (t('blazing') >= 1 ? 0.5 : 0) + (t('poison') >= 1 ? 0.5 : 0),
    dotDuration: t('blazing') >= 2 ? 1 : 0,
    dotExtends: t('blazing') >= 3,
    dotVulnerability: t('poison') >= 2 ? 0.5 : 0,
    dotTickRate: t('poison') >= 3 ? 0.5 : 0,

    chillSlow: t('frigid') >= 1 ? 0.2 : 0,
    chillVulnerability: t('frigid') >= 2 ? 0.2 : 0,
    chillMaxStacks: t('frigid') >= 3 ? 5 : 1,

    chainExtra: (t('discharging') >= 1 ? 2 : 0) + (t('discharging') >= 3 ? 2 : 0),
    chainRange: t('discharging') >= 2 ? 0.5 : 0,

    arcaneAttackSpeed: t('arcane') >= 1 ? 0.3 : 0,
    arcaneDamage: t('arcane') >= 2 ? 0.4 : 0,
    xpGain: t('arcane') >= 3 ? 0.4 : 0,

    area: t('demolitionist') >= 1 ? 0.3 : 0,
    range: (t('demolitionist') >= 2 ? 0.5 : 0) + (t('ballistic') >= 2 ? 0.5 : 0),
    demolitionistSplit: t('demolitionist') >= 3,

    regenPerMinute: t('divine') >= 1 ? 6 : 0,
    cleanseEverySeconds: t('divine') >= 2 ? 30 : 0,
    hitResetsCooldown: t('divine') >= 3,

    attackSpeed: t('ballistic') >= 1 ? 0.2 : 0,
    ballisticReload: t('ballistic') >= 3 ? -0.8 : 0,

    buffDuration: t('enchanting') >= 1 ? 0.3 : 0,
    buffStrength: t('enchanting') >= 2 ? 0.3 : 0,
    permanentBuffs: t('enchanting') >= 3,
  };
  return m;
}
