// Game modes: the rules of a run's flow (what spawns when, when it ends, what happens between
// fights). A level's `mode.type` picks one. Each mode is a class with:
//   static id, static summary(cfg), static check(cfg, data, where) -> warning strings,
//   static bestText(saveRecord) -> menu text ('' for none), static recordsClearTime (optional)
//   constructor(g, cfg), get maxEnemies, start(), update(dt), enemyHpGrowth(), hudText(),
//   continueEndless() (if it offers endless), optional onEnemyKilled(e), optional pauseOptions()
//   (extra pause-menu entries), optional onAction() (X / Space / E in play), optional
//   wavesCleared() (recorded as the level's best wave)
// The Game owns the party, combat, pickups and menus; a mode only decides pacing and the end.
// Planned modes (dungeon crawl) are described in docs/maps-and-modes.md.
import { SurvivalMode } from './survival.js';
import { WavesMode } from './waves.js';

export const MODES = Object.fromEntries([SurvivalMode, WavesMode].map(m => [m.id, m]));
