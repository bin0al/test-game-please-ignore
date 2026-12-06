// Loads the JSON data files (game settings, palette, enemies, drops, shop, level) and validates
// cross-references so mistakes show up as console warnings. Units and tags live in code
// (js/units/, js/tags.js).
import * as THREE from 'three';
import { specToRgb, rgbToCss } from './color.js';

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Failed to load ${path}: ${res.status}`);
  try {
    return await res.json();
  } catch (e) {
    throw new Error(`Invalid JSON in ${path}: ${e.message}`);
  }
}

const DROP_EFFECTS = ['heal', 'healPercent', 'buff', 'collectAll'];
const BUFF_STATS = ['damage', 'attackSpeed'];

export async function loadData(levelId) {
  const [game, palette, enemies, drops, shop] = await Promise.all([
    fetchJson('./data/game.json'),
    fetchJson('./data/palette.json'),
    fetchJson('./data/enemies.json'),
    fetchJson('./data/drops.json'),
    fetchJson('./data/shop.json'),
  ]);
  const level = await fetchJson(`./data/levels/${levelId ?? game.startingLevel}.json`);

  const warnings = [];
  const warn = msg => warnings.push(msg);

  // Palette
  const colors = {};
  for (const [key, spec] of Object.entries(palette.colors)) {
    const rgb = specToRgb(spec);
    colors[key] = { spec, rgb, css: rgbToCss(rgb), three: new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace) };
  }
  const color = ref => {
    if (typeof ref === 'string' && colors[ref]) return colors[ref];
    try {
      const rgb = specToRgb(ref);
      return { rgb, css: rgbToCss(rgb), three: new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace) };
    } catch {
      warn(`Unknown color "${JSON.stringify(ref)}"; using magenta.`);
      return color('#ff00ff');
    }
  };

  const enemyById = Object.fromEntries(enemies.enemies.map(e => [e.id, e]));
  for (const e of enemies.enemies) if (!colors[e.color]) warn(`Enemy "${e.id}": unknown palette color "${e.color}".`);
  for (const s of level.spawns) if (!enemyById[s.enemy]) warn(`Level "${level.id}": unknown enemy "${s.enemy}".`);

  // Drops
  for (const e of drops.table) {
    if (e.pickup && !drops.pickups[e.pickup]) warn(`drops.json: table entry uses unknown pickup "${e.pickup}".`);
    if (!e.pickup && !e.rollAgain) warn(`drops.json: table entry needs "pickup" or "rollAgain".`);
    if (!(e.weight > 0)) warn(`drops.json: table entry "${e.pickup ?? e.name}" needs a positive weight.`);
  }
  for (const [id, p] of Object.entries(drops.pickups)) {
    if (!colors[p.color]) warn(`drops.json pickup "${id}": unknown palette color "${p.color}".`);
    for (const e of p.effects ?? []) {
      if (!DROP_EFFECTS.includes(e.type)) warn(`drops.json pickup "${id}": unknown effect "${e.type}".`);
      if (e.type === 'buff' && !BUFF_STATS.includes(e.stat)) warn(`drops.json pickup "${id}": buff stat should be one of ${BUFF_STATS.join(', ')}.`);
    }
  }

  // Shop
  const SHOP_FORMATS = ['percent', 'flat', 'count', 'unlock'];
  for (const u of shop.upgrades) {
    if (!u.id || !Array.isArray(u.costs) || !u.costs.length) warn(`shop.json: upgrade "${u.id ?? u.name}" needs an id and a list of costs.`);
    if (!SHOP_FORMATS.includes(u.format)) warn(`shop.json: upgrade "${u.id}" format should be one of ${SHOP_FORMATS.join(', ')}.`);
  }

  for (const w of warnings) console.warn(`[content] ${w}`);

  return { game, colors, color, enemyById, level, drops, shop, warnings };
}
