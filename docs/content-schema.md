# Content reference

Units and tags are written in code; the remaining settings are small JSON files in `data/`.
The game checks the JSON on load and prints problems to the browser console as `[content]`
warnings (a note in the corner says how many).

| Where | What it holds |
|---|---|
| `js/units/<id>.js` | One unit each: stats, model, attack |
| `js/units/index.js` | The list of recruitable units |
| `js/tags.js` | Tag names, descriptions, tier texts, and what each tier does (`computeMods`) |
| `data/game.json` | Level-up choices, relic choices (`relicChoices`), rerolls (`levelUpRerolls`: `unlimited`, or `perRun` count), pickup range, XP curve, XP gems, touch steering, camera |
| `data/palette.json` | Named colors in okhsl `[hue°, saturation, lightness]` |
| `data/enemies.json` | Enemy types, including `dropChance` (0–1, items), `goldChance` (0–1) and `gold` (coin value), `heavy` (shrugs off knockback, pulls and long paralysis), `boss` (a real boss: heavy, plus the big health bar, the off-screen arrow and a relic chest when killed) `shape` (`octahedron`, `cube`, `torus`, or a custom model such as `tesseract`) and `summon` (`{ every, first, count, maxAlive, enemies, dropChance }`: calls enemies around itself; the Tesseract uses it) |
| `data/relics.json` | Relics: rarity weights and colors, and each relic's `rarity`, `description` and `mods` (see Relics below) |
| `data/shop.json` | Permanent upgrades: price per rank, bonus per rank |
| `data/drops.json` | Item drops: the drop table and what each pickup does |
| `data/levels/index.json` | The levels, in menu order (`startingLevel` in `game.json` is the default pick) |
| `data/levels/<id>.json` | One level: `map`, `mode` and `rules` (see Levels below) |
| `data/maps/<id>.png` | One pixel per tile, read through the level's legend |

## Levels (`data/levels/<id>.json`)

A level is a map, a game mode and optional run rules. The plan for future map types and modes is
in `docs/maps-and-modes.md`.

```json
{ "id": "demo", "name": "Proving Grounds", "description": "...",
  "map":   { "image": "./data/maps/demo.png", "wrap": false, "legend": { "#000000": "wall" },
             "tiles": { "wall": { "walkable": false, "height": 1 } } },
  "mode":  { "type": "survival", ... },
  "rules": {} }
```

- `map.legend` maps pixel colors to tile ids; `map.tiles` defines them: `kind` (`floor`,
  `wall` or `void`: void blocks walking but not shots, like water or lava), `color` (a palette
  key for its look; floors without one get the checker, void without one isn't drawn),
  `height` (walls), `playerStart`, and `marker` (a name; the map collects those spots into
  `map.markers[name]` for modes to use). Colors missing from the legend become walls.
  Transparent pixels are uncolored void: empty space, so a map's outline can be any shape.
  Room tiles for generated maps add `connector`, `joined`, `closed` and `gapMax`
  (see `js/rooms.js`).
- `map.wrap`: `true` makes the map tile endlessly (walk off one edge, come back on the other);
  keep wrapping maps at least ~64 tiles each way. `false` makes the edge an invisible wall.
- `mode.type` picks the mode in `js/modes/`. **Survival** (`survival`): `durationSeconds`,
  `endless` (`allowed`; `scalingStopsAtDuration` freezes all scaling at the level's end),
  `enemyHpGrowthPerMinute`, `maxEnemies`, `spawns` (a spawn with `keepsGrowing` keeps ramping up
  past its `toSecond`), `boss` (`{ enemy, every, lead }`, default a Tesseract 60 s before every
  5-minute mark; `false` turns it off) and `events` (`{ atSecond, announce, spawn: [{ enemy, count }] }`: an
  announcement and a burst of enemies just off screen, for bosses and ambushes).
  **Waves** (`waves`): endless. `waves` are authored waves played first (each
  `{ announce, description, steps, intermission }`; a step is
  `{ spawn: [{ enemy, count }], next: { killed: n }, announce }` and the next step starts once
  `killed` of its enemies are dead, all by default); after them `generate` makes waves forever:
  `{ budget, budgetPerWave, stepEvery, maxSteps, bossEvery, boss, enemies: [{ enemy, cost,
  weight, fromWave }] }`. Every `bossEvery`th wave ends with the `boss`; after it is killed and its
  relic chest opened, the run offers a safe finish ("Keep going" continues). `eventEvery` (default 2)
  says which waves are followed by an intermission event, `intermissions` is the weighted pool of
  `{ event, weight, ...settings }` (the events and their settings are below),
  plus `enemyHpGrowthPerWave`, `maxEnemies`, `spawnPerSecond`. Waves never start on their own: the
  HUD shows "Press X / Space to begin wave N" (tap it on touch). Records the best wave reached.
- Intermission events (`js/intermissions.js`; every setting is optional):
  - `rest`: nothing happens.
  - `lootPile` `{ coins, coinValue, items }`.
  - `ambush` `{ spawn, announce }`: a fight to clear before the next wave.
  - `armsDealer` `{ stock, prices: { recruit, level, capstone }, line }`: sells Ballistic units
    and levels for run gold.
  - `necronomicon`: offers an Occult unit or level. With none to offer, it gives 3 levels to an
    Occult party and drops a random unit to 1 HP otherwise.
  - `timeBomb` `{ seconds, damage }`: a Demolitionist disarms it for a Demolitionist unit or level
    (3 levels if none). Otherwise it explodes for `damage` × max HP, never lethal.
  - `crystalBall` `{ xpGain }`: with an Arcane unit, extra XP for the next wave.
  - `midasRain` `{ coins, seconds, coinValue }`: coins fall all over the screen.
  - `wormhole`: offers any Interdimensional unit, or sends one home for its level + 2 levels.
  - `fieldHospital`: heals everyone to full; with a Healing unit, also offers a Healing card.
  - `campfire` `{ radius, healPerSecond, embersHeal }`: a Blazing unit relights it (it then heals
    the party nearby until the next wave) and gets a Blazing card offer. Otherwise it gives a
    one-time heal and goes out.
  - `frozenRecruit`: a random Frigid unit in ice. A Frigid or Blazing unit melts it so it can be
    recruited. It only appears when there's room in the party.
  - `generator` `{ attackSpeed, shock }`: with a Discharging unit, choose +attack speed next wave
    or a Discharging card. Otherwise it shocks whoever touches it (never lethal).
  - `shrine` `{ tithe, minimum }`: a Divine card for a share of run gold. Divine parties pay
    nothing and are cleansed.
  - `anvil` `{ price }`: a random unit gains a level; free with an Enchanting unit, run gold otherwise.
  - `cauldron` `{ levels, poison, poisonSeconds }`: drinking gives a full heal, XP, or non-lethal
    poison on everyone. A Poison unit always gets a good result and a Poison card offer.
  - `treasureChest` `{ mimicChance, mimic, coins, coinValue, items }`: loot, or a Mimic boss.
  - `championBanner` `{ enemy, hp, damage, levels, coins, coinValue, items }`: an optional
    tougher boss for levels and loot.

  Objects these events place are walked into to use. The begin-wave hint appears once no enemies
  are alive; it lists ("Skips: …") any events not used yet. Beginning the next wave (the hint, or
  the pause menu) always works, and any unused events leave (a boss's relic chest stays).
  Pause → Debug → Run event triggers any of them.
- `rules`: run options such as `maxPartySize` (at most 20), `units.only`/`exclude`, `startTags.only`/`exclude`,
  `partyMods`, `enemy.hp`, `shopUpgrades: false`, `relics.only`/`exclude`, `levelUps`
  (`normal`, `single`, `recruitsOnly`), `favoredOnly`, `tagPicks`, `chooseStartUnit`, `maxTagTiers`. The full list is in
  `js/rules.js` and `docs/maps-and-modes.md`. `game.json` can hold a `rules` block that applies
  to every level.

## Challenges (`js/rules.js` → `CHALLENGES`)

Picked on the Run setup screen (after the starting tag), at most one per run, and they don't
change rewards. Each is a rules layer merged on top of the level's rules:
- **One-Man Army:** `maxPartySize: 1`; Run setup picks the starting unit from the starting
  tag's units (`chooseStartUnit`); every tag the unit has is at its top tier, except Interdimensional (`maxTagTiers`).
- **Monogamist:** only units with the favored tag are offered (`favoredOnly`); Tag Favor is on
  even without the shop upgrade, defaulting to the starting tag.
- **Potluck:** one card per level-up (`levelUps: single`), no reroll, banish or skip; Tag Favor
  and Tag Banish are off (`tagPicks: false`).
- **Swap Meat:** level-ups offer only new recruits and units can't level up
  (`levelUps: recruitsOnly`). With a full party, picking a recruit asks which unit it replaces
  (the new unit takes that unit's place in the formation). No skip.

## Relics (`data/relics.json`, `js/relics.js`)

A killed boss drops a relic chest; walking into it offers `relicChoices` relics on the same
screen as level-ups (reroll, banish and skip work as there). Relics add `mods` to the party, like
synergies: any key from `tags.js` `computeMods` plus `damage`, `maxHp`, `defense`, `moveSpeed`,
`pickupRange`, `goldGain`. A roll picks a rarity by weight (among rarities with relics left in the
pool), then a relic of that rarity. Owned relics can come up again and stack (for now). Run rules'
`relics.only`/`exclude` change the pool.

```json
{ "rarities": { "common": { "name": "Common", "weight": 50, "color": "rarity.common" } },
  "relics": [ { "id": "whetstone", "name": "Whetstone", "rarity": "common",
                "description": "+8% damage", "mods": { "damage": 0.08 } } ] }
```

## Numbers and stacking

- HP and damage can be fractional.
- Every bonus of one kind is added up before it is applied: two +10% damage bonuses make +20%.
  A unit's damage is `base × (1 + level bonus + buffs + synergies)`; cooldowns are divided by
  `(1 + attack speed)`.
- Defense and armor are flat: subtracted from each hit, but a hit above 1 damage always deals at
  least 1. Hits of 1 or less, and damage over time, ignore armor. A unit's defense is its own plus
  the Defense upgrade.
- Each unit level past 1 adds +30% damage (and +30% to heals and buff sizes) and +20% max HP.
  Units cap at level 5. The party caps at 7 units.

## Units (`js/units/<id>.js`)

Each file default-exports one plain object. Copy a similar unit to start a new one, then add it to
`js/units/index.js`.

| Key | Meaning |
|---|---|
| `id`, `name`, `tags` | Stable id (saves refer to it), display name, tag ids from `js/tags.js` |
| `description` | Flavor text (shown on recruit cards) |
| `ability` | Player-facing summary of what it does |
| `hp`, `defense`, `scale`, `hover` | Base max HP, flat defense, model size, float height |
| `support` | True for units that don't deal damage themselves; enchanters skip them, and if every unit in the party is support they fall back on Struggle (a fixed 1-damage melee hit) |
| `cooldown` | Seconds between attacks (divided by attack speed). Can be a function `(u, k) => seconds` for an uneven pace |
| `magazine` | `{ size, reloadSeconds }` for Ballistic units: `cooldown` is the delay between shots, then a reload once empty (reload ignores attack speed; Ballistic's 4-tag synergy shortens it) |
| `castPose` | `false` to skip raising the arm on each attack |
| `model(g, unit)` | Builds the look from `js/units/kit.js` helpers and returns the person model. `unit.capstone` is set when a capstone changes the look (the model is rebuilt) |
| `levelBonus(level)` | Optional: totals `{ damage, hp, power }` (fractions) at that level, replacing the generic +30% damage/power and +20% HP per level |
| `levelUpText(level)` | Optional: the level-up card's text for going from `level` to the next |
| `capstones` | Optional final-level upgrades, `[{ id, name, summary, ability, description, addTags, removeTags, apply(u, k) }]`. A unit at level 4 is offered one level-up card per capstone (instead of its plain level card); picking one calls `party.applyCapstone(unit, capstone)`. The unit keeps its name and shows the capstone's `name` as a subtitle; `summary` is a short line on the card; `ability`/`description` replace the unit's own if given. Units without capstones get a plain level 5. A capstone can also carry any of `attack`, `update`, `animate`, `cooldown`, `magazine`, `castPose`, `onAllyDown`, `onAllyDied`, `onEnemyKilled` and `onHurt`, which replace the unit's own (`u.hook(key)` picks; call the unit's own helper to keep its behavior too). Party-wide extras while the unit lives: `partyMoveSpeed` (added to move speed), `dropChance` (added to the item drop chance bonus), `mushrooms` (healing drops become party-healing Green Mushrooms) |
| `attack(u, k)` | Called when the cooldown is ready. Return `true` if it fired, `false` to try again shortly |
| `init(u, k)`, `update(u, k, dt)`, `animate(u, dt)` | Optional setup, per-frame logic and per-frame visuals |
| `onEnemyKilled(u, e, k, src)` | Any enemy died; `src` is the hit that killed it (compare with a `src` object of your own to count only your own kills) |
| `onAllyDown(u, ally, k)` | An ally hit 0 HP; return `true` after reviving it to prevent the death |
| `onAllyDied(u, ally, k)` | An ally died |
| `onHurt(u, damage, enemy, k)` | The unit took a hit from an enemy (and survived); `enemy` is the one that hit it |

Inside a unit, `u` is the unit (`u.dmg(x)`, `u.power(x)`, `u.range(x)`, `u.face(x, y)`, `u.state`
for its own memory, `u.tags`/`u.ability`/`u.description`, which a capstone can change, and `u.capstone`) and `k` is the combat toolkit in `js/combat.js`: targeting (`nearest`,
`random`, `strongest`, `densest`), `hit`, `applyDot`, `chill`, `paralyze`, `chain`, `explode`,
`zone`, `projectile`, `lineHits`, `heal`, `healOverTime` and `buff`, plus `applyHolyFire` (a white-yellow
burn that stacks instead of refreshing, separate from normal burns), `knockback(e, angle, tiles)` and
`later(seconds, fn)` for staged effects, and `stick(e, seconds, bossSeconds)` (stuck outside of time:
no movement, no contact damage, DoTs paused but still applied). `chain` takes `onHit(e)` and `noFx`.
A buff with `stat: 'blessing'` and a `revive(unit, k)` function is used up to revive its holder when it
falls (before any Guardian Angel). Buffs with `stat: 'defense'` add flat defense; a buff's
`onHurt(unit, hit, enemy, k, buff)` runs when its holder takes an enemy hit (`hit` is before defense),
and its `visual(unit)` mesh is shown on the holder while it lasts. Translucent model effects (beams,
auras, bubbles) use `kit.haze()`, which never hides the body inside it. Synergies are applied inside
those helpers, so a unit gets them automatically (for example, `explode` adds the area bonus and the
Demolitionist split; `chain` adds the Discharging hops; `buff` and `healOverTime` get Enchanting's
strength, duration and permanence). Anything a blast leaves behind (a gas cloud, burning ground)
belongs in `explode`'s `onBlast(x, y, scale)`, so it splits along with the blast. When adding a
unit, check every tier of both its tags reaches it this way.

## Tags (`js/tags.js`)

Each tag has a name, flavor description and three tier texts (for 2, 3 and 4 unique units). Every
reached tier stays on. `computeMods(counts)` turns the party's tag counts into one object of
numbers (`mods`) that the combat code reads. A buff that names its tag ("Arcane units ...") only
helps units with that tag; everything else helps the whole party.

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
`badge`). Effects: `heal` (`amount`), `healPercent` (`percent`), `healParty` (`amount`, every unit), `healPartyPercent` (`percent`), `buff` (`stat`, `value`,
`durationSeconds`; picking up the same buff again adds its time), `collectAll` (pulls every gem and drop on the map to the party, except other `collectAll` drops).
Drops are pulled in by the same pickup range as XP.

## Shop (`shop.json`)

Each upgrade has a stable `id` (the save stores ranks by id), `name`, `description`, `costs` (one
price per rank, so its length is the number of ranks), `perRank` (the bonus each rank adds) and
`format` (`percent`, `flat` with an optional `unit`, `count`, or `unlock`). What each id does is in
code: stat upgrades are folded into the party's mods in `js/shop.js` (`applyShopMods`); the rest
are read where they apply (gold, drops, rerolls, banishes, party size, enemies). Selling a rank
back returns its full price.

## Gold

When an enemy dies it rolls `goldChance`; on success it drops a coin worth `gold`. Enemy Strength
multiplies the chance (past 100% the extra adds to the coin), Gold Gain multiplies what's picked
up. Coins are pulled in by the pickup range and by Black Holes. Level-up "Pile of Gold" fillers are
worth 7.5 + 1 × the level reached (`GOLD_OFFER` in `js/game.js`). Finishing a run pays every
leftover level-up as one of those piles; dying or quitting keeps
`QUIT_GOLD_KEEP` (75%). Endless exits come every `ENDLESS_EXIT_EVERY` seconds (300).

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

## Formations (`js/formation.js`)

Layouts are generated grids of cells (key, x to the right, y forward), `SPACING` apart. A saved
formation is `{ id, name, layout, positions: [cellKey, ...] }`, stored in `save.formations.list`;
`save.formations.slots` holds the two in-game formation ids. `formationOffsets(f, n)` turns the
first n positions (filled in behind if the formation is short) into offsets centered on the party's
steering point.

## Debug menu

Hidden: on the pause screen, enter up up down down left right left right B A Start (d-pad and
B/A/Start on a controller; arrow keys, B, A and Enter or Esc on a keyboard). A Debug entry then
appears in the pause menu for the rest of the browser session (it survives reloads, but closing
the tab or browser locks it again; it is never stored in the save). It has god mode, infinite
rerolls, instant level-up, item spawning, recruiting any unit, defeating a unit, clearing enemies,
+500 gold and skipping time. Mobile has no way in yet.
