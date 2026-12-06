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

### Void (done)
Transparent pixels (alpha below 50%) are void: not walkable, no floor or wall drawn, and shots
fly over them (they stop only at real walls). This lets rooms have any outline. In code it's
`VOID_TILE` in `js/map.js`, and grid-built maps can use it directly.

### Markers (done)
Any tile type can carry `"marker": "<name>"`; the map collects those tile centers into
`map.markers[name]` (`map.randomMarker(name, rng)` picks one). Modes use them for enemy spawn
points, chests, boss arenas, exits and so on. Survival doesn't use any yet.

### Procedurally built maps from rooms (planned)
`TileMap` is already built from a plain grid (`new TileMap({ w, h, cells, wrap }, data)`), so a
generator only has to produce that grid (void where no room is) plus markers.

- **Room files:** `data/rooms/<set>/<room>.png` plus one JSON per room set (a biome) with the
  shared legend and tiles, and per room: weight, tags (`entrance`, `objective`, `boss`,
  `treasure`, `checkpoint`, `filler`), min/max count per floor, and `transform: false` to forbid
  rotating and mirroring.
- **Footprint:** a room's footprint is its non-transparent pixels. Two placed rooms overlap only
  if their footprints share a tile (optionally with a margin of a tile or two, so walls don't
  touch awkwardly). Bounding boxes are just a quick first check.
- **Connection points:** a run of connector-colored pixels on the room's footprint edge. The
  legend maps that color to a connector key (`door`, `river`, `wideHall`); the run length is its
  width; its facing is the direction toward the void next to it (so connectors can sit on
  diagonal or ragged edges, not only the image border). Two connectors fit when key and width
  match and they face each other. Rotation and mirroring transform connector positions and
  facings with the room; with rotation limited to 90° steps, facings stay one of four directions.
  Open question: whether diagonal facings are needed.
- **Unused connection points:** each connector key names what happens when nothing attaches,
  chosen per key in the room set: `fill` (paint the connector's tiles with a tile, such as a wall
  or rubble), `cap` (place a small cap piece from the room set, such as a dead-end alcove, a
  collapsed doorway or a pond, which is itself a mini-room with one connector), or `fade` (let
  the floor taper off into void with a low wall or edge decoration). Caps keep the "no hard edge
  into the void" promise without hand-fixing every room.
- **Joints (optional):** small transition pieces (gate, bridge, landmark) that the generator can
  place between two matching connectors, for smoother or more memorable transitions.
- **Generator, critical path first:** seeded from `subRng(run seed, 'map')`.
  1. Place the entrance room.
  2. Grow a critical path of N rooms (a range per floor) toward the objective: at each step pick
     an open connector on the newest room, a fitting room and transform, and keep it if its
     footprint doesn't overlap. Backtrack a step on dead ends.
  3. Place the objective room (exit, boss, or both) at the end. Checkpoint rooms can be required
     every K rooms along the path for long floors.
  4. Branch side rooms off the path's open connectors (treasure, filler) until a room count or
     area budget is met, with limits on branch depth.
  5. Close every unused connector by its rule (fill, cap, fade).
  6. Paint everything into one grid; collect markers; keep the room list (bounds, footprint,
     room id, tags, path index) for room activation, checkpoints, a minimap or fog.
  If any step fails after a few tries, restart from the next seed step.
- **Hand-built floors:** a single big PNG (a static map) can also carry checkpoint and objective
  markers, so hand-designed dungeons use the same mode.
- **Rendering:** per-tile floor colors (tiles get a `floor` palette color instead of the
  checker), and code-built props for decorative tiles (rocks, trees, still water).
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

### Waves (planned)
A state machine inside the mode: `announce → fight → cleared → intermission → ready prompt → next`.
The ready prompt is a menu ("Wave 4 · Begin"), so waves work on any map with no special objects.

```json
"mode": {
  "type": "waves",
  "waves": [
    { "groups": [ { "enemy": "drifter", "count": 20, "delay": 0 },
                  { "enemy": "skitter", "count": 10, "delay": 5 } ],
      "after": "intermission" },
    { "groups": [ { "enemy": "monolith", "count": 1 } ], "after": "victory", "announce": "Final wave" }
  ],
  "intermissions": [
    { "event": "merchant", "weight": 2, "stock": "basicMerchant" },
    { "event": "lootPile", "weight": 3 },
    { "event": "ambush",   "weight": 1 }
  ]
}
```

New systems it needs:
- **Intermission events** as small modules (`merchant`, `lootPile`, `ambush`, ...), picked from
  a weighted pool or named per wave.
- **Shops/NPCs:** a merchant's stock lists items with a price and a currency. Currencies:
  `runGold` (this run's gold; spending it lowers what you bank), `gold` (banked gold, for rare
  permanent items or unlocks), and named run currencies a mode can award (`bossTokens`). The run
  keeps a `currencies` map, so new ones need no engine change; the HUD shows the ones the mode uses.
- A way to point at stragglers when the fight drags (the drop arrows already do this for items).

### Dungeon crawl (planned)
Built on the room generator. Instead of a stream of off-screen spawns, rooms hold their enemies
(from spawn markers) and wake when the party enters; clearing rooms, opening chests and finding
the exit drive progress. Floors chain: taking the exit builds the next floor from the run seed
and the floor number, keeping the party, XP and items. A boss room ends the final floor.

New systems: room activation (needs the generator's room list), chests and other interactables,
relics as the main reward, floor transitions (rebuild the map and clear enemies without ending
the run), probably a minimap.

### Mid-run save (planned, for waves and dungeon crawl)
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

Likely next keys: `maxUnitLevel`, starting units or relics, an XP curve override, per-unit stat
overrides, a drop table override, enemy speed.

**Challenges** will be a menu of presets: `data/challenges/*.json` with a name, description, the
level it uses and extra rules layered on top (possibly a reward or unlock). Rules are a content
tool; a later risk/reward modifier picker would expose a curated few, each with a reward bonus.

Known limits: formation grids hold about 37 spots (radius 3), so very large parties stack extra
units on the middle until the grid grows; the formation editor still sizes formations to the
shop's party size, and rule-sized parties fill extra units in behind.

## Done in this pass
- Level files split into `map` / `mode` / `rules`; `data/levels/index.json` lists them; all
  levels load and are checked on boot; a level picker appears when there's more than one (the
  choice is remembered in the save as `lastLevel`).
- `js/modes/` with Survival moved into it, plus timed events.
- `js/rules.js` with the keys above, applied to party size, unit pool, start tags, offers,
  rerolls, banishes, choices, party mods, gold and enemy scaling.
- TileMap built from a grid (any source), `wrap` support, tile markers.
- Void tiles from transparent pixels (added after the decisions above).
- Seeded run RNG (`js/rng.js`): `g.seed`, `g.rng`, and `subRng(seed, label)` for separate
  streams (map generation, wave rolls).
- `data/levels/field.json`: a 72x72 wrapping test map with a timed Monolith event.
- Fixed in passing: enemy instancing capacity didn't include the Enemy Spawns bonus, so enemies
  past the base cap were invisible.

## Open questions
Maps and rooms
1. Tile properties beyond wall, floor and void: water (blocks walking but not shots?), slowing
   ground, hazards, low walls that block walking but not shots. Which matter first?
2. Do connection points ever need diagonal facings, or are four directions (with rooms rotated
   in 90° steps) enough? Free-angle rotation would make tiles stop lining up.
3. Should the room footprints be allowed to touch, or always keep a gap of void between rooms
   except at connections?
4. Dungeon scale: rooms per floor (critical path length and side rooms), floors per run, and
   roughly how long a full run should take.
5. Dungeon enemies: only placed in rooms and woken on entry (doors close until cleared?), or a
   slow stream as well so backtracking isn't free?

Waves
6. Pure "kill everything" waves, or a time limit per wave too? How should stragglers be handled
   (arrows, auto-pull, a timer)?

Dungeon and saves
7. One suspended run in total, or one per mode?
8. Relics: should they be designed before dungeon crawl (they look like its main reward)?

Rules and challenges
9. Do challenges reward anything (gold multiplier, unlocks, a badge)?
10. How large can "absurdly large" parties get? Past ~37 the formation grid needs to grow.
11. Records: survival tracks best time per level. What should waves (wave reached?) and dungeons
    (floor reached? clear time?) record?
