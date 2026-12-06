// Tile types. Every tile behaves as one of three kinds; how it looks is separate, so stone, cliff
// and rock can all be walls, sand, grass and road all floors, and water, lava and bushes all void.
//   floor: walkable.
//   wall:  blocks walking and shots; drawn as a raised block (`height`).
//   void:  blocks walking, shots fly over. Drawn flat in its `color`, or not at all without one
//          (transparent map pixels are uncolored void: empty space).
// Tile def keys: kind, color (palette key; floors without one use the floor checker), height,
// playerStart, marker. Room tiles add connector keys and gap filling (see js/rooms.js).
// Later behaviors (slowing ground, hazards) become extra keys read where they apply.
// No Three.js here, so js/rooms.js (and node tests) can use it.

export const KINDS = ['floor', 'wall', 'void'];

export const VOID_TILE = Object.freeze({ kind: 'void' });
export const UNKNOWN_TILE = Object.freeze({ kind: 'wall', height: 1 });

/** A tile's kind. Older defs used `walkable: true/false`, which still reads as floor/wall. */
export function tileKind(t) {
  if (t.kind) return t.kind;
  return t.walkable ? 'floor' : 'wall';
}

/** Problems with a level's or room set's tile defs, as strings. */
export function checkTiles(tiles, where, colors) {
  const out = [];
  for (const [id, t] of Object.entries(tiles ?? {})) {
    if (t.kind && !KINDS.includes(t.kind)) out.push(`${where}: tile "${id}" kind should be one of ${KINDS.join(', ')}.`);
    if (t.color && colors && !colors[t.color]) out.push(`${where}: tile "${id}" uses unknown palette color "${t.color}".`);
  }
  return out;
}
