// Waves: "kill everything" waves. Each wave ends when every enemy it sent is dead. A wave is
// split into steps; a step sends its enemies, and the next step starts once enough of them are
// dead (all of them by default, or `next: { killed: n }`).
//
// Waves come from the level's `waves` list, then (with `generate`) are made up forever, growing
// with each wave: a bigger enemy budget, tougher enemy types unlocking, more steps, and a boss as
// the last step of every `bossEvery`-th wave. After a boss wave the run can end safely (extraction).
// An intermission event (js/intermissions.js) runs after every `eventEvery`-th wave. Between
// waves the next one starts when the player presses X (Space / E, or taps the on-screen line);
// it's also in the pause menu. Config is the level's `mode` block; see docs/content-schema.md.
import { formatTime, esc } from '../ui.js';
import { INTERMISSIONS } from '../intermissions.js';

const SPAWN_PER_SECOND = 25; // default rate a step's enemies enter at (they queue past maxEnemies)
const EVENTS = Object.keys(INTERMISSIONS);
// Made-up waves (level config "generate": { ... } overrides any of these).
const GENERATE = {
  budget: 12,          // enemy points in wave 1 (an enemy costs its `cost`)
  budgetPerWave: 5,    // added per wave after the first
  stepEvery: 3,        // one more step every this many waves...
  maxSteps: 3,         // ...up to this many
  bossEvery: 5, boss: 'tesseract',
  enemies: [],         // [{ enemy, cost, weight, fromWave }]
};
const KEY_LABEL = { gamepad: 'X', keyboard: 'Space', touch: 'Tap here' };

export class WavesMode {
  static id = 'waves';

  static summary(cfg) { return cfg.generate ? 'Endless waves' : `${cfg.waves?.length ?? 0} waves`; }

  /** Best-result text for menus from a level's save record. */
  static bestText(rec) {
    if (rec?.bestWave) return `best wave ${rec.bestWave}`;
    return rec?.bestClear ? `best clear ${formatTime(rec.bestClear)}` : '';
  }

  static check(cfg, data, where) {
    const out = [];
    const spawns = (list, at) => {
      for (const s of list ?? []) if (!data.enemyById[s.enemy]) out.push(`${where}: ${at} spawns unknown enemy "${s.enemy}".`);
    };
    if (!cfg.waves?.length && !cfg.generate) out.push(`${where}: waves mode needs a "waves" list or "generate".`);
    (cfg.waves ?? []).forEach((w, i) => {
      if (!w.steps?.length) out.push(`${where}: wave ${i + 1} needs a non-empty "steps" list.`);
      (w.steps ?? []).forEach((s, j) => spawns(s.spawn, `wave ${i + 1} step ${j + 1}`));
      if (typeof w.intermission === 'string' && !(cfg.intermissions ?? []).some(e => e.event === w.intermission) && !EVENTS.includes(w.intermission))
        out.push(`${where}: wave ${i + 1} names unknown intermission "${w.intermission}".`);
    });
    if (cfg.generate) {
      const gen = { ...GENERATE, ...cfg.generate };
      if (!gen.enemies.length) out.push(`${where}: generate needs an "enemies" list.`);
      for (const e of gen.enemies) {
        if (!data.enemyById[e.enemy]) out.push(`${where}: generate uses unknown enemy "${e.enemy}".`);
        if (!(e.cost > 0)) out.push(`${where}: generate enemy "${e.enemy}" needs a positive cost.`);
      }
      if (gen.boss && !data.enemyById[gen.boss]) out.push(`${where}: generate boss "${gen.boss}" doesn't exist.`);
    }
    for (const e of cfg.intermissions ?? []) {
      if (!EVENTS.includes(e.event)) out.push(`${where}: unknown intermission event "${e.event}" (one of ${EVENTS.join(', ')}).`);
      out.push(...(INTERMISSIONS[e.event]?.check?.(e, data, where) ?? []));
    }
    return out;
  }

  constructor(g, cfg) {
    this.g = g;
    this.cfg = cfg;
    this.authored = cfg.waves ?? [];
    this.gen = cfg.generate ? { ...GENERATE, ...cfg.generate } : null;
    this.endless = !!this.gen;
    this.wave = 0;          // 1-based number of the current (or just cleared) wave
    this.waveDef = null;
    this.phase = 'start';   // 'fight' | 'intermission' | 'ready' | 'done'
    this.steps = [];        // the current fight's steps: { def, total, spawned, killed }
    this.queue = [];        // enemies waiting to enter: { def, step }
    this.spawnAcc = 0;
    this.canExtract = false; // after a boss wave: the run can end safely until the next wave starts
  }

  get maxEnemies() { return Math.round((this.cfg.maxEnemies ?? 300) * (1 + this.g.enemyBonus.spawns)); }

  start() { this.beginWave(); }

  enemyHpGrowth() { return 1 + (this.cfg.enemyHpGrowthPerWave ?? 0) * Math.max(0, this.wave - 1); }

  /** Waves fully cleared so far (for records). */
  wavesCleared() { return this.phase === 'fight' && !this.inAmbush ? this.wave - 1 : this.wave; }

  /** Wave n's definition: from the level's list, then made up (once: the HUD peeks at the next one). */
  waveAt(n) { return (this.made ??= {})[n] ??= this.authored[n - 1] ?? (this.gen ? this.generateWave(n) : null); }
  get lastWave() { return this.endless ? Infinity : this.authored.length; }

  /** Enemies of the current fight still alive or waiting to enter. */
  remaining() { return this.steps.reduce((a, s) => a + s.total - s.killed, 0); }

  hudText() {
    const n = this.endless ? '' : `/${this.authored.length}`, t = formatTime(this.g.time);
    if (this.phase === 'fight') return `Wave ${this.wave}${n} · ${this.remaining()} left · ${t}`;
    if (this.phase === 'done') return `All ${this.authored.length} waves cleared · ${t}`;
    return `Wave ${this.wave} cleared · ${t}`;
  }

  // ---------- Made-up waves ----------

  /**
   * A wave from the budget: split into steps (more as waves go on), each step one or two enemy
   * types bought with its share. A later step starts when 50-90% of the one before is dead. Boss
   * waves end with the boss, once everything else is dead.
   */
  generateWave(n) {
    const c = this.gen, g = this.g, rng = g.rng;
    const avail = c.enemies.filter(e => n >= (e.fromWave ?? 1) && g.data.enemyById[e.enemy]);
    const budget = c.budget + c.budgetPerWave * (n - 1);
    const stepCount = Math.min(c.maxSteps, 1 + Math.floor((n - 1) / c.stepEvery));
    const steps = [];
    for (let i = 0; i < stepCount && avail.length; i++) {
      const kinds = g.weightedPick(avail.map(e => ({ ...e, w: e.weight ?? 1 })), avail.length > 1 && rng() < 0.5 ? 2 : 1);
      const spawn = kinds.map(e => ({ enemy: e.enemy, count: Math.max(1, Math.round(budget / stepCount / kinds.length / e.cost)) }));
      const total = spawn.reduce((a, s) => a + s.count, 0);
      steps.push({ spawn, ...(i < stepCount - 1 ? { next: { killed: Math.ceil(total * (0.5 + rng() * 0.4)) } } : {}) });
    }
    const boss = c.bossEvery && c.boss && n % c.bossEvery === 0;
    if (boss) steps.push({ spawn: [{ enemy: c.boss, count: 1 }] }); // (the boss announces itself)
    return { steps, boss, announce: boss ? `Wave ${n}: boss wave!` : undefined };
  }

  // ---------- Fights ----------

  beginWave() {
    const g = this.g;
    this.wave++;
    this.waveDef = this.waveAt(this.wave);
    this.canExtract = false;
    g.hud.setHint('');
    g.hud.toast(this.waveDef.announce ?? `Wave ${this.wave} Begins!`);
    g.fixtures.waveStarted();
    for (const b of g.partyBuffs) if (b.wave) b.pending = false; // next-wave buffs kick in
    this.fight(this.waveDef.steps);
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
    if (this.phase === 'fight' && this.steps.length === this.stepDefs.length && this.remaining() === 0) this.fightCleared();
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
    if (this.inAmbush) { this.inAmbush = false; this.becomeReady(); return; }
    g.partyBuffs = g.partyBuffs.filter(b => !b.wave || b.pending); // this wave's buffs end
    if (this.wave >= this.lastWave) {
      this.phase = 'done';
      g.offerExit({ endlessAllowed: false, title: 'Victory!' });
      return;
    }
    if (this.waveDef.boss) this.canExtract = this.extractPending = true;
    this.intermission();
  }

  updateSpawning(dt) {
    if (!this.queue.length) return;
    const g = this.g, cap = this.maxEnemies;
    this.spawnAcc = Math.min(this.spawnAcc + (this.cfg.spawnPerSecond ?? SPAWN_PER_SECOND) * dt, 50);
    while (this.spawnAcc >= 1 && this.queue.length && (g.enemies.list.length < cap || this.queue[0].def.boss)) {
      const q = this.queue[0], e = g.enemies.spawnOffscreen(q.def);
      if (!e) break; // no spot found this frame: try again next frame
      this.queue.shift();
      e.waveStep = q.step;
      q.step.spawned++;
      this.spawnAcc--;
    }
  }

  // ---------- Between waves ----------

  /** The wave's own intermission if it names one, else an event from the pool every `eventEvery` waves. */
  intermission() {
    const g = this.g, w = this.waveDef;
    this.phase = 'intermission';
    let ev = null;
    if (typeof w.intermission === 'string') ev = (this.cfg.intermissions ?? []).find(e => e.event === w.intermission) ?? { event: w.intermission };
    else if (w.intermission !== false && this.wave % (this.cfg.eventEvery ?? 1) === 0) {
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

  becomeReady() { this.phase = 'ready'; }

  /** X / Space / E, or a tap on the hint line: begin the next wave. */
  onAction() { if (this.phase === 'ready') this.beginWave(); }

  /** "Keep going" on the extraction screen after a boss wave. */
  continueEndless() { this.canExtract = false; }

  pauseOptions() {
    if (this.phase !== 'ready') return [];
    const skips = this.g.fixtures.skippable();
    const out = [{
      html: `<div class="opt-title">Begin wave ${this.wave + 1}</div><div class="opt-desc">${this.waveAt(this.wave + 1)?.boss ? 'A boss wave' : 'The next wave'}${skips.length ? ` · skips ${esc(skips.join(', '))}` : ''}</div>`,
      onSelect: () => { this.g.resume(); this.beginWave(); },
    }];
    if (this.canExtract) out.push({ html: '<div class="opt-title">Finish run</div><div class="opt-desc">Leave safely with all your gold</div>', onSelect: () => this.g.finishRun() });
    return out;
  }

  update(dt) {
    const g = this.g;
    this.updateSpawning(dt);
    // After a boss wave: offer to leave once its relic chest has been opened.
    if (this.extractPending && this.phase === 'ready' && !g.fixtures.list.some(f => f.relicChest)) {
      this.extractPending = false;
      g.offerExit({ endlessAllowed: true, title: 'Boss defeated!', keepGoing: `Begin wave ${this.wave + 1} when you're ready. Enemies keep getting stronger.` });
      return;
    }
    if (this.phase === 'ready') {
      const skips = g.fixtures.skippable(), key = KEY_LABEL[g.input.lastDevice] ?? 'Space';
      g.hud.setHint(`<kbd>${key}</kbd> Begin wave ${this.wave + 1}${this.waveAt(this.wave + 1)?.boss ? ' (boss wave)' : ''}${skips.length ? `<small>Skips ${esc(skips.join(', '))}</small>` : ''}`);
    } else g.hud.setHint('');
  }
}
