# Content schema

Everything a designer can change lives in `data/`. The game checks cross-references on load and
prints problems to the browser console as `[content]` warnings (a note in the corner says how many).

| File | What it holds |
|---|---|
| `game.json` | Item slots, level-up choices, rerolls (`levelUpRerolls`: `unlimited`, or `perRun` count), XP curve, XP gems, touch steering, trigger depth limit, camera, debug keys |
| `stats.json` | Player stats and how each one changes attacks |
| `palette.json` | Named colors in okhsl `[hue°, saturation, lightness]` |
| `statuses.json` | Status effects (poison, burn) |
| `enemies.json` | Enemy types, including `dropChance` (0–1) for item drops |
| `drops.json` | Item drops: the drop table and what each pickup does |
| `characters.json` | Playable characters, base stats, `baseMoveSpeed`, `basePickupRange`, starting items |
| `levels/<id>.json` | Map image, color legend, tile types, spawn timeline |
| `maps/<id>.png` | One pixel per tile, read through the level's legend |
| `items/index.json` | List of item files to load |
| `items/<id>.json` | One weapon or passive each |

## Numbers and stacking

- HP and damage can be fractional.
- Every bonus of one kind stacks additively. A numeric param ends up as
  `(base + all adds) × (1 + all percents) ÷ (1 + all divides)`, where adds and percents come from
  the item's upgrade path **and** the player's stats together. Two +10% damage sources make +20%.
- Attack Speed divides cooldowns: +100% attack speed means half the cooldown.
- Defense and armor are flat: subtracted from each hit, but a hit above 1 damage always deals at
  least 1. Hits of 1 or less ignore defense.

## Stats (`stats.json`)

```json
{ "id": "damage", "name": "Damage", "format": "percent",
  "affectsAttacks": [ { "requiresTag": "Damage", "param": "damage", "op": "percent" } ] }
```

`format` is `percent` (stored as a fraction, 0.1 = 10%), `number` or `perMinute`.
`affectsAttacks` says which attack param a stat changes, with `op` `add`, `percent` or `divide`,
optionally only for attacks carrying `requiresTag`. Stats without it (HP, Regen, Defense, Move
Speed, Pickup Range) apply to the player directly. Move Speed and Pickup Range are percent bonuses
on the character's `baseMoveSpeed` and `basePickupRange`.

## Items (`items/<id>.json`)

Weapons and passives share one format; `category` (`weapon` or `passive`) only decides which slot
they use.

```json
{
  "id": "excalibur", "name": "Excalibur", "category": "weapon",
  "forms":    { "<formId>": { ...form... } },
  "upgrades": [ { ...upgrade... } ]
}
```

### Forms

A form is one version of an item (Excalibur, Zweihander, Cutlass...). Forms can `extends` another
form: objects merge key by key, arrays and plain values replace, and `null` deletes a key.

| Key | Meaning |
|---|---|
| `name`, `description` | Shown on cards and in the pause menu |
| `tags` | Shown to the player; also the default tags of the form's attacks |
| `attacks` | Map of attack id → attack |
| `triggers` | List of triggers (see below) |

### Upgrades

Upgrades form a tree through `requires`. Every branch of a split is offered as its own card, and
picking one closes off its siblings.

| Key | Meaning |
|---|---|
| `id` | Stable id. Exactly one upgrade per item has no `requires`: that is level 1 |
| `level` | Must be one more than the upgrade it requires |
| `requires` | The upgrade this one follows |
| `setForm` | Switch to this form |
| `description` | Card text (split cards show the form's description instead) |
| `modify` | `[{ "attack": "<id>" or "trigger": "<id>", "param": "a.b.c", "op": "add"/"percent"/"set", "value": n }]` |
| `stats` | `[{ "stat": "<id>", "value": n }]` added to the player while the item is owned |

Modifiers from every upgrade on the path **stay** after a form switch. A modifier for an attack the
current form doesn't have does nothing. That's how Smite's "+1 strike" stops applying once it becomes
Soul Burst (Soul Burst's attack has a different id).

### Attacks

| Key | Used by | Meaning |
|---|---|---|
| `pattern` | all | `swing`, `thrust`, `projectile`, `strike`, `beam`, `sweepBeam`, `zone`, `summon` |
| `activation` | all | `cooldown` (fires on its own), `triggered` (only via `spawnAttack`), `summonAttack` (fired by the item's summon), `persistent` (summons) |
| `cooldown`, `damage` | most | Seconds; damage per hit |
| `tags` | all | Defaults to the form's tags. Stats check these |
| `targeting` | targeted | `{ "priority": "nearest" / "highestHp" / "random", "skipIfStatus": "<statusId>" }` |
| `targetRange` | targeted | How far it looks for targets |
| `requiresTarget` | targeted | If true, waits when nothing is in range instead of firing at nothing |
| `range`, `arcDegrees` | swing | Reach and arc width |
| `range`, `width` | thrust, beam | Length and thickness |
| `count`, `speed`, `pierce`, `lifetimeSeconds`, `spreadDegrees` | projectile | Each projectile takes the next-best distinct target; extras fan out by `spreadDegrees` |
| `count` | strike | Number of enemies struck |
| `explode` | projectile | `{ "radius", "damageMultiplier", "applyStatus" }` |
| `pierce` | beam | Enemies passed through (it hits pierce + 1). Use 99 for "all" |
| `hitsOnlyTarget` | beam | Ignores everything but the target |
| `durationSeconds`, `sweepDegrees`, `hitIntervalSeconds` | sweepBeam | Sweeps from one side of the target to the other |
| `radius`, `durationSeconds`, `tickIntervalSeconds`, `placement` | zone | `placement.anchor`: `owner`, `target` or `parentReach` (the reach of the attack that spawned it, plus `extraDistance`) |
| `applyStatus` | any | `{ "status", "durationSeconds", "damagePerSecond" }` overrides the status defaults |
| `ignoreArmor` | any | Skips enemy armor |
| `sameTargetDamageBonus` | any | `{ "perHit", "max" }`: consecutive hits on one enemy ramp up |
| `charge` | swing/thrust | `{ "idleSeconds", "damageMultiplier", "windupSeconds" }` |
| `visual` | any | `{ "shape": "arrow"/"javelin"/"knife"/"dart"/"orb", "color": "<palette key>" }` |
| `summon` | summon | `behavior` (`chaseNearestEnemy`/`followPlayer`), `hpMultiplier`, `speedMultiplier`, `defense`, `scale`, `tauntRadius`, `respawnSeconds`, `contactIntervalSeconds`, `attacks` (ids of `summonAttack` attacks), `color`. The summon's `damage` is its touch damage. Its HP, defense and speed are copied from the player's current stats |

### Triggers

```json
{ "id": "drainHeal", "on": "hit", "attack": "burst", "chance": 0.08,
  "effects": [ { "type": "heal", "amount": 0.5 } ] }
```

| Key | Meaning |
|---|---|
| `on` | `attack`, `hit`, `kill` (this item's attacks), `damaged`, `levelUp`, `pickup` (player events), `timer` (every `intervalSeconds`) |
| `attack` | Only react to this attack id |
| `chance`, `cooldownSeconds`, `playerHpBelowPercent`, `requiresSummonAlive` | Conditions, all must pass |
| `effects` | `heal` (`amount`), `healPercent` (`percent`), `buff` (`stat`, `value`, `durationSeconds`, `onReapply`), `randomBuff` (`choices`, `durationSeconds`, `onReapply`), `spawnAttack` (`attack`), `applyStatus` (on the hit enemy), `killSummon` |

`onReapply` for buffs and statuses is `refresh` (default), `extend` or `stack`. Status damage ticks
don't fire `hit` triggers. Every attack records the item and trigger depth that spawned it, and
triggers stop at `game.maxTriggerDepth`.

## Levels

```json
"legend": { "#000000": "wall", "#ffffff": "floor", "#00ff00": "playerStart" },
"tiles":  { "wall": { "walkable": false, "height": 1 }, "floor": { "walkable": true },
            "playerStart": { "walkable": true, "playerStart": true } },
"spawns": [ { "enemy": "drifter", "fromSecond": 0, "toSecond": 600, "perSecondStart": 0.7, "perSecondEnd": 4 } ]
```

`"endless": { "allowed": true, "scalingStopsAtDuration": true }` offers "Keep going" after
surviving `durationSeconds`. With `scalingStopsAtDuration`, enemy HP growth and spawn rates stay
at their `durationSeconds` values for the rest of the run.

Colors missing from the legend are treated as walls. Spawn rates ramp linearly between their start
and end values. Enemies spawn just off-screen, on tiles reachable from the player.

## Drops (`drops.json`)

When an enemy dies it rolls its `dropChance`. On success, one entry of `table` is picked by
`weight` (weights don't need to add up to 100). An entry either names a `pickup`, or has
`rollAgain: n`, which picks n more times instead of dropping anything (so Double Drops can chain).
`maxPerKill` caps how many drops one kill can make; `maxOnMap` caps drops lying around.

```json
"energyDrink": { "name": "Energy Drink", "model": "can", "color": "drop.energy",
  "effects": [ { "type": "buff", "stat": "attackSpeed", "value": 0.5, "durationSeconds": 10 } ] }
```

`model` is one of the low-poly models built in `js/pickups.js` (`burger`, `blackHole`, `can`,
`badge`). Effects: `heal` (`amount`), `healPercent` (`percent`), `buff` (`stat`, `value`,
`durationSeconds`, `onReapply`), `collectAll` (pulls every gem and drop on the map to the player).
Drops are pulled in by the same pickup range as XP.

## XP gems (`game.json` → `gems`)

Gems merge when they lie within `mergeRadius`. Their color runs from `smallColor` (value 1) to
`largeColor` (value `largeAtValue` and up) on a log scale, blending hue, saturation and lightness in
OKHSL. `colorHueVia` picks which way round the hue circle the blend goes: the way that passes
that hue (160 = through green).

## Touch steering (`game.json` → `touch`)

The joystick's center trails the finger by at most `steerRadiusPx`, so steering follows finger
movement rather than where the touch began. Moving back more than the radius reverses direction.
Smaller values reverse faster; larger values give more room for slow, partial-speed movement.
`deadzonePx` is the distance from the center that counts as standing still.

## Debug keys (`game.json` → `debug`)

- **L**: instant level-up
- **G**: toggle god mode
