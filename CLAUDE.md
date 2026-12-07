# Test Game Please Ignore

A browser-based Vampire Survivors-like bullet heaven game where you recruit a party of units, hosted on GitHub Pages at
https://bin0al.github.io/test-game-please-ignore/

Claude writes most of the code; Travis handles design and direction. Keep setup and
tooling minimal: environment/workflow overhead has hurt motivation on past projects.

Travis's design notes: `docs/Design.md` (read it before design-related work; it wins over this file).
Content reference: `docs/content-schema.md` (keep it in sync with the engine).
Maps, modes and run rules plan: `docs/maps-and-modes.md`.
Unit and tag source sheets: `docs/units/*.csv` (exported from Travis's Google Sheet).

## Requirements
- Playable in the browser via GitHub Pages (project site, not the user github.io site)
- Targets PC + controller first (Xbox layout), also mouse/keyboard and mobile touch
  (drag anywhere for a virtual joystick). Menus: up/down moves, A confirms, B backs out;
  left/right only adjusts a value, never moves between items. (Exception: the formation editor is a
  spatial grid, so all four directions move its cursor.) Y / Q / Tab switches formation in play.
- Saved progress (localStorage, versioned save object, references content by stable ID): gold,
  shop upgrade ranks, run records and settings

## Architecture
- Plain JavaScript ES modules + HTML. No framework, no bundler, no build step.
- Three.js loaded from a CDN via an import map (do not use Vite; it conflicts with the import map approach).
- Use relative paths everywhere (`./js/game.js`, not `/js/game.js`) since the site lives in a subfolder.
- `.nojekyll` is at the repo root; keep it.
- Local dev: `npm run dev` (browser-sync with live reload on port 3000).
- Room connector/stitching checks: `node tests/rooms.mjs` (plain node, no test framework).
- Unit model renders (Travis's design reference): `node tools/render-units.mjs` writes front/back PNGs of
  every unit, and of every capstone that changes a model, to `docs/unit-renders/`. Re-run and commit
  them whenever a unit or capstone is added or a unit's model changes. `tools/unit-sheet.html` shows them live.
- `js/`: `main` boot, `game` state machine, run setup and level-up offers, `data` JSON loading
  and validation, `modes/` (one file per game mode: pacing, bosses and run end; Survival and Wave Survival), `rules`
  (per-level run options: party size, unit pool, stat and enemy changes; challenges), `rng` (seeded run RNG), `tiles` (tile kinds: floor/wall/void), `rooms` (room connectors, exact-fit
  attaching and stitching for generated maps), `party` (units, HP, levels, buffs, formation), `tags` (synergy tiers -> `mods`),
  `units/` (one file per unit, plus `kit` model helpers and `common` shared attacks), `combat`
  (targeting, damage pipeline, DoTs/chill/chains/blasts/zones/projectiles, heals and buffs),
  `intermissions` (between-wave events and the fixtures the party walks into to use them),
  `relics` (relic rolls and mods), `enemies`, `tesseract` (the boss's 4D model), `person` (base body model), `pickups` (XP gems, gold coins and item drops), `shop` (permanent upgrades), `formation` (layouts, saved formations, unit offsets) and
  `formationEditor` (the spot-picking editor screen), `map`, `spatial`,
  `fx`, `ui`, `input`, `save`, `settings`, `color` (OKHSL/OKHSV).
- Debug menu: pause, then enter the Konami code (see `docs/content-schema.md`); the unlock lasts one browser session.
- Clean-start testing: main menu → Settings → Erase save data. `window.game` is exposed for console poking.
- Player settings (text size, zoom, camera tilt/rotation, screen filter) live in `js/settings.js` and the save.

## Visual style
- Extremely simple low-poly 3D, all built in code. Orthographic camera at a fixed tilt.
- Colors come from `data/palette.json` in okhsl. Bright, saturated colors only where the
  player's attention is required (e.g. a unit flashing red when hurt).
- Enemies: floating shapes (octahedron, cube, torus), flat shading, bob and spin.
- Units: bendy "restroom sign person" with tube limbs rebuilt per frame, dressed with hats,
  robes and props built in code so every unit is recognizable at a glance.
- Levels: walls extruded from the map grid. Fake shadows are dark circles.

## Performance
- Game logic runs on a flat 2D plane; 3D is for rendering only.
- One InstancedMesh per enemy type and per projectile shape. Units and drops are plain meshes (few of them).
- Spatial hashing for collisions; enemies path around walls with a BFS flow field.

## Content
- Units and tags are code (`js/units/`, `js/tags.js`): each unit is a small module with its own
  attack logic and model. Shared mechanics (and every synergy) live in `combat.js` helpers so
  units get them for free. Keep tunable numbers easy to find in each unit file.
- Enemies, drops, levels, palette and game settings stay small JSON files in `data/`.
  A level is `map` + `mode` + `rules`; levels are listed in `data/levels/index.json`.
  Maps are PNGs read pixel by pixel through each level's color legend, and may wrap at the edges.
- Every hit carries `src = { unit }` so kills and effects know which unit caused them.

## Settled design decisions
- Party of up to 7 units (10 with Party Size upgrades; run rules can set up to 20) steered together; each unit has its own HP; the run ends when all fall.
  Dead units stay dead (except Guardian Angel revives) but can be recruited again.
- Formations: saved in a library; two are assigned to in-game slots and switched with Y. Unit i
  stands at the formation's position i; the steering point is the middle of the occupied spots.
- Picking a unit you already have levels it up (max 5). A full party is offered only level-ups;
  ground-drop items fill choices units can't. The formation faces the move direction, first unit leading. Runs start by picking a tag; you get a random unit with it.
- Tag tiers at 2/3/4 unique units, all reached tiers active. Buffs that name their tag affect only
  those units; others affect the whole party. Interdimensional tiers are deliberate penalties.
- Ballistic units: attack speed sets the shot interval; magazine and reload are per unit.
- HP and damage are fractional. All bonuses stack additively:
  `base × (1 + percents) ÷ (1 + attack speed)`.
- Defense/armor is flat with a minimum of 1 damage for hits above 1.
- Gold is spent in the shop; refunds return the full price. Finishing a run (at the level's end, or
  every 5 minutes in endless) sweeps the floor and cashes leftover levels into gold; dying or
  quitting keeps 75% of the run's gold.
- Attack Speed divides cooldowns.
- Buffs and statuses refresh on reapply by default (`onReapply` can say extend or stack).
- Maps have interior walls; enemies pathfind with a flow field.
