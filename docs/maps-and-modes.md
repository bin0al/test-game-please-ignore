# Maps, modes and run rules: technical plan

Status: groundwork in place (see "Done"); the rest is a plan to refine once the design details
are settled. Open questions are at the end.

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

### Markers (done)
Any tile type can carry `"marker": "<name>"`; the map collects those tile centers into
`map.markers[name]` (`map.randomMarker(name, rng)` picks one). Modes use them for enemy spawn
points, chests, boss arenas, exits and so on. Survival doesn't use any yet.

### Procedurally built maps from rooms (planned)
`TileMap` is already built from a plain grid (`new TileMap({ w, h, cells, wrap }, data)`), so a
generator only has to produce that grid plus markers. Proposed pieces:

- **Room files:** `data/rooms/<set>/<room>.png` plus one JSON per room set (a biome) with the
  shared legend and tiles, and per room: weight, tags (`start`, `exit`, `boss`, `treasure`,
  `corridor`), min/max count per floor, and whether it may be rotated or mirrored.
- **Connectors:** a run of connector-colored pixels on a room's outer edge. The legend maps that
  color to a connector key (`door`, `river`, `wideHall`); the run length is its width; the edge
  it sits on is its facing. Two connectors fit when key and width match and they face each other.
  This covers "keyed by size" and the water case (a `river` connector only meets another
  `river`, so both sides bring their own banks). Unused connectors are sealed with the tile the
  legend names as the connector's `closed` tile.
- **Joints (optional):** small transition pieces (a gate, a bridge, a landmark) that the
  generator can drop between two connectors, for smoother transitions.
- **Generator:** seeded (`subRng(run seed, 'map')`), grows a room graph from a start room by
  matching open connectors, rejects overlaps on an occupancy grid, then enforces structure: exit
  at least N rooms from the start, one boss room, a quota of treasure rooms, a room-count range.
  Retries with the next seed step on failure. Output: grid, markers, and a room list (bounds,
  room id, tags) that modes can use for room activation, a minimap or fog.
- **Rendering:** per-tile floor colors (tiles get a `floor` palette color instead of the
  checker), and code-built props for decorative tiles (rocks, trees, water planes).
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
A state machine inside the mode: `announce → fight → cleared → intermission → ready → next`.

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
    { "event": "merchant", "weight": 2 },
    { "event": "lootPile", "weight": 3 },
    { "event": "ambush",   "weight": 1 }
  ]
}
```

New systems it needs: **interactables** (things on the map the party walks up to and confirms:
an NPC, a ready bell, a chest), a confirm input during play (A / E / tap the object), and a way
to point the player at stragglers (the drop arrows already do this for items).

### Dungeon crawl (planned)
Built on the room generator. Instead of a stream of off-screen spawns, rooms hold their enemies
(from spawn markers) and wake when the party enters; clearing rooms, opening chests and finding
the exit drive progress. Floors chain: taking the exit builds the next floor from the run seed
and the floor number, keeping the party, XP and items. A boss room ends the final floor.

New systems: room activation (needs the generator's room list), chests and other interactables,
relics as the main reward, floor transitions (rebuild the map and clear enemies without ending
the run), probably a minimap.

### Mid-run save (planned, for dungeon crawl)
Save only at checkpoints (entering a floor, or between waves), never mid-fight, so there's no
need to store enemies, projectiles or effects. A checkpoint stores: level id, run seed, floor or
wave number, mode state (`mode.serialize()` / `restore()`), time, XP and level, gold this run,
party units (unit id, level, capstone id, HP, run stats), formation slot, rerolls and banishes
used, banished cards, favored/banned tags, relics. Units and items are code referenced by stable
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
overrides, a drop table override, enemy speed. A challenge list (`data/challenges/*.json`: name,
level, extra rules, maybe an unlock or reward) can sit on top without engine changes.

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
- Seeded run RNG (`js/rng.js`): `g.seed`, `g.rng`, and `subRng(seed, label)` for separate
  streams (map generation, wave rolls).
- `data/levels/field.json`: a 72x72 wrapping test map with a timed Monolith event.
- Fixed in passing: enemy instancing capacity didn't include the Enemy Spawns bonus, so enemies
  past the base cap were invisible.

## Open questions
Maps and rooms
1. Room sizes: free sizes joined only by connectors, or multiples of a fixed cell (say 16x16)?
   Fixed cells make generation, minimaps and "rooms per floor" much simpler; free sizes give more
   variety.
2. May rooms be rotated or mirrored by the generator? It multiplies variety, but any
   directional art (a light source, a river's flow) would have to allow it.
3. Tile properties beyond wall and floor: water (blocks walking but not projectiles?), slowing
   ground, hazards, tall versus low walls that block sight or shots. Which matter first?
4. Dungeon scale: rooms per floor, floors per run, and roughly how long a full run should take.
5. Dungeon enemies: only placed in rooms and woken on entry (doors close until cleared?), or a
   slow stream as well so backtracking isn't free?

Waves
6. Starting the next wave: a menu prompt, or walking up to something on the map (a bell, the
   NPC) and pressing A? Which button confirms during play on a controller?
7. NPC purchases: paid with run gold (lowering what you take home), a separate run-only
   currency, or other costs (HP, XP, a unit)?
8. Pure "kill everything" waves, or a time limit per wave too? How should stragglers be handled
   (arrows, auto-pull, a timer)?

Dungeon and saves
9. Is checkpoint-only saving (floor start, between waves) acceptable? One suspended run in total,
   or one per mode?
10. Relics: should they be designed before dungeon crawl (they look like its main reward)?

Rules and challenges
11. How should players reach challenge setups: a Challenges menu of presets, a custom run
    options screen with toggles, or both? Do challenges reward anything?
12. How large can "absurdly large" parties get? Past ~37 the formation grid needs to grow.
13. Should map and mode be picked separately (any map with any mode), or always as a bundled
    level like now?
14. Records: survival tracks best time per level. What should waves (wave reached?) and dungeons
    (floor reached? clear time?) record?
