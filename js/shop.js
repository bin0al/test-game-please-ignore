// Permanent upgrades bought with gold between runs (data/shop.json). Ranks live in save.shop by
// upgrade id; refunds give back the full price, so players can try other builds freely.
import { writeSave } from './save.js';

export const rank = (save, id) => save.shop[id] ?? 0;

/** Price of the next rank, or null when maxed. */
export const nextCost = (save, u) => u.costs[rank(save, u.id)] ?? null;

/** Gold spent on an upgrade so far (what a full refund returns). */
export const spent = (save, u) => u.costs.slice(0, rank(save, u.id)).reduce((a, b) => a + b, 0);

export function buy(save, u) {
  const cost = nextCost(save, u);
  if (cost == null || save.gold < cost) return false;
  save.gold -= cost;
  save.shop[u.id] = rank(save, u.id) + 1;
  writeSave(save);
  return true;
}

/** Sells back the top rank for its full price. */
export function refund(save, u) {
  const r = rank(save, u.id);
  if (!r) return false;
  save.gold += u.costs[r - 1];
  save.shop[u.id] = r - 1;
  writeSave(save);
  return true;
}

export function refundAll(save, data) {
  for (const u of data.shop.upgrades) save.gold += spent(save, u);
  save.shop = {};
  writeSave(save);
}

/** Every upgrade's total bonus (rank × perRank), by id. Missing ids read as 0. */
export function shopBonus(save, data) {
  const b = {};
  for (const u of data.shop.upgrades) b[u.id] = rank(save, u.id) * u.perRank;
  return new Proxy(b, { get: (o, k) => o[k] ?? 0 });
}

/** Folds the shop's stat upgrades into the party's synergy mods (all bonuses add). */
export function applyShopMods(mods, s) {
  mods.damage = s.damage;
  mods.attackSpeed += s.attackSpeed;
  mods.range += s.range;
  mods.area += s.area;
  mods.xpGain += s.xpGain;
  mods.regenPerMinute += s.regen;
  mods.extraChoices += s.choices;
  mods.maxHp = s.maxHp;
  mods.defense = s.defense;
  mods.moveSpeed = s.moveSpeed;
  mods.pickupRange = s.collectRange;
  return mods;
}

/** "+20%", "+1 HP/min", "2", "Owned": an upgrade's bonus at `ranks` ranks. */
export function formatBonus(u, ranks) {
  const v = ranks * u.perRank;
  switch (u.format) {
    case 'percent': return `+${Math.round(v * 100)}%`;
    case 'flat': return `+${+v.toFixed(2)}${u.unit ?? ''}`;
    case 'unlock': return ranks ? 'Owned' : 'Not owned';
    default: return `+${v}`;
  }
}
