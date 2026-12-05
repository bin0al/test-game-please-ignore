// Versioned save in localStorage. Content is referenced only by stable string IDs.
const KEY = 'test-game-please-ignore.save';
const VERSION = 1;

const fresh = () => ({ version: VERSION, runs: 0, totalKills: 0, levels: {}, characters: {} });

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
  // Add a step here whenever VERSION increases, e.g. if (save.version === 1) { ...; save.version = 2; }
  if (save.version !== VERSION) return fresh();
  return { ...fresh(), ...save };
}

export function writeSave(save) {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage full or blocked */ }
}

/** Records a finished run and returns the updated save. */
export function recordRun(save, { levelId, characterId, seconds, kills, level, won }) {
  save.runs++;
  save.totalKills += kills;
  const l = save.levels[levelId] ??= { bestSeconds: 0, wins: 0 };
  l.bestSeconds = Math.max(l.bestSeconds, seconds);
  if (won) l.wins++;
  const c = save.characters[characterId] ??= { runs: 0, bestLevel: 0 };
  c.runs++;
  c.bestLevel = Math.max(c.bestLevel, level);
  writeSave(save);
  return save;
}
