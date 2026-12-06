// Waves: a fixed list of waves. Each wave is "kill everything": it ends when every enemy it sent
// is dead. A wave is split into steps; a step sends its enemies, and the next step starts once
// enough of them are dead (all of them by default, or `next: { killed: n }`). Between waves an
// intermission event runs (js/intermissions.js: loot, an ambush, a merchant...), then a menu prompt starts the next wave
// whenever the player is ready (it opens by itself once nothing is left to pick up, and stays
// in the pause menu). Clearing the last wave wins the run. Config is the level's `mode` block;
// see docs/content-schema.md.
import { formatTime, esc } from '../ui.js';
import { INTERMISSIONS } from '../intermissions.js';

const SPAWN_PER_SECOND = 25; // default rate a step's enemies enter at (they queue past maxEnemies)
const EVENTS = Object.keys(INTERMISSIONS);

export class WavesMode {
  static id = 'waves';
  static recordsClearTime = true; // records: fastest clear (best survival time means nothing here)

  static summary(cfg) { return `${cfg.waves?.length ?? 0} waves`; }

  /** Best-result text for menus from a level's save record. */
  static bestText(rec) { return rec?.bestClear ? `best clear ${formatTime(rec.bestClear)}` : ''; }

  static check(cfg, data, where) {
    const out = [];
    const spawns = (list, at) => {
      for (const s of list ?? []) if (!data.enemyById[s.enemy]) out.push(`${where}: ${at} spawns unknown enemy "${s.enemy}".`);
    };
    if (!cfg.waves?.length) out.push(`${where}: waves mode needs a non-empty "waves" list.`);
    (cfg.waves ?? []).forEach((w, i) => {
      if (!w.steps?.length) out.push(`${where}: wave ${i + 1} needs a non-empty "steps" list.`);
      (w.steps ?? []).forEach((s, j) => spawns(s.spawn, `wave ${i + 1} step ${j + 1}`));
      if (typeof w.intermission === 'string' && !(cfg.intermissions ?? []).some(e => e.event === w.intermission) && !EVENTS.includes(w.intermission))
        out.push(`${where}: wave ${i + 1} names unknown intermission "${w.intermission}".`);
    });
    for (const e of cfg.intermissions ?? []) {
      if (!EVENTS.includes(e.event)) out.push(`${where}: unknown intermission event "${e.event}" (one of ${EVENTS.join(', ')}).`);
      out.push(...(INTERMISSIONS[e.event]?.check?.(e, data, where) ?? []));
    }
    return out;
  }

  constructor(g, cfg) {
    this.g = g;
    this.cfg = cfg;
    this.waves = cfg.waves ?? [];
    this.wave = 0;          // 1-based number of the current (or just cleared) wave
    this.phase = 'start';   // 'fight' | 'intermission' | 'ready' | 'done'
    this.steps = [];        // the current fight's steps: { def, total, spawned, killed }
    this.queue = [];        // enemies waiting to enter: { def, step }
    this.spawnAcc = 0;
    this.promptShown = false;
  }

  get maxEnemies() { return Math.round((this.cfg.maxEnemies ?? 300) * (1 + this.g.enemyBonus.spawns)); }

  start() { this.beginWave(); }

  enemyHpGrowth() { return 1 + (this.cfg.enemyHpGrowthPerWave ?? 0) * Math.max(0, this.wave - 1); }

  /** Enemies of the current fight still alive or waiting to enter. */
  remaining() { return this.steps.reduce((a, s) => a + s.total - s.killed, 0); }

  hudText() {
    const n = this.waves.length, t = formatTime(this.g.time);
    if (this.phase === 'fight') return `Wave ${this.wave}/${n} · ${this.remaining()} left · ${t}`;
    if (this.phase === 'done') return `All ${n} waves cleared · ${t}`;
    if (this.phase === 'ready') return `Wave ${this.wave} cleared · pause to begin wave ${this.wave + 1} · ${t}`;
    return `Wave ${this.wave} cleared · ${t}`;
  }

  // ---------- Fights ----------

  beginWave() {
    const w = this.waves[this.wave];
    this.wave++;
    this.g.hud.toast(w.announce ?? `Wave ${this.wave} Begins!`);
    this.g.fixtures.waveStarted();
    for (const b of this.g.partyBuffs) if (b.wave) b.pending = false; // next-wave buffs kick in
    this.fight(w.steps);
  }

  /** Starts a fight (a wave, or an ambush) from a list of steps. */
  fight(steps) {
    this.phase = 'fight';
    this.stepDefs = steps;
    this.steps = [];
    this.startStep(0);
  }

  startStep(i) {
    const def = this.stepDefs[i];
    const step = { def, index: i, total: 0, spawned: 0, killed: 0 };
    for (const s of def.spawn ?? []) {
      const enemy = this.g.data.enemyById[s.enemy];
      if (!enemy) continue;
      for (let k = 0; k < (s.count ?? 1); k++) { this.queue.push({ def: enemy, step }); step.total++; }
    }
    this.steps.push(step);
    if (def.announce) this.g.hud.toast(def.announce);
    this.checkStep(step);
  }

  /** Starts the next step once this one's trigger is met; ends the fight when everything is dead. */
  checkStep(step) {
    const last = this.steps[this.steps.length - 1];
    if (step === last && step.index + 1 < this.stepDefs.length) {
      const need = Math.min(step.def.next?.killed ?? step.total, step.total);
      if (step.killed >= need) this.startStep(step.index + 1);
    }
    if (this.steps.length === this.stepDefs.length && this.remaining() === 0) this.fightCleared();
  }

  onEnemyKilled(e) {
    const step = e.waveStep;
    if (!step || !this.steps.includes(step)) return;
    step.killed++;
    this.checkStep(step);
  }

  fightCleared() {
    const g = this.g;
    this.steps = [];
    if (this.phase === 'fight' && this.inAmbush) { this.inAmbush = false; this.becomeReady(); return; }
    g.partyBuffs = g.partyBuffs.filter(b => !b.wave || b.pending); // this wave's buffs end
    if (this.wave >= this.waves.length) {
      this.phase = 'done';
      g.offerExit({ endlessAllowed: false, title: 'Victory!' });
      return;
    }
    this.intermission();
  }

  updateSpawning(dt) {
    if (!this.queue.length) return;
    const g = this.g, cap = this.maxEnemies;
    this.spawnAcc = Math.min(this.spawnAcc + (this.cfg.spawnPerSecond ?? SPAWN_PER_SECOND) * dt, 50);
    while (this.spawnAcc >= 1 && this.queue.length && g.enemies.list.length < cap) {
      const q = this.queue[0], e = g.enemies.spawnOffscreen(q.def);
      if (!e) break; // no spot found this frame: try again next frame
      this.queue.shift();
      e.waveStep = q.step;
      q.step.spawned++;
      this.spawnAcc--;
    }
  }

  // ---------- Between waves ----------

  intermission() {
    const g = this.g, w = this.waves[this.wave - 1];
    this.phase = 'intermission';
    let ev = null;
    if (typeof w.intermission === 'string') ev = (this.cfg.intermissions ?? []).find(e => e.event === w.intermission) ?? { event: w.intermission };
    else if (w.intermission !== false) {
      const pool = (this.cfg.intermissions ?? []).filter(e => INTERMISSIONS[e.event]?.available?.(g, e) ?? true).map(e => ({ ...e, w: e.weight ?? 1 }));
      [ev] = g.weightedPick(pool, 1);
    }
    g.hud.toast(`Wave ${this.wave} cleared!`);
    if (ev && INTERMISSIONS[ev.event].run({ g, mode: this }, ev)) return; // it started a fight
    this.becomeReady();
  }

  /** An ambush intermission: a fight that has to be cleared before the next wave. */
  ambush(ev) {
    this.g.hud.toast(ev.announce ?? 'Ambush!');
    this.inAmbush = true;
    this.fight([{ spawn: ev.spawn ?? [] }]);
  }

  /** An event's buff for the next wave only (the Crystal Ball). */
  queueWaveBuff(buff) { this.g.addPartyBuff({ ...buff, duration: Infinity, wave: true, pending: true }); }

  becomeReady() {
    this.phase = 'ready';
    this.promptShown = false;
  }

  /** The "start the next wave" choice, for the ready prompt and the pause menu. */
  readyOption() {
    const next = this.wave + 1, w = this.waves[this.wave], skips = this.g.fixtures.skippable();
    const desc = w?.description ?? `${this.waves.length - this.wave} wave${this.waves.length - this.wave === 1 ? '' : 's'} left`;
    return {
      html: `<div class="opt-title">Begin wave ${next}</div><div class="opt-desc">${esc(desc)}${skips.length ? `<br>Skips: ${esc(skips.join(', '))}` : ''}</div>`,
      onSelect: () => { this.g.resume(); this.beginWave(); },
    };
  }

  pauseOptions() { return this.phase === 'ready' ? [this.readyOption()] : []; }

  update(dt) {
    this.updateSpawning(dt);
    // The ready prompt opens by itself once nothing is left on the floor to pick up.
    if (this.phase === 'ready' && !this.promptShown) {
      const g = this.g;
      // (and no event is still waiting to be touched, or fighting: a Mimic, a Champion).
      if (!g.gems.list.length && !g.coins.list.length && !g.drops.list.length && !g.enemies.list.length && !g.fixtures.holdsReady()) {
        this.promptShown = true;
        g.showPrompt({
          title: `Wave ${this.wave} cleared`,
          subtitle: 'Begin the next wave when you\'re ready. It\'s also in the pause menu.',
          options: [this.readyOption(), { html: '<div class="opt-title">Not yet</div><div class="opt-desc">Look around first</div>', onSelect: () => g.resume() }],
        });
      }
    }
  }
}
