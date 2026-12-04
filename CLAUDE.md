# Test Game Please Ignore

A browser-based Vampire Survivors-like bullet heaven game, hosted on GitHub Pages at
https://bin0al.github.io/test-game-please-ignore/

Claude writes most of the code; Travis handles design and direction. Keep setup and
tooling minimal: environment/workflow overhead has hurt motivation on past projects.

## Requirements
- Playable in the browser via GitHub Pages (project site, not the user github.io site)
- Saved progress (localStorage, versioned save object, references content by stable ID)
- Controller support via the Gamepad API; keyboard and gamepad share one input layer

## Architecture
- Plain JavaScript ES modules + HTML. No framework, no bundler, no build step.
- Three.js loaded from a CDN via an import map (do not use Vite; it conflicts with the import map approach).
- Use relative paths everywhere (`./js/game.js`, not `/js/game.js`) since the site lives in a subfolder.
- `.nojekyll` is at the repo root; keep it.
- Local dev: `npm run dev` runs browser-sync with live reload:
  `npx browser-sync start --server --files "**/*.{html,js,json,png}"`

## Visual style
- Extremely simple low-poly 3D, all built in code (no asset files needed).
- Enemies: basic floating shapes (octahedron, cube, torus), flat shading, bob-and-spin animation.
- Player: a bendy "restroom sign person": sphere head, capsule body, limbs as tubes along
  curves rebuilt per frame, walk cycle driven by sine waves.
- Levels: tiles extruded from the map grid, fog to hide the edges.
- Fake shadows with dark circles instead of shadow maps.

## Performance
- Game logic runs on a flat 2D plane; 3D is for rendering only.
- One InstancedMesh per enemy type (draw calls are the bottleneck, not polygons).
- Spatial hashing for collisions.

## Data-driven content
Weapons, passives, characters and levels are defined in JSON; maps are bitmap PNGs
read pixel-by-pixel with a color → tile legend defined in JSON.

- Weapons = firing pattern (radial, aimed, orbit, aura, beam, drop) + projectile behavior
  (pierce, bounce, homing, lifetime) + numeric params.
- Weapons and passives share one vocabulary: triggers (onHit, onDamaged, onKill, onTimer,
  onLevelUp, onPickup...), conditions (HP threshold, chance, cooldown, tag match), and
  effects (temporary buff, spawn projectiles, teleport, invincibility, heal, status effect).
- Upgrades are tagged modifiers, e.g. `{"stat": "damage", "op": "mult", "value": 1.1, "tags": ["fire"]}`.
- Evolutions are recipes: weapon ID + passive ID → new weapon ID.
- Escape hatch for rare cases: `"behavior": "custom:<name>"` points at a JS function.
  Don't let the JSON grow into a scripting language.
- Every projectile records its source and the trigger that spawned it; enforce a recursion
  depth limit on trigger chains.
- Stable string IDs for all content.

## Open design decisions (being worked out before core development)
- Base stat list (damage, area, projectile count, projectile speed, pierce, cooldown, duration...)
- Stat stacking formula: which bonuses are additive vs multiplicative
- Buff behavior on retrigger: refresh, stack, or cap
- ~10 example weapons and ~10 example passives to validate the schema

## Next milestone
Placeholder index.html + package.json dev script, then a playable slice with 2–3 weapons
to test the JSON schema.
