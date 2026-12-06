// Game modes: the rules of a run's flow (what spawns when, when it ends, what happens between
// fights). A level's `mode.type` picks one. Each mode is a class with:
//   static id, static summary(cfg), static check(cfg, data, where) -> warning strings
//   constructor(g, cfg), get maxEnemies, start(), update(dt), enemyHpGrowth(), hudText(),
//   continueEndless() (if it offers endless), optional onEnemyKilled(e)
// The Game owns the party, combat, pickups and menus; a mode only decides pacing and the end.
// Planned modes (waves, dungeon crawl) are described in docs/maps-and-modes.md.
import { SurvivalMode } from './survival.js';

export const MODES = Object.fromEntries([SurvivalMode].map(m => [m.id, m]));
