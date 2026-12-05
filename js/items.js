// Inventory, upgrade paths, and resolution of final attack parameters.
//
// Final value of a numeric param = (base + all "add") * (1 + all "percent") / (1 + all "divide")
// "add" and "percent" come from both the item's upgrade path and the player's stats, so every
// bonus of one kind stacks additively, as the design asks.
import { clone, getPath, setPath } from './data.js';

export class ItemInstance {
  constructor(def) {
    this.def = def;
    this.path = [def.root];
    this.triggerState = {};   // per trigger id: { lastFired, timer }
    this.summon = null;       // set by the summon system
    this.dirty = true;
  }
  get level() { return this.path.length; }
  get node() { return this.path[this.path.length - 1]; }
  get formId() {
    for (let i = this.path.length - 1; i >= 0; i--) if (this.path[i].setForm) return this.path[i].setForm;
    return null;
  }
  get form() { return this.def.forms[this.formId]; }
  get modifiers() { return this.path.flatMap(n => n.modify ?? []); }
  get statBonuses() { return this.path.flatMap(n => n.stats ?? []); }
  nextUpgrades() { return Object.values(this.def.upgrades).filter(u => u.requires === this.node.id); }
  applyUpgrade(node) { this.path.push(node); this.dirty = true; }

  /** Rebuilds attack params and triggers from the form, path modifiers and player stats. */
  resolve(stats, statDefs) {
    const form = this.form;
    const mods = this.modifiers;
    this.attacks = {};
    for (const [attackId, base] of Object.entries(form.attacks)) {
      this.attacks[attackId] = resolveAttack(attackId, base, form.tags, mods.filter(m => m.attack === attackId), stats, statDefs);
    }
    this.triggers = form.triggers.map(t => {
      const out = clone(t);
      applyNumericMods(out, mods.filter(m => m.trigger === t.id).map(m => ({ path: m.param, op: m.op, value: m.value })));
      return out;
    });
    this.dirty = false;
  }
}

function resolveAttack(attackId, base, formTags, mods, stats, statDefs) {
  const p = clone(base);
  p.id = attackId;
  p.tags = p.tags ?? [...formTags];
  const list = mods.map(m => ({ path: m.param, op: m.op, value: m.value }));
  for (const s of statDefs) {
    for (const eff of s.affectsAttacks ?? []) {
      if (eff.requiresTag && !p.tags.includes(eff.requiresTag)) continue;
      if (typeof getPath(p, eff.param) !== 'number') continue;
      const v = stats[s.id] ?? 0;
      if (v) list.push({ path: eff.param, op: eff.op, value: v });
    }
  }
  applyNumericMods(p, list);
  if (typeof p.cooldown === 'number') p.cooldown = Math.max(0.05, p.cooldown);
  if (typeof p.count === 'number') p.count = Math.max(0, Math.round(p.count));
  if (typeof p.pierce === 'number') p.pierce = Math.max(0, Math.round(p.pierce));
  return p;
}

function applyNumericMods(target, list) {
  const acc = new Map();
  for (const m of list) {
    if (!acc.has(m.path)) acc.set(m.path, { add: 0, percent: 0, divide: 0, set: undefined });
    const a = acc.get(m.path);
    if (m.op === 'set') a.set = m.value;
    else a[m.op] += m.value;
  }
  for (const [path, a] of acc) {
    let v = a.set !== undefined ? a.set : getPath(target, path);
    if (typeof v === 'number') v = (v + a.add) * (1 + a.percent) / (1 + a.divide);
    else if (v === undefined && a.add) v = a.add;
    setPath(target, path, v);
  }
}

export class Inventory {
  constructor(data) {
    this.data = data;
    this.items = [];
    this.version = 0;
  }
  has(id) { return this.items.some(i => i.def.id === id); }
  count(category) { return this.items.filter(i => i.def.category === category).length; }
  canAdd(def) { return !this.has(def.id) && this.count(def.category) < (this.data.game.itemSlots[def.category] ?? 0); }
  add(def) {
    const inst = new ItemInstance(def);
    this.items.push(inst);
    this.version++;
    return inst;
  }
  upgrade(inst, node) { inst.applyUpgrade(node); this.version++; }

  /** Random level-up offers: each branch of a split is its own card. */
  offers(rng, count) {
    const pool = [];
    for (const inst of this.items) for (const node of inst.nextUpgrades()) pool.push({ type: 'upgrade', inst, def: inst.def, node });
    for (const def of Object.values(this.data.items)) if (this.canAdd(def)) pool.push({ type: 'new', def, node: def.root });
    const picks = [];
    while (picks.length < count && pool.length) picks.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    return picks;
  }
}

/** Display info for a level-up card or inventory entry. */
export function describeOffer(offer) {
  const def = offer.def;
  const node = offer.node;
  const formId = node.setForm ?? offer.inst?.formId;
  const form = def.forms[formId];
  const tags = new Set(form.tags);
  for (const a of Object.values(form.attacks)) for (const t of a.tags ?? []) tags.add(t);
  const isSplit = node.setForm && node.requires;
  return {
    title: form.name,
    subtitle: offer.type === 'new' ? `New ${def.category}` : isSplit ? `${def.name} path · Lv ${node.level}` : `Lv ${node.level}`,
    description: offer.type === 'new' || isSplit ? form.description : node.description,
    tags: [...tags],
    isSplit,
  };
}
