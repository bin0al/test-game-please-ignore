# Maps, modes and run rules: technical plan

Status: groundwork in place (see "Done"); the rest is a plan to refine once the design details
are settled. Travis's decisions so far are under "Decisions"; open questions are at the end.

## Decisions (2026-12-06)
- **Rooms:** any size and shape, joined at connection points. Transparent pixels are not part of
  the room and are ignored when checking whether rooms overlap, so rooms can interlock and the
  map doesn't read as a grid. Generation: lay out a critical path from the entrance to the
  objective, then branch rooms off it to fill out the floor. Unused connection points need a
  fallback so they never end as a hard edge into the void.
- **Rotate and mirror:** allowed by default; individual rooms can forbid it (directional themes,
  puzzle rooms where chirality matters). Water is drawn still, so rivers don't need a direction.
- **Waves:** the next wave starts from a menu prompt, so the mode doesn't depend on anything
  placed on the map. NPC prices name their currency: run gold by default, global (banked) gold
  for rare permanent items or unlocks, or a mode-specific currency (boss tokens in dungeons).
- **Saves:** checkpoint-only: between waves, at floor start, and in explicit checkpoint rooms
  (for long or hand-built dungeons).
- **Challenges:** a menu of presets. The rule settings are for content development; a limited
  risk/reward modifier picker (like dread modifiers in Into the Restless Ruins) may come much later.
- **Levels stay bundled** (map + mode + rules) for now; picking map and mode separately may open
  up once the modes settle.
- **Tiles** behave as floor, wall or void; everything else is looks (stone/cliff/rock = wall,
  sand/grass/road = floor, water/lava/bushes = void). Special ground (slowing, hazards) is a
  future possibility, nothing specific yet.
- **Connection points** are exact pixel shapes in a key color (hot magenta in Travis's example).
  Two rooms join when their connector pixels lie exactly on top of each other: the shared pixels
  are the only overlap allowed, any extra connector pixel on either side fails the fit, and no
  other defined tiles may overlap. Orientation works in 90° steps on the shared tile grid.
  Connectors have no facing: shape plus the overlap rule decide every fit.
- **Edges may touch**, never overlap. A straight void gap between two rooms is filled only when
  the same tile sits on both ends (water between water edges; floor facing floor makes an extra
  path); different tiles leave it void. The maximum gap is about a screen across, so an
  island-hopping set fills the whole sea; tiles that should only bridge short gaps (floors) set
  a lower `gapMax`.
- **Floor length** (full clear: every enemy, item and room): small ~5 min, medium 7–10, large 15+.
- **Waves** are "kill everything" only, with waves split into kill-triggered steps (wave 5: 10 of
  enemy A; when all are dead, 10 of enemy B; when 5 of those are dead, boss A).
- **Suspended runs:** one in total.
- **Relics are optional** for dungeon crawl: rooms may get chest/relic spots, but progress
  through a dungeon must work without them.
- **Challenges** give no reward beyond the gold found in the run. Later, achievements may unlock
  features and rewards.
- **Party size** never exceeds 20 (`MAX_PARTY_CAP`).
- **Records:** survival keeps the longest time, waves the fastest clear, dungeons nothing for now
  (random floors make times unreliable).
- **Dungeon enemies** are a run rule. Default: enemies wake when the party enters their room and
  cleared rooms stay cleared (limited XP, no farming). Optional: an off-screen stream as well,
  and/or rooms that refill.

## The three layers

A **level** (`data/levels/<id>.json`, listed in `data/levels/index.json`) bundles three
independent parts:

| Layer | Decides | Code |
|---|---|---|
| `map` | The ground: walls, tiles, markers (spots for spawns, chests, bosses, exits), wrapping | `js/map.js` (TileMap) |
| `mode` | The flow of a run: what spawns when, what happens between fights, when it ends | `js/modes/` |
| `rules` | Run options: party size, unit pool, stat changes, enemy scaling, rerolls | `js/rules.js` |

The same map can appear in several levels with different modes, and a challenge is just a level
(or later, a preset on top of one) with unusual rules. The Game keeps owning the party, combat,
pickups, menus and gold; modes and maps never touch those directly beyond calling Game methods.

## Maps

### Static bitmap maps (done)
One PNG, one pixel per tile, read through the level's legend. `map.wrap` picks the edge behavior:

- `wrap: false`: everything past the edge is solid (an invisible wall). Enclose the map with
  walls if the edge should be visible.
- `wrap: true`: the map tiles forever. Positions are unbounded world coordinates (so nothing
  jumps at a seam); only tile lookups wrap. Enemies and pickups more than half a map from the
  party are moved by whole map widths to the copy nearest it, the flow field wraps, and the map is
  drawn as a 3x3 block of copies around the party.

**Flag or geometry?** A config flag. A fully enclosed map behaves the same either way, so wrapping
could have been always on, but the flag keeps the cost (9 drawn copies, rewrapping) off maps that
don't need it, and it lets an unenclosed map mean "invisible boundary" instead of being forced to
wrap. A wrapping map should be at least ~64 tiles each way, or the party sees its own copy and
off-screen spawns land in view (the test map `field` is 72x72).

### Tile kinds and void (done)
Every tile def has a `kind` (`js/tiles.js`): `floor` (walkable), `wall` (blocks walking and
shots, drawn as a block) or `void` (blocks walking, shots fly over). A `color` (palette key) sets
its look; floors without one use the checker, and void without one isn't drawn at all.
Transparent pixels (alpha below 50%) are uncolored void: empty space, so rooms can have any
outline. Water, lava and bushes are colored void; slowing ground or hazards would be extra keys.

### Markers (done)
Any tile type can carry `"marker": "<name>"`; the map collects those tile centers into
`map.markers[name]` (`map.randomMarker(name, rng)` picks one). Modes use them for enemy spawn
points, chests, boss arenas, exits and so on. Survival doesn't use any yet.

### Procedurally built maps from rooms (core done, generator planned)
`js/rooms.js` has the building blocks, tested against the three cases in Travis's connection
diagram (an exact fit, a hook that overlaps the other room, a connector one pixel too long):

- `cellsFromPixels(rgba, w, h, legend)`: a room image to tile ids (transparent = not part of it).
- `makeRoom({ id, w, h, cells, tiles, transform, ... })`: finds connection points: tiles whose
  def has `connector: "<key>"`, grouped by touching pixels of the same key. Each records its
  exact pixel shape. A connection point that touches no empty space gets a content warning,
  since nothing could ever attach to it.
- `orient(room, t)` / `orientations(room)`: the 8 rotations and mirrorings (deduplicated for
  symmetric rooms); a room with `transform: false` keeps its one orientation.
- `Layout`: `place(room, x, y)`, `fitTo(...)` / `attach(placedIndex, conn, room, conn)` (same
  key, same shape, connector pixels exactly on top of each other, no other overlap), `openConnectors()`, and `stitch({ maxGap })`, which returns the grid for
  `new TileMap(grid, data)` plus `roomOf` (which room owns each tile) and the placed room list.
- Connector tiles become their `joined` tile when attached (default `floor`) or `closed` when
  left open (default `wall`).
- **Gap fill** (`fillGaps`): a straight run of void between two different rooms is filled
  when both ends are the same tile, and only then. The longest gap filled is `maxGap`
  (`DEFAULT_MAX_GAP`, 32 tiles, about a screen across); a tile's `gapMax` lowers it for that
  tile (0 = never fill). A room's own void is never filled, and filled tiles don't copy markers.

Still to build:
- **Room sets:** `data/rooms/<set>/` with the PNGs and a JSON holding the shared legend and
  tiles, and per room: weight, tags (`entrance`, `objective`, `boss`, `treasure`, `checkpoint`,
  `filler`), min/max per floor, `transform: false` where needed.
- **Unused connection points:** beyond the `closed` tile, a key can name cap pieces (a dead-end
  alcove, a collapsed doorway, a pond): tiny rooms with one matching connector, tried first, so
  an unused door doesn't end in a hard edge. Fall back to `closed` if no cap fits.
- **Generator** (seeded from `subRng(run seed, 'map')`):
  1. Place the entrance room.
  2. Grow the critical path toward the objective: from the newest room's open connectors, try
     weighted rooms in their orientations until one attaches; backtrack on dead ends.
  3. Place the objective room (exit, boss, or both) at the end; require checkpoint rooms every K
     rooms on long floors.
  4. Branch side rooms (treasure, filler) off the path until the floor's size budget is met,
     limiting branch depth.
  5. Cap or close every unused connector, then `stitch`.
  Floor size presets aim at full-clear times: small ~5 min, medium 7–10, large 15+. Room counts
  get tuned once rooms exist and their scale is known.
  Retry from the next seed step if a floor can't be completed.
- **Hand-built floors:** a single PNG map can carry checkpoint and objective markers, so
  hand-designed dungeons use the same mode.
- **Pathfinding on big floors:** the BFS flow field covers the whole map each time the party
  changes tile. Fine up to a few hundred tiles square; past that, limit it to a radius around the
  party.

## Modes

### Interface (done)
A mode is a class in `js/modes/`, registered in `js/modes/index.js`:

```
static id, static summary(cfg), static check(cfg, data, where) -> warnings
constructor(g, cfg)
get maxEnemies            // enemy instancing capacity
start()                   // after the first unit joins
update(dt)                // spawning, events; calls g.offerExit(...) when the run can end well
enemyHpGrowth()           // multiplier for newly spawned enemies
hudText()                 // the HUD's top-center line (timer, "Wave 3", "Floor 2")
continueEndless()         // optional: "Keep going" on the exit screen
onEnemyKilled(e)          // optional
```

Helpers it can call: `g.enemies.spawn(def, x, y)`, `g.enemies.spawnOffscreen(def)`,
`g.hud.toast(text)`, `g.offerExit({ endlessAllowed, nextExit })`, `g.map.randomMarker(...)`.

### Survival (done)
The existing mode, moved out of `game.js`/`enemies.js`. Added: timed `events`
(`{ atSecond, announce, spawn: [{ enemy, count }] }`) for boss arrivals and ambushes. Enemy type
transitions already work through each spawn's `fromSecond`/`toSecond` window.

### Waves (done)
`js/modes/waves.js`. Each wave is a list of steps; a step sends its enemies (just off screen,
queued if the enemy cap is reached), and the next step starts when enough of them are dead: all
by default, or `next: { killed: n }`. A wave ends when every enemy it sent is dead. Then an
intermission event runs and the ready prompt starts the next wave: a menu that opens by itself
once nothing is left on the floor to pick up (with a "Not yet" option to look around first), and
that stays in the pause menu as "Begin wave N" (the HUD says so). Clearing the last wave shows
"Victory!" with the usual finish screen.

```json
"mode": {
  "type": "waves",
  "enemyHpGrowthPerWave": 0.15,
  "waves": [
    { "steps": [ { "spawn": [ { "enemy": "drifter", "count": 10 } ] },
                 { "spawn": [ { "enemy": "skitter", "count": 10 } ], "next": { "killed": 5 } },
                 { "spawn": [ { "enemy": "monolith", "count": 1 } ], "announce": "A Monolith approaches" } ],
      "intermission": "ambush" },
    { "announce": "Final wave", "steps": [ ... ] }
  ],
  "intermissions": [
    { "event": "lootPile", "weight": 3, "coins": 10, "coinValue": 3, "items": 1 },
    { "event": "ambush",   "weight": 1, "spawn": [ { "enemy": "skitter", "count": 15 } ] },
    { "event": "rest",     "weight": 1 }
  ]
}
```

A wave's `intermission` names an event, `false` skips it, and leaving it out picks from the
weighted pool (events that can't do anything right now, such as an Arms Dealer with nothing
Ballistic to sell, are left out).

The events live in `js/intermissions.js`; `docs/content-schema.md` lists them with their settings.
Several place a **fixture**, an object or NPC the party walks into to use. Fixtures live in
`g.fixtures`, outside the mode, so other modes (and the debug menu) can place them too. Until the
party has touched a fixture, it holds off the ready prompt (the Time Bomb doesn't, so skipping it is
offered at once). Beginning the next wave is always allowed and skips whatever is still waiting:
event fixtures leave when a wave begins.
The Arms Dealer spends run gold. Other currencies (banked gold, boss tokens) wait for a merchant
that needs them.

**Since then (Wave Survival):** waves are endless. After any authored `waves`, a `generate` block
builds each wave from a growing spawn budget (memoized per wave number, so the run RNG isn't
disturbed by re-reads). Every 5th wave ends with the Tesseract boss; once it is killed and its
relic chest opened, a "Boss defeated!" offer lets the party finish safely or keep going (Finish
run also stays in the pause menu until the next wave). Events run after every 2nd wave
(`eventEvery`). The ready menu is gone: the HUD shows "Press X to begin wave N" (Space or E on
keyboard, tap on touch) once the floor is clear, so nothing pauses the game. Records keep the best
wave. `data/levels/waves.json` is "Wave Survival" on the Proving Grounds map.

Still to build:
- Other currencies for merchants: `gold` (banked gold, for rare permanent items or unlocks) or a
  named run currency a mode awards (`bossTokens`). The run would keep a `currencies` map, so new
  ones need no engine change; the HUD would show the ones the mode uses.
- A pointer to stragglers when a fight drags (the drop arrows already do this for items).

### Dungeon crawl (planned)
Built on the room generator. Instead of a stream of off-screen spawns, rooms hold their enemies
(from spawn markers) and wake when the party enters; clearing rooms, opening chests and finding
the exit drive progress. Floors chain: taking the exit builds the next floor from the run seed
and the floor number, keeping the party, XP and items. A boss room ends the final floor.

Enemy behavior follows the run rules' `dungeon` block (`enemyStream`, `roomsRespawn`; both off
by default: enemies wake on room entry and cleared rooms stay cleared).

Relics are optional here: rooms may mark chest/relic spots, but a floor must be completable
without them.

New systems: room activation (the stitched grid's `roomOf` says which room the party is in), chests and other interactables,
relics as the main reward, floor transitions (rebuild the map and clear enemies without ending
the run), probably a minimap.

### Mid-run save (planned, for waves and dungeon crawl)
One suspended run in total, across all modes.
Save only at checkpoints (between waves, entering a floor, and in checkpoint rooms, which are
room-set tags or map markers), never mid-fight, so there's no
need to store enemies, projectiles or effects. A checkpoint stores: level id, run seed, floor or
wave number, mode state (`mode.serialize()` / `restore()`), time, XP and level, gold this run,
party units (unit id, level, capstone id, HP, run stats), formation slot, rerolls and banishes
used, banished cards, favored/banned tags, relics, run currencies, and for dungeons which rooms
are cleared and which chests are open (resuming at a checkpoint room keeps the floor as it was). Units and items are code referenced by stable
ids, so this is small. The run seed (now in place) lets the map be rebuilt rather than stored.
Leaving and resuming should be honest about gold: the current "closing the page counts as
quitting" rule would apply only to modes without checkpoints.

## Run rules (done)
Resolved at run start from `game.json`'s `rules`, then the level's `rules`; anything left out is
the normal game. All bonuses add, like every other bonus.

| Key | Meaning |
|---|---|
| `maxPartySize` | Total party cap (replaces 7 + Party Size) |
| `shopUpgrades` | `false`: the run ignores every shop upgrade |
| `units.only`, `units.exclude` | Unit ids that can join (start, offers) |
| `startTags.only`, `startTags.exclude` | Tags offered on the starting screen (a tag also needs an allowed unit) |
| `levelUpChoices` | Base number of choices (Unit Choices and Occult still add) |
| `rerolls`, `banishes` | Per-run counts, replacing the shop's |
| `partyMods` | Added to the party's mods, e.g. `{ "damage": 1, "maxHp": -0.5 }` (keys from `tags.js` `computeMods` plus `damage`, `maxHp`, `defense`, `moveSpeed`, `pickupRange`) |
| `goldGain` | Added to Gold Gain |
| `enemy.hp`, `enemy.damage`, `enemy.spawns`, `enemy.rewards` | Added to Enemy Strength / Enemy Spawns (rewards = XP, gold and drop chances) |
| `dungeon.enemyStream`, `dungeon.roomsRespawn` | Dungeon crawl only (not written yet): also stream enemies in from off screen; refill cleared rooms. Both off by default |

Likely next keys: `maxUnitLevel`, starting units or relics, an XP curve override, per-unit stat
overrides, a drop table override, enemy speed.

**Challenges** (done, in code): `CHALLENGES` in `js/rules.js`, picked on the Run setup screen and
layered on top of the level's rules: One-Man Army, Monogamist, Potluck, Swap Meat (see
`docs/content-schema.md`). One at a time, no reward change. The rule keys they added:
`levelUps` (`normal` | `single` | `recruitsOnly`), `favoredOnly`, `tagPicks`, `chooseStartUnit`, and `relics.only` /
`exclude` for the relic pool, `chooseStartUnit` and `maxTagTiers` (One-Man Army). Later, achievements may unlock features and rewards. Rules are a content
tool; a later risk/reward modifier picker would expose a curated few, each with a reward bonus.

Party size is capped at 20 (`MAX_PARTY_CAP` in `js/rules.js`); formation grids have room for
37. The formation editor sizes formations to the shop's party size, and rule-sized parties fill
extra units in behind.

## Done in this pass
- Level files split into `map` / `mode` / `rules`; `data/levels/index.json` lists them; all
  levels load and are checked on boot; a level picker appears when there's more than one (the
  choice is remembered in the save as `lastLevel`).
- `js/modes/` with Survival moved into it, plus timed events.
- `js/rules.js` with the keys above, applied to party size, unit pool, start tags, offers,
  rerolls, banishes, choices, party mods, gold and enemy scaling.
- TileMap built from a grid (any source), `wrap` support, tile markers.
- Tile kinds (floor / wall / void) with colors, and void from transparent pixels.
- `js/rooms.js`: room parsing, orientations, exact connector fit, stitching and gap fill.
- Waves mode with kill-triggered steps, intermission events (loot pile, ambush, rest, plus the
  sheet's Arms Dealer, Necronomicon, Time Bomb, Crystal Ball, Midas' Rain and Wormhole, and
  Field Hospital, Campfire, Frozen Recruit, Generator, Shrine, Anvil, Cauldron, Treasure Chest
  and Champion's Banner), the ready
  prompt, a Victory finish, and fastest-clear records; party size capped at 20.
- Bosses (the Tesseract, with a top health bar and an off-screen arrow) in Survival and Waves,
  relic chests and relics, endless Wave Survival with safe extraction after bosses, challenges.
- Seeded run RNG (`js/rng.js`): `g.seed`, `g.rng`, and `subRng(seed, label)` for separate
  streams (map generation, wave rolls).
- `data/levels/field.json`: a 72x72 wrapping test map with a timed Monolith event.
- Fixed in passing: enemy instancing capacity didn't include the Enemy Spawns bonus, so enemies
  past the base cap were invisible.

## Open questions
None right now. Next decisions will come with more currencies, the room set format, and
the dungeon crawl mode.
