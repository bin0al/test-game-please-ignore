// Survival: enemies stream in on a timeline until the level's time is up, then the player may
// finish or keep going in endless mode (offered again every ENDLESS_EXIT_EVERY seconds).
// Config is the level's `mode` block; see docs/content-schema.md.
import { formatTime } from '../ui.js';

const ENDLESS_EXIT_EVERY = 300; // seconds between chances to leave an endless run
// A boss arrives `lead` seconds before every `every`-second mark (4:00, 9:00, 14:00...), so there's
// time to beat it before the next chance to leave, without having to. Level config: "boss": { ... } or false.
const BOSS = { enemy: 'tesseract', every: 300, lead: 60 };

export class SurvivalMode {
  static id = 'survival';

  /** Short line for menus ("Survive 10:00"). */
  static summary(cfg) { return `Survive ${formatTime(cfg.durationSeconds)}`; }

  /** Best-result text for menus from a level's save record. */
  static bestText(rec) { return rec?.bestSeconds ? `best ${formatTime(rec.bestSeconds)}` : ''; }

  /** Content problems in a level's mode block, as strings. */
  static check(cfg, data, where) {
    const out = [];
    if (!(cfg.durationSeconds > 0)) out.push(`${where}: survival needs a positive durationSeconds.`);
    for (const s of cfg.spawns ?? []) if (!data.enemyById[s.enemy]) out.push(`${where}: spawn uses unknown enemy "${s.enemy}".`);
    if (cfg.boss !== false && !data.enemyById[{ ...BOSS, ...cfg.boss }.enemy]) out.push(`${where}: boss enemy "${{ ...BOSS, ...cfg.boss }.enemy}" doesn't exist.`);
    for (const ev of cfg.events ?? []) {
      if (!(ev.atSecond >= 0)) out.push(`${where}: an event needs atSecond.`);
      for (const s of ev.spawn ?? []) if (!data.enemyById[s.enemy]) out.push(`${where}: event at ${ev.atSecond}s spawns unknown enemy "${s.enemy}".`);
    }
    return out;
  }

  constructor(g, cfg) {
    this.g = g;
    this.cfg = cfg;
    this.spawnAcc = {};
    this.endless = false;
    this.nextExit = cfg.durationSeconds;
    this.events = [...(cfg.events ?? [])].sort((a, b) => a.atSecond - b.atSecond);
    this.nextEvent = 0;
    this.boss = cfg.boss === false ? null : { ...BOSS, ...cfg.boss };
    this.nextBoss = this.boss ? this.boss.every - this.boss.lead : Infinity;
  }

  /** Most enemies alive at once (Enemy Spawns raises it along with the rate). */
  get maxEnemies() { return Math.round((this.cfg.maxEnemies ?? 300) * (1 + this.g.enemyBonus.spawns)); }

  start() {}

  /** Clock for enemy HP growth and spawn rates. Past the level's duration it can stop (scalingStopsAtDuration). */
  scalingTime() {
    const c = this.cfg;
    return c.endless?.scalingStopsAtDuration ? Math.min(this.g.time, c.durationSeconds) : this.g.time;
  }

  /** Multiplier on a newly spawned enemy's HP from how long the run has gone. */
  enemyHpGrowth() { return 1 + (this.cfg.enemyHpGrowthPerMinute ?? 0) * (this.scalingTime() / 60); }

  hudText() { return formatTime(this.g.time) + (this.endless ? ' · endless' : ''); }

  update(dt) {
    const g = this.g;
    this.updateSpawning(dt);
    // (no spot found this frame: try again next frame; it announces itself)
    if (g.time >= this.nextBoss && g.enemies.spawnOffscreen(g.data.enemyById[this.boss.enemy])) this.nextBoss += this.boss.every;
    while (this.nextEvent < this.events.length && this.events[this.nextEvent].atSecond <= g.time) this.runEvent(this.events[this.nextEvent++]);
    if (g.time >= this.nextExit) {
      this.nextExit = g.time + ENDLESS_EXIT_EVERY;
      g.offerExit({ endlessAllowed: !!this.cfg.endless?.allowed, nextExit: this.nextExit });
    }
  }

  /** "Keep going" on the exit screen. */
  continueEndless() { this.endless = true; }

  /** A timed event: an announcement and/or a burst of enemies (bosses, ambushes). */
  runEvent(ev) {
    const g = this.g;
    if (ev.announce) g.hud.toast(ev.announce);
    for (const s of ev.spawn ?? []) {
      const def = g.data.enemyById[s.enemy];
      for (let i = 0; i < (s.count ?? 1); i++) g.enemies.spawnOffscreen(def);
    }
  }

  updateSpawning(dt) {
    const g = this.g, en = g.enemies, cap = this.maxEnemies;
    if (en.list.length >= cap) return;
    const more = 1 + g.enemyBonus.spawns;
    const t = this.scalingTime();
    for (const s of this.cfg.spawns ?? []) {
      // keepsGrowing: past toSecond the rate keeps climbing at the same slope (long and endless runs).
      if (t < s.fromSecond || (t > s.toSecond && !s.keepsGrowing)) continue;
      const k = (t - s.fromSecond) / Math.max(1, s.toSecond - s.fromSecond);
      const rate = (s.perSecondStart + (s.perSecondEnd - s.perSecondStart) * k) * more;
      this.spawnAcc[s.enemy] = (this.spawnAcc[s.enemy] ?? 0) + rate * dt;
      while (this.spawnAcc[s.enemy] >= 1 && en.list.length < cap) {
        this.spawnAcc[s.enemy] -= 1;
        en.spawnOffscreen(g.data.enemyById[s.enemy]);
      }
    }
  }
}
