// Versioned save in localStorage. Content is referenced only by stable string IDs.
import { defaultFormations } from './formation.js';

const KEY = 'test-game-please-ignore.save';
const VERSION = 4;

// gold: unspent gold. shop: upgrade id -> rank bought. runSetup: last tag favor/banish picks.
// formations: { list: saved formations, slots: [id, id] for the two in-game formations }.
export const fresh = () => ({ version: VERSION, runs: 0, totalKills: 0, totalGold: 0, gold: 0, unbankedGold: 0, shop: {}, runSetup: {}, formations: defaultFormations(), levels: {}, startTags: {}, settings: {} });

export function loadSave() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (!raw || typeof raw !== 'object') return fresh();
    return migrate(raw);
  } catch {
    return fresh();
  }
}

function migrate(save) {
  // Add a step here whenever VERSION increases.
  if (save.version === 1) { delete save.characters; save.startTags = {}; save.version = 2; } // characters became starting tags
  if (save.version === 2) save.version = 3; // gold and shop added (filled in from fresh())
  if (save.version === 3) save.version = 4; // formations added (filled in from fresh())
  if (save.version !== VERSION) return fresh();
  const out = { ...fresh(), ...save };
  if (!out.formations?.list?.length) out.formations = defaultFormations();
  return out;
}

export function writeSave(save) {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage full or blocked */ }
}

/** Erases all progress (gold, shop, records, settings) and returns a fresh save. */
export function resetSave() {
  const save = fresh();
  writeSave(save);
  return save;
}

/** Banks gold earned in a run (kept whether the run was won, lost or quit). */
export function addGold(save, amount) {
  amount = Math.floor(amount);
  if (amount <= 0) return;
  save.gold += amount;
  save.totalGold += amount;
  writeSave(save);
}

/** Records a finished run and returns the updated save. */
/** clearSeconds: for modes that record clear times, the run's time when it was won. */
/** wave: for wave modes, the number of waves cleared (best kept as bestWave). */
export function recordRun(save, { levelId, startTag, seconds, kills, level, won, clearSeconds = null, wave = null }) {
  save.runs++;
  save.totalKills += kills;
  const l = save.levels[levelId] ??= { bestSeconds: 0, wins: 0 };
  l.bestSeconds = Math.max(l.bestSeconds, seconds);
  if (won) l.wins++;
  if (wave != null) l.bestWave = Math.max(l.bestWave ?? 0, wave);
  if (won && clearSeconds != null) l.bestClear = Math.min(l.bestClear ?? Infinity, clearSeconds);
  const c = save.startTags[startTag] ??= { runs: 0, bestLevel: 0 };
  c.runs++;
  c.bestLevel = Math.max(c.bestLevel, level);
  writeSave(save);
  return save;
}
