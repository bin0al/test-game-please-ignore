// Loads every JSON content file, resolves form inheritance and palette references,
// and validates cross-references so content mistakes show up as console warnings.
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

export const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Deep merge: objects merge key by key, arrays and primitives replace, null deletes the key. */
export function deepMerge(base, over) {
  const out = clone(base) ?? {};
  for (const [k, v] of Object.entries(over ?? {})) {
    if (v === null) delete out[k];
    else if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) out[k] = deepMerge(out[k], v);
    else out[k] = clone(v);
  }
  return out;
}

export function getPath(obj, path) {
  let o = obj;
  for (const key of path.split('.')) {
    if (o == null) return undefined;
    o = o[key];
  }
  return o;
}

export function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (o[keys[i]] == null) o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}

const PATTERNS = ['swing', 'thrust', 'projectile', 'strike', 'beam', 'sweepBeam', 'zone', 'summon'];
const ACTIVATIONS = ['cooldown', 'triggered', 'summonAttack', 'persistent'];
const EVENTS = ['attack', 'hit', 'kill', 'damaged', 'timer', 'levelUp', 'pickup'];
const DROP_EFFECTS = ['heal', 'healPercent', 'buff', 'collectAll'];
const EFFECTS = ['heal', 'healPercent', 'buff', 'randomBuff', 'spawnAttack', 'applyStatus', 'killSummon'];

export async function loadData(levelId) {
  const [game, stats, palette, statuses, enemies, characters, itemIndex, drops] = await Promise.all([
    fetchJson('./data/game.json'),
    fetchJson('./data/stats.json'),
    fetchJson('./data/palette.json'),
    fetchJson('./data/statuses.json'),
    fetchJson('./data/enemies.json'),
    fetchJson('./data/characters.json'),
    fetchJson('./data/items/index.json'),
    fetchJson('./data/drops.json'),
  ]);
  const level = await fetchJson(`./data/levels/${levelId ?? game.startingLevel}.json`);
  const itemList = await Promise.all(itemIndex.items.map(id => fetchJson(`./data/items/${id}.json`)));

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

  const statDefs = stats.stats;
  const statIds = new Set(statDefs.map(s => s.id));
  const statusById = Object.fromEntries(statuses.statuses.map(s => [s.id, s]));
  const enemyById = Object.fromEntries(enemies.enemies.map(e => [e.id, e]));

  // Items: resolve "extends" chains into complete forms.
  const items = {};
  for (const raw of itemList) {
    const where = `item "${raw.id}"`;
    if (items[raw.id]) warn(`Duplicate item id "${raw.id}".`);
    if (!['weapon', 'passive'].includes(raw.category)) warn(`${where}: category should be "weapon" or "passive".`);
    const forms = {};
    const resolving = new Set();
    const resolve = formId => {
      if (forms[formId]) return forms[formId];
      const f = raw.forms[formId];
      if (!f) { warn(`${where}: unknown form "${formId}".`); return { attacks: {}, triggers: [], tags: [] }; }
      if (resolving.has(formId)) { warn(`${where}: form "${formId}" extends itself.`); return f; }
      resolving.add(formId);
      const { extends: parent, ...own } = f;
      const merged = parent ? deepMerge(resolve(parent), own) : deepMerge({}, own);
      merged.id = formId;
      merged.attacks ??= {};
      merged.triggers ??= [];
      merged.tags ??= [];
      forms[formId] = merged;
      return merged;
    };
    for (const formId of Object.keys(raw.forms)) resolve(formId);

    const upgrades = {};
    for (const u of raw.upgrades) {
      if (upgrades[u.id]) warn(`${where}: duplicate upgrade id "${u.id}".`);
      upgrades[u.id] = u;
    }
    const roots = raw.upgrades.filter(u => !u.requires);
    if (roots.length !== 1) warn(`${where}: needs exactly one upgrade without "requires" (found ${roots.length}).`);

    // Validate upgrades and forms
    const formAtUpgrade = u => {
      let n = u;
      while (n) { if (n.setForm) return forms[n.setForm]; n = upgrades[n.requires]; }
      return null;
    };
    for (const u of raw.upgrades) {
      const uw = `${where} upgrade "${u.id}"`;
      if (u.requires && !upgrades[u.requires]) warn(`${uw}: requires unknown upgrade "${u.requires}".`);
      if (u.requires && upgrades[u.requires] && upgrades[u.requires].level !== u.level - 1) warn(`${uw}: level ${u.level} should be one more than "${u.requires}".`);
      if (u.setForm && !raw.forms[u.setForm]) warn(`${uw}: setForm "${u.setForm}" does not exist.`);
      if (!u.description) warn(`${uw}: missing description.`);
      for (const s of u.stats ?? []) if (!statIds.has(s.stat)) warn(`${uw}: unknown stat "${s.stat}".`);
      const form = formAtUpgrade(u);
      for (const m of u.modify ?? []) {
        if (!['add', 'percent', 'set'].includes(m.op)) warn(`${uw}: modify op "${m.op}" should be add, percent or set.`);
        if (m.attack && !Object.values(forms).some(f => f.attacks[m.attack])) warn(`${uw}: no form has attack "${m.attack}".`);
        if (m.trigger && !Object.values(forms).some(f => f.triggers.some(t => t.id === m.trigger))) warn(`${uw}: no form has trigger "${m.trigger}".`);
        if (!m.attack && !m.trigger) warn(`${uw}: modify needs "attack" or "trigger".`);
        if (form && m.attack && form.attacks[m.attack] && getPath(form.attacks[m.attack], m.param) === undefined && m.op !== 'set')
          warn(`${uw}: attack "${m.attack}" has no param "${m.param}" in form "${form.id}".`);
      }
    }
    for (const f of Object.values(forms)) {
      const fw = `${where} form "${f.id}"`;
      for (const [aid, a] of Object.entries(f.attacks)) {
        if (!PATTERNS.includes(a.pattern)) warn(`${fw} attack "${aid}": unknown pattern "${a.pattern}".`);
        if (!ACTIVATIONS.includes(a.activation)) warn(`${fw} attack "${aid}": unknown activation "${a.activation}".`);
        const st = a.applyStatus ?? a.explode?.applyStatus;
        if (st && !statusById[st.status]) warn(`${fw} attack "${aid}": unknown status "${st.status}".`);
        for (const sa of a.summon?.attacks ?? []) if (!f.attacks[sa]) warn(`${fw}: summon attack "${sa}" is not defined in this form.`);
      }
      for (const t of f.triggers) {
        if (!EVENTS.includes(t.on)) warn(`${fw} trigger "${t.id}": unknown event "${t.on}".`);
        if (t.attack && !f.attacks[t.attack]) warn(`${fw} trigger "${t.id}": unknown attack "${t.attack}".`);
        for (const e of t.effects ?? []) {
          if (!EFFECTS.includes(e.type)) warn(`${fw} trigger "${t.id}": unknown effect "${e.type}".`);
          if (e.type === 'spawnAttack' && !f.attacks[e.attack]) warn(`${fw} trigger "${t.id}": spawnAttack "${e.attack}" not defined.`);
          for (const c of e.choices ?? []) if (!statIds.has(c.stat)) warn(`${fw}: unknown stat "${c.stat}".`);
          if (e.stat && !statIds.has(e.stat)) warn(`${fw}: unknown stat "${e.stat}".`);
        }
      }
    }
    items[raw.id] = { id: raw.id, name: raw.name, category: raw.category, forms, upgrades, root: roots[0], raw };
  }

  for (const c of characters.characters)
    for (const id of c.startingItems) if (!items[id]) warn(`Character "${c.id}": unknown starting item "${id}".`);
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
      if (e.stat && !statIds.has(e.stat)) warn(`drops.json pickup "${id}": unknown stat "${e.stat}".`);
    }
  }

  for (const w of warnings) console.warn(`[content] ${w}`);

  return { game, statDefs, statIds, colors, color, statusById, enemyById, characters: characters.characters, items, level, drops, warnings };
}
