// Game state machine (title, playing, levelup, paused, gameover) and per-run orchestration.
import * as THREE from 'three';
import { TileMap } from './map.js';
import { Player } from './player.js';
import { Inventory, describeOffer } from './items.js';
import { Combat } from './combat.js';
import { Enemies } from './enemies.js';
import { Summons } from './summons.js';
import { Gems, Drops } from './pickups.js';
import { Fx } from './fx.js';
import { Menu, Hud, tagChips, formatTime } from './ui.js';
import { loadSave, recordRun } from './save.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Game {
  constructor(data, renderer, input, dom) {
    this.data = data;
    this.renderer = renderer;
    this.input = input;
    this.menu = new Menu(dom.menu);
    this.hud = new Hud(dom.hud);
    this.save = loadSave();
    this.rng = Math.random;
    this.state = 'title';
    this.godMode = false;
    this.scene = new THREE.Scene();
    this.scene.background = data.color('background').three;
    const cam = data.game.camera;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    this.pitch = cam.pitchDegrees * Math.PI / 180;
    this.resize();
    addEventListener('resize', () => this.resize());
    this.hud.show(false);
    this.showTitle();
  }

  /** camera.viewHeight applies to the shorter screen side, so portrait phones see as much as desktops. */
  viewSize() {
    const v = this.data.game.camera.viewHeight, aspect = innerWidth / innerHeight;
    return aspect >= 1 ? { w: v * aspect, h: v } : { w: v, h: v / aspect };
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight);
    const { w, h } = this.viewSize();
    Object.assign(this.camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 });
    this.camera.updateProjectionMatrix();
  }

  /** Distance from the player to the farthest visible ground point (for off-screen spawning). */
  viewRadius() {
    const { w, h } = this.viewSize();
    return Math.hypot(w / 2, h / 2 / Math.sin(this.pitch));
  }

  formatStat(id, v) {
    const def = this.data.statDefs.find(s => s.id === id);
    const name = def?.name ?? id;
    const sign = v >= 0 ? '+' : '';
    if (def?.format === 'percent') return `${sign}${Math.round(v * 100)}% ${name}`;
    if (def?.format === 'perMinute') return `${sign}${+v.toFixed(2)} ${name}/min`;
    return `${sign}${+v.toFixed(2)} ${name}`;
  }

  // ---------- Runs ----------

  async startRun(character) {
    if (this.state === 'loading') return;
    this.state = 'loading';
    this.menu.hide();
    this.scene = new THREE.Scene();
    this.scene.background = this.data.color('background').three;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-6, 12, 4);
    this.scene.add(sun);

    this.character = character;
    this.map = this.mapCache ??= await TileMap.load(this.data.level, this.data);
    this.map.flowFrom = -1;
    this.map.buildMeshes(this.scene);
    this.fx = new Fx(this.scene);
    this.inventory = new Inventory(this.data);
    this.player = new Player(this, character);
    this.combat = new Combat(this);
    this.summons = new Summons(this);
    this.enemies = new Enemies(this);
    this.gems = new Gems(this);
    this.drops = new Drops(this);
    this.buffs = [];
    this.time = 0; this.kills = 0; this.level = 1; this.xp = 0;
    this.xpToNext = this.xpForLevel(1);
    this.pendingLevelUps = 0;
    this.rerollsUsed = 0;
    this.endless = false;
    this.survived = false;
    for (const id of character.startingItems) this.inventory.add(this.data.items[id]);
    this.recomputeStats();
    this.player.hp = this.player.stats.maxHp;
    this.state = 'playing';
    this.hud.show(true);
  }

  /** Clock used for enemy HP growth and spawn rates. In endless mode it can stop at the level's duration. */
  scalingTime() {
    const lvl = this.data.level;
    return this.endless && lvl.endless?.scalingStopsAtDuration ? Math.min(this.time, lvl.durationSeconds) : this.time;
  }

  rerollsLeft() {
    const r = this.data.game.levelUpRerolls;
    if (!r) return 0;
    return r.unlimited ? Infinity : Math.max(0, r.perRun - this.rerollsUsed);
  }

  xpForLevel(n) { const c = this.data.game.xpCurve; return c.firstLevel + c.increasePerLevel * (n - 1); }

  recomputeStats() {
    const stats = {};
    for (const s of this.data.statDefs) stats[s.id] = this.character.baseStats[s.id] ?? 0;
    for (const inst of this.inventory.items) for (const b of inst.statBonuses) stats[b.stat] += b.value;
    for (const b of this.buffs) stats[b.stat] += b.value;
    this.player.setStats(stats);
    for (const inst of this.inventory.items) inst.resolve(stats, this.data.statDefs);
    this.summons.sync();
    this.combat.syncRunners();
    this.statsDirty = false;
    this.lastInventoryVersion = this.inventory.version;
  }

  addBuff({ key, stat, value, duration, onReapply = 'refresh' }) {
    const cur = this.buffs.find(b => b.key === key);
    if (cur && onReapply === 'refresh') { cur.remaining = duration; cur.value = value; }
    else if (cur && onReapply === 'extend') cur.remaining += duration;
    else this.buffs.push({ key, stat, value, remaining: duration });
    this.statsDirty = true;
  }

  showBuffText(choice) { this.hud.toast(this.formatStat(choice.stat, choice.value)); }

  gainXp(v) {
    this.xp += v;
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level++;
      this.xpToNext = this.xpForLevel(this.level);
      this.pendingLevelUps++;
      this.combat.emit(null, 'levelUp', { depth: 0, owner: this.player });
    }
    this.combat.emit(null, 'pickup', { depth: 0, owner: this.player, amount: v });
  }

  onEnemyKilled(e) {
    this.kills++;
    this.gems.drop(e.x, e.y, e.xp);
    this.drops.onEnemyKilled(e);
  }

  onPlayerDeath() { this.endRun(false); }

  update(dt) {
    const input = this.input;
    const dbg = this.data.game.debug ?? {};
    if (dbg.instantLevelUpKey && input.justPressed(dbg.instantLevelUpKey)) this.gainXp(this.xpToNext - this.xp);
    if (dbg.godModeKey && input.justPressed(dbg.godModeKey)) { this.godMode = !this.godMode; this.hud.toast(this.godMode ? 'God mode on' : 'God mode off'); }

    for (const b of this.buffs) b.remaining -= dt;
    if (this.buffs.some(b => b.remaining <= 0)) { this.buffs = this.buffs.filter(b => b.remaining > 0); this.statsDirty = true; }
    if (this.statsDirty || this.inventory.version !== this.lastInventoryVersion) this.recomputeStats();

    this.time += dt;
    this.player.update(dt, input.move);
    this.summons.update(dt);
    this.enemies.update(dt);
    if (this.state !== 'playing') return; // died this frame
    this.combat.update(dt);
    this.gems.update(dt);
    this.drops.update(dt);
    this.fx.update(dt);

    if (!this.endless && this.time >= this.data.level.durationSeconds) { this.endRun(true); return; }
    if (this.pendingLevelUps > 0) this.openLevelUp();
  }

  render() {
    if (this.player) {
      const d = 40;
      this.camera.position.set(this.player.x, Math.sin(this.pitch) * d, this.player.y + Math.cos(this.pitch) * d);
      this.camera.lookAt(this.player.x, 0, this.player.y);
      this.enemies.render();
      this.gems.render();
      this.drops.render();
    }
    this.renderer.render(this.scene, this.camera);
  }

  frame(dt) {
    const input = this.input;
    input.update(dt);
    if (this.state === 'playing') {
      if (input.nav.pause) this.pause();
      else this.update(dt);
    } else if (this.menu.open) {
      if (this.state === 'paused' && input.nav.pause && !input.nav.back) this.resume();
      else this.menu.handle(input.nav);
    }
    if (this.player && this.state !== 'title' && this.state !== 'loading') this.hud.update(this, dt);
    this.render();
  }

  // ---------- Menus ----------

  showTitle() {
    this.state = 'title';
    this.hud.show(false);
    const best = this.save.levels[this.data.level.id]?.bestSeconds ?? 0;
    this.menu.show({
      title: 'Test Game Please Ignore',
      subtitle: `${esc(this.data.level.name)} · survive ${formatTime(this.data.level.durationSeconds)}${best ? ` · best ${formatTime(best)}` : ''}`,
      className: 'title',
      options: this.data.characters.map(c => ({
        html: `<div class="opt-title">${esc(c.name)}</div><div class="opt-desc">${esc(c.description)}</div>`,
        onSelect: () => this.startRun(c),
      })),
    });
  }

  openLevelUp(rerolled = false) {
    this.state = 'levelup';
    const offers = this.inventory.offers(this.rng, this.data.game.levelUpChoices);
    const options = offers.map(o => {
      const d = describeOffer(o);
      return {
        html: `<div class="opt-head"><span class="opt-title">${esc(d.title)}</span><span class="opt-sub ${d.isSplit ? 'split' : ''}">${esc(d.subtitle)}</span></div>
               <div class="opt-desc">${esc(d.description)}</div>${tagChips(d.tags)}`,
        onSelect: () => {
          if (o.type === 'new') this.inventory.add(o.def);
          else this.inventory.upgrade(o.inst, o.node);
          this.finishLevelUp();
        },
      };
    });
    if (!options.length) {
      const fb = this.data.game.levelUpFallback;
      options.push({
        html: `<div class="opt-title">${esc(fb.name)}</div><div class="opt-desc">${esc(fb.description)}</div>`,
        onSelect: () => { this.player.heal(fb.heal); this.finishLevelUp(); },
      });
    }
    const left = this.rerollsLeft();
    if (offers.length && left > 0) {
      options.push({
        html: `<div class="opt-title reroll">Reroll <span class="opt-sub">${left === Infinity ? 'unlimited' : `${left} left`}</span></div>`,
        onSelect: () => { this.rerollsUsed++; this.openLevelUp(true); },
      });
    }
    this.menu.show({ title: `Level ${this.level - this.pendingLevelUps + 1}`, subtitle: 'Choose one', options, className: 'levelup' });
    if (rerolled) this.menu.select(options.length - 1); // keep the cursor on Reroll for quick repeats
  }

  finishLevelUp() {
    this.pendingLevelUps--;
    this.recomputeStats();
    if (this.pendingLevelUps > 0) this.openLevelUp();
    else this.resume();
  }

  pause() {
    this.state = 'paused';
    const stats = this.data.statDefs.map(s => {
      const v = this.player.stats[s.id];
      const shown = s.format === 'percent' ? `${Math.round(v * 100)}%` : s.format === 'perMinute' ? `${+v.toFixed(2)}/min` : +v.toFixed(2);
      return `<div class="stat"><span>${esc(s.name)}</span><b>${shown}</b></div>`;
    }).join('');
    const items = this.inventory.items.map(i => {
      const tags = new Set(i.form.tags);
      return `<div class="pause-item"><b>${esc(i.form.name)}</b> <span>Lv ${i.level}</span>${tagChips([...tags])}</div>`;
    }).join('');
    this.menu.show({
      title: 'Paused',
      body: `<div class="pause-body"><div class="stats">${stats}</div><div class="items">${items}</div></div>`,
      className: 'pause',
      options: [
        { html: '<div class="opt-title">Resume</div>', onSelect: () => this.resume() },
        { html: '<div class="opt-title">Restart</div>', onSelect: () => this.startRun(this.character) },
        { html: '<div class="opt-title">Quit to title</div>', onSelect: () => { this.teardown(); this.showTitle(); } },
      ],
      onBack: () => this.resume(),
    });
  }

  resume() { this.menu.hide(); this.state = 'playing'; }

  teardown() {
    this.player = null;
    this.scene = new THREE.Scene();
    this.scene.background = this.data.color('background').three;
  }

  /** Saves the finished run once. Called when the player leaves the end screen or dies in endless. */
  recordRunOnce() {
    if (this.recorded) return;
    this.recorded = true;
    this.save = recordRun(this.save, { levelId: this.data.level.id, characterId: this.character.id, seconds: this.time, kills: this.kills, level: this.level, won: this.survived });
  }

  /** victory = the level's timer ran out (not in endless). */
  endRun(victory) {
    this.state = 'gameover';
    this.recorded = false;
    if (victory) this.survived = true;
    else this.recordRunOnce();
    const options = [];
    if (victory && this.data.level.endless?.allowed) {
      options.push({
        html: '<div class="opt-title">Keep going</div><div class="opt-desc">Endless mode: enemies stop getting stronger, the run lasts until you fall.</div>',
        onSelect: () => { this.endless = true; this.resume(); },
      });
    }
    options.push(
      { html: '<div class="opt-title">Try again</div>', onSelect: () => { this.recordRunOnce(); this.startRun(this.character); } },
      { html: '<div class="opt-title">Choose character</div>', onSelect: () => { this.recordRunOnce(); this.teardown(); this.showTitle(); } },
    );
    this.menu.show({
      title: victory ? 'You survived!' : this.survived ? 'Endless run over' : 'You died',
      subtitle: `${formatTime(this.time)} · level ${this.level} · ${this.kills} kills`,
      className: 'gameover',
      options,
    });
  }
}
