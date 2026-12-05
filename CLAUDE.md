# Test Game Please Ignore

A browser-based Vampire Survivors-like bullet heaven game, hosted on GitHub Pages at
https://bin0al.github.io/test-game-please-ignore/

Claude writes most of the code; Travis handles design and direction. Keep setup and
tooling minimal: environment/workflow overhead has hurt motivation on past projects.

Travis's design notes: `docs/Design.md` (read it before design-related work; it wins over this file).
Content format reference: `docs/content-schema.md` (keep it in sync with the engine).

## Requirements
- Playable in the browser via GitHub Pages (project site, not the user github.io site)
- Targets PC + controller first (Xbox layout), also mouse/keyboard and mobile touch
  (drag anywhere for a virtual joystick). Menus: up/down moves, A confirms, B backs out;
  left/right only adjusts a value, never moves between items.
- Saved progress (localStorage, versioned save object, references content by stable ID)

## Architecture
- Plain JavaScript ES modules + HTML. No framework, no bundler, no build step.
- Three.js loaded from a CDN via an import map (do not use Vite; it conflicts with the import map approach).
- Use relative paths everywhere (`./js/game.js`, not `/js/game.js`) since the site lives in a subfolder.
- `.nojekyll` is at the repo root; keep it.
- Local dev: `npm run dev` (browser-sync with live reload on port 3000).
- `js/`: `main` boot, `game` state machine and run setup, `data` loading and validation,
  `items` upgrade paths and final attack params, `combat` attacks/projectiles/damage/triggers,
  `enemies`, `summons`, `player`, `person` (character model), `pickups` (XP gems and item drops), `map`,
  `spatial`, `fx`, `ui`, `input`, `save`, `color` (OKHSL/OKHSV).
- Debug keys: L = instant level-up, G = god mode. `window.game` is exposed for console poking.

## Visual style
- Extremely simple low-poly 3D, all built in code. Orthographic camera at a fixed tilt.
- Colors come from `data/palette.json` in okhsl. Bright, saturated colors only where the
  player's attention is required (e.g. player flashing red when hurt).
- Enemies: floating shapes (octahedron, cube, torus), flat shading, bob and spin.
- Player: bendy "restroom sign person" with tube limbs rebuilt per frame.
- Levels: walls extruded from the map grid. Fake shadows are dark circles.

## Performance
- Game logic runs on a flat 2D plane; 3D is for rendering only.
- One InstancedMesh per enemy type and per projectile shape.
- Spatial hashing for collisions; enemies path around walls with a BFS flow field.

## Data-driven content
- Weapons, passives, characters, enemies, statuses, drops, levels and stats are JSON in `data/`.
  Maps are PNGs read pixel by pixel through each level's color legend.
- Weapons and passives share one schema: forms (with `extends`), attacks (pattern + params),
  triggers (event + conditions + effects), and an upgrade tree where each level-up branch
  is its own card.
- Prefer explicit, clearly named JSON keys over hidden behavior. Don't let the JSON grow
  into a scripting language.
- Every damage source records its item and trigger depth; trigger chains stop at
  `game.maxTriggerDepth`.

## Settled design decisions
- HP and damage are fractional. All bonuses stack additively, including item upgrades
  and player stats: `(base + adds) × (1 + percents) ÷ (1 + attack speed)`.
- Defense/armor is flat with a minimum of 1 damage for hits above 1.
- Attack Speed divides cooldowns.
- Buffs and statuses refresh on reapply by default (`onReapply` can say extend or stack).
- Maps have interior walls; enemies pathfind with a flow field.
