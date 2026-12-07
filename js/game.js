// Game state machine (title menus, playing, levelup, paused, gameover) and per-run orchestration.
import * as THREE from 'three';
import { TileMap } from './map.js';
import { Party, MAX_LEVEL, MAX_PARTY, levelUpText } from './party.js';
import { formationSvg, LAYOUT_BY_ID } from './formation.js';
import { FormationEditor } from './formationEditor.js';
import { UNITS } from './units/index.js';
import { TAGS, TAG_BY_ID, TIER_COUNTS } from './tags.js';
import { Combat } from './combat.js';
import { Enemies } from './enemies.js';
import { Gems, Coins, Drops, describePickup } from './pickups.js';
import { Fx } from './fx.js';
import { Menu, Hud, formatTime, esc, pickerHtml } from './ui.js';
import { loadSave, recordRun, writeSave, addGold, resetSave } from './save.js';
import { shopBonus, rank, nextCost, spent, buy, refund, refundAll, formatBonus } from './shop.js';
import { SETTINGS, defaultSettings, stepSetting, applySettings } from './settings.js';
import { MODES } from './modes/index.js';
import { resolveRules, CHALLENGES, CHALLENGE_BY_ID } from './rules.js';
import { rollRelics, relicFits } from './relics.js';
import { makeRng, newSeed } from './rng.js';
import { Fixtures, INTERMISSIONS, dropRelicChest } from './intermissions.js';

// Up up down down left right left right B A start, on the pause screen, unlocks the debug menu.
const KONAMI = ['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right', 'b', 'a', 'start'];
// The unlock lasts for the browser session (sessionStorage), not in the save.
const DEBUG_KEY = 'test-game-please-ignore.debug';
const sessionFlag = {
  get() { try { return sessionStorage.getItem(DEBUG_KEY) === '1'; } catch { return false; } },
  set(on) { try { if (on) sessionStorage.setItem(DEBUG_KEY, '1'); else sessionStorage.removeItem(DEBUG_KEY); } catch { /* blocked */ } },
};
const LEVELUP_INPUT_DELAY = 0.35; // seconds the level-up menu ignores input after popping up
const FAVOR_WEIGHT = 2;           // Tag Favor: favored units are this many times as likely to be offered
// "Pile of Gold" level-up filler: base + perLevel × the level reached (before Gold Gain).
const GOLD_OFFER = { base: 7.5, perLevel: 1 };
const QUIT_GOLD_KEEP = 0.75;      // dying or quitting keeps this share of the run's gold

export class Game {
  constructor(data, renderer, input, dom) {
    this.data = data;
    this.renderer = renderer;
    this.input = input;
    this.menu = new Menu(dom.menu);
    this.hud = new Hud(dom.hud);
    this.save = loadSave();
    delete this.save.settings.debugUnlocked; // older saves kept the debug unlock
    this.save.settings = { ...defaultSettings(data), ...this.save.settings };
    this.debugUnlocked = sessionFlag.get();
    this.shopBonus = shopBonus(this.save, data);
    // Gold from a run the page closed in the middle of counts as quit.
    if (this.save.unbankedGold) { addGold(this.save, Math.floor(this.save.unbankedGold * QUIT_GOLD_KEEP)); this.save.unbankedGold = 0; writeSave(this.save); }
    this.rng = Math.random;
    // The level picked in the menu (data/levels/index.json), remembered in the save.
    this.levelId = data.levelById[this.save.lastLevel] ? this.save.lastLevel : data.levelById[data.game.startingLevel] ? data.game.startingLevel : data.levels[0].id;
    this.mapCache = {};
    this.state = 'title';
    this.godMode = false;
    this.debugRerolls = false;
    this.konami = 0;
    this.scene = new THREE.Scene();
    this.scene.background = data.color('background').three;
    const cam = data.game.camera;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    this.pitch = cam.pitchDegrees * Math.PI / 180;
    this.yaw = 0; this.zoom = 1;
    applySettings(this);
    addEventListener('resize', () => this.resize());
    // Pause when the window loses focus or the controller drops out.
    const autoPause = () => { if (this.state === 'playing') this.pause(); this.noteUnbankedGold(); };
    addEventListener('blur', autoPause);
    addEventListener('gamepaddisconnected', autoPause);
    document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });
    this.hud.show(false);
    this.showMainMenu();
  }

  /** camera.viewHeight applies to the shorter screen side, so portrait phones see as much as desktops. */
  viewSize() {
    const v = this.data.game.camera.viewHeight / (this.zoom ?? 1), aspect = innerWidth / innerHeight;
    return aspect >= 1 ? { w: v * aspect, h: v } : { w: v, h: v / aspect };
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight);
    const { w, h } = this.viewSize();
    Object.assign(this.camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 });
    this.camera.updateProjectionMatrix();
  }

  /** Distance from the party to the farthest visible ground point (for off-screen spawning). */
  viewRadius() {
    const { w, h } = this.viewSize();
    return Math.hypot(w / 2, h / 2 / Math.sin(this.pitch));
  }

  // ---------- Runs ----------

  /**
   * setup: from the run-setup screen: { favor, banish } tag ids (Tag Favor / Tag Banish upgrades)
   * and `challenge` (an id from rules.js CHALLENGES, or null).
   */
  async startRun(startTag, setup = {}) {
    if (this.state === 'loading') return;
    this.state = 'loading';
    this.menu.hide();
    this.hud.reset();
    this.scene = new THREE.Scene();
    this.scene.background = this.data.color('background').three;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-6, 12, 4);
    this.scene.add(sun);

    this.startTag = startTag;
    this.runSetup = setup;
    this.levelDef = this.data.levelById[this.levelId];
    // Run rules (party size, unit pool, stat changes) from game.json and the level.
    this.rules = resolveRules(this.data.game, this.levelDef, setup.challenge ?? null);
    this.shopBonus = this.rules.shopUpgrades ? shopBonus(this.save, this.data) : shopBonus({ shop: {} }, this.data);
    // Enemy Strength / Enemy Spawns upgrades plus the rules' enemy bonuses (all additive).
    const sb = this.shopBonus, re = this.rules.enemy;
    this.enemyBonus = { hp: sb.enemyStrength + re.hp, damage: sb.enemyStrength + re.damage, spawns: sb.enemySpawns + re.spawns, rewards: sb.enemyStrength + re.rewards };
    // Seeded so generated content (procedural maps, wave rolls) can be rebuilt from the seed.
    this.seed = setup.seed ?? newSeed();
    this.rng = makeRng(this.seed);
    // Tag Favor / Tag Banish. Monogamist turns Favor on (the starting tag if none was picked) and
    // only lets units with the favored tag in; Potluck turns both off.
    const picks = this.rules.tagPicks, mono = this.rules.favoredOnly;
    this.favoredTag = picks && (mono || rank(this.save, 'tagFavor')) ? setup.favor ?? (mono ? startTag : null) : null;
    this.bannedTag = picks && rank(this.save, 'tagBanish') && setup.banish !== startTag && setup.banish !== this.favoredTag ? setup.banish ?? null : null;
    if (mono && this.favoredTag) {
      const base = this.rules.unitAllowed, tag = this.favoredTag;
      this.rules.unitAllowed = def => base(def) && def.tags.includes(tag);
    }
    this.relics = []; // relic ids (repeats stack)
    this.banished = new Set();
    this.banishesLeft = this.rules.banishes ?? this.shopBonus.banishes;
    this.runGold = 0; this.goldBanked = 0; this.goldLost = 0; this.banked = false; this.recorded = false;
    this.map = await this.loadMap(this.levelDef);
    this.map.flowFrom = -1;
    this.map.buildMeshes(this.scene);
    this.fx = new Fx(this.scene);
    this.fixtures?.clear();
    this.enemies?.dispose();
    this.partyBuffs = [];
    this.time = 0; this.kills = 0; this.level = 1; this.xp = 0;
    const Mode = MODES[this.levelDef.mode.type];
    this.mode = new Mode(this, this.levelDef.mode);
    this.combat = new Combat(this);
    this.party = new Party(this);
    this.enemies = new Enemies(this);
    this.gems = new Gems(this);
    this.coins = new Coins(this);
    this.drops = new Drops(this);
    this.fixtures = new Fixtures(this);
    this.xpToNext = this.xpForLevel(1);
    this.pendingLevelUps = 0;
    this.rerollsUsed = 0;
    this.survived = false;
    // The starting unit avoids the banished tag (unless it also has the favored one) when it can.
    let options = this.startUnits(startTag, this.rules);
    const allowed = u => !u.tags.includes(this.bannedTag) || u.tags.includes(this.favoredTag);
    if (options.some(allowed)) options = options.filter(allowed);
    const chosen = this.rules.chooseStartUnit && options.find(u => u.id === setup.unit); // One-Man Army
    const first = chosen || options[Math.floor(this.rng() * options.length)];
    this.autoFiller = null; // the item level-ups repeat once units run out (see openChoice)
    this.repeatPick = false;
    this.formationSlot = 0;
    this.party.setFormation(this.slotFormation(0));
    this.party.recruit(first);
    this.state = 'playing';
    this.hud.show(true);
    this.hud.toast(`${first.name} joins the party`);
    this.mode.start();
  }

  /** Units a run starting with `tag` can start with. */
  startUnits(tag, rules) {
    const options = UNITS.filter(u => u.tags.includes(tag) && rules.unitAllowed(u));
    return options.length ? options : UNITS.filter(u => u.tags.includes(tag)); // (Monogamist with a favored tag no starting unit has)
  }

  /**
   * The level's map. Bitmap maps are cached (they never change); a generated map would be built
   * here from `subRng(this.seed, 'map')` (rng.js) instead, so a saved run can rebuild it from its seed.
   */
  async loadMap(level) {
    return this.mapCache[level.id] ??= await TileMap.fromImage(level.id, level.map, this.data);
  }

  /** A level's best result for menus, in its mode's terms ('' when none or not recorded). */
  bestText(level) { return MODES[level.mode.type].bestText?.(this.save.levels[level.id]) ?? ''; }

  /** A choice the mode asks for mid-run (the waves ready prompt). B / Back returns to play. */
  showPrompt({ title, subtitle, options }) {
    this.state = 'prompt';
    this.menu.show({ title, subtitle, options, onBack: () => this.resume(), className: 'levelup' });
  }

  /** The level picked in the menu. */
  get selectedLevel() { return this.data.levelById[this.levelId]; }

  rerollsLeft() {
    const r = this.data.game.levelUpRerolls;
    if (this.debugRerolls) return Infinity;
    if (!r) return 0;
    if (r.unlimited) return Infinity;
    return Math.max(0, (this.rules.rerolls ?? r.perRun + this.shopBonus.rerolls) - this.rerollsUsed);
  }

  tagName(id) { return TAG_BY_ID[id]?.name ?? id; }

  xpForLevel(n) { const c = this.data.game.xpCurve; return c.firstLevel + c.increasePerLevel * (n - 1); }

  /**
   * Timed buffs on the whole party (from drops and events). Repeat pickups add their time. `wave`:
   * lasts for one wave (Waves mode); `pending`: waiting for that wave to start, so it does nothing yet.
   */
  addPartyBuff({ key, stat, value, duration, wave = false, pending = false }) {
    const cur = this.partyBuffs.find(b => b.key === key);
    if (cur) { cur.remaining += duration; cur.value = value; }
    else this.partyBuffs.push({ key, stat, value, remaining: duration, wave, pending });
  }
  partyBuffTotal(stat) { let v = 0; for (const b of this.partyBuffs) if (b.stat === stat && !b.pending) v += b.value; return v; }

  /** Gold picked up this run (Gold Gain applies). Banked into the save when the run ends or is left. */
  gainGold(v) { this.runGold += v * this.goldMultiplier(); }
  goldMultiplier() { return 1 + this.shopBonus.goldGain + this.rules.goldGain + (this.party?.mods.goldGain ?? 0); }

  /** Notes the run's gold in the save (on focus loss), so closing the page mid-run counts as quitting. */
  noteUnbankedGold() {
    if (!this.party || this.banked || this.runGold == null) return;
    this.save.unbankedGold = Math.floor(this.runGold);
    writeSave(this.save);
  }

  /** raw: skip XP Gain bonuses (for rewards counted in whole levels). */
  gainXp(v, raw = false) {
    this.xp += raw ? v : v * Math.max(0, 1 + this.party.mods.xpGain + this.partyBuffTotal('xpGain'));
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level++;
      this.xpToNext = this.xpForLevel(this.level);
      this.pendingLevelUps++;
    }
  }

  /** XP for exactly n more levels from where the bar is now. */
  xpForLevels(n) {
    let need = this.xpToNext - this.xp;
    for (let i = 1; i < n; i++) need += this.xpForLevel(this.level + i);
    return need;
  }

  /** A reward of n whole levels (taken as level-ups once play resumes). */
  grantLevels(n) { this.gainXp(this.xpForLevels(n) + 1e-6, true); }

  onEnemyKilled(e, src) {
    this.kills++;
    if (src?.unit?.stats) src.unit.stats.kills++;
    this.gems.drop(e.x, e.y, e.xp * (1 + this.enemyBonus.rewards)); // Enemy Strength raises rewards
    this.coins.onEnemyKilled(e);
    this.drops.onEnemyKilled(e);
    for (const u of this.party.units) u.hook('onEnemyKilled')?.(u, e, this.combat);
    this.mode.onEnemyKilled?.(e);
    e.onKilled?.(e); // events' own enemies (a Champion's reward)
    if (e.def.boss) { dropRelicChest(this, e.x, e.y); this.hud.toast(`${e.def.name} defeated! It dropped a relic chest`); }
  }

  onPartyWiped() { this.endRun(); }

  update(dt) {
    const input = this.input;
    for (const b of this.partyBuffs) b.remaining -= dt;
    this.partyBuffs = this.partyBuffs.filter(b => b.remaining > 0);

    this.time += dt;
    // Stick/keys are screen-relative; turn them into ground directions for the camera's rotation.
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), mv = input.move;
    this.party.update(dt, { x: mv.x * c + mv.y * s, y: -mv.x * s + mv.y * c });
    if (this.state !== 'playing') return; // wiped this frame
    this.enemies.update(dt);
    if (this.state !== 'playing') return;
    this.combat.update(dt);
    this.gems.update(dt);
    this.coins.update(dt);
    this.drops.update(dt);
    this.fixtures.update(dt);
    if (this.state !== 'playing') return; // an event opened a menu
    this.fx.update(dt);
    // Wrapping maps: keep enemies and pickups on the map copy nearest the party.
    this.map.rewrap([this.enemies.list, this.gems.list, this.coins.list, this.drops.list, this.fixtures.list], this.party.x, this.party.y);

    this.mode.update(dt); // spawning, timed events, and the end of the run
    if (this.state !== 'playing') return;
    if (this.pendingLevelUps > 0 && this.state === 'playing') this.openLevelUp();
  }

  render() {
    if (this.party) {
      const d = 40, flat = Math.cos(this.pitch) * d;
      this.camera.position.set(this.party.x + Math.sin(this.yaw) * flat, Math.sin(this.pitch) * d, this.party.y + Math.cos(this.yaw) * flat);
      this.camera.lookAt(this.party.x, 0, this.party.y);
      this.map.render(this.party.x, this.party.y);
      this.enemies.render();
      this.gems.render();
      this.coins.render();
      this.drops.render();
      this.fixtures.render();
      this.combat.render();
      this.party.render();
    }
    this.renderer.render(this.scene, this.camera);
  }

  frame(dt) {
    const input = this.input;
    input.update(dt);
    if (this.state === 'playing') {
      if (input.nav.pause) this.pause();
      else if ((input.nav.action || this.hud.hintClicked) && this.mode.onAction) { this.hud.hintClicked = false; this.mode.onAction(); this.update(dt); }
      else if (input.nav.formation || this.hud.formationClicked) { this.hud.formationClicked = false; this.switchFormation(); this.update(dt); }
      else this.update(dt);
    } else if (this.editor?.active) {
      this.editor.handle(input.nav);
    } else if (this.menu.open) {
      if (this.state === 'paused' && this.trackKonami(input.tokens)) { /* swallow B, A and start mid-code */ }
      else if (this.state === 'paused' && input.nav.pause && !input.nav.back) this.resume();
      else this.menu.handle(input.nav);
    }
    if (this.party && this.state !== 'title' && this.state !== 'loading') this.hud.update(this, dt);
    this.hud.hintClicked = false;
    this.render();
  }

  // ---------- Menus ----------

  /** A tag's tiers; reached ones lit, and one reached only by `next` marked as new. */
  tierList(tag, count = 0, next = count) {
    return `<ol class="tiers">${tag.tiers.map((t, i) => {
      const c = TIER_COUNTS[i], cls = count >= c ? 'on' : next >= c ? 'on new' : '';
      return `<li class="${cls}"><b>${c}</b> ${esc(t)}</li>`;
    }).join('')}</ol>`;
  }

  showMainMenu() {
    this.state = 'title';
    this.hud.show(false);
    const lvl = this.selectedLevel, best = this.bestText(lvl);
    const several = this.data.levels.length > 1;
    this.menu.show({
      title: 'Test Game Please Ignore',
      subtitle: `${esc(lvl.name)} · ${MODES[lvl.mode.type].summary(lvl.mode)}${best ? ` · ${best}` : ''}<br><span class="gold-text">${this.save.gold} gold</span>`,
      className: 'title',
      options: [
        { html: `<div class="opt-title">Start Game</div><div class="opt-desc">${several ? 'Choose a level and a starting tag' : 'Choose a starting tag'}</div>`, onSelect: () => (several ? this.showLevelSelect() : this.showTagSelect()) },
        { html: '<div class="opt-title">Formations</div><div class="opt-desc">Arrange where your units stand</div>', onSelect: () => this.showFormations() },
        { html: '<div class="opt-title">Shop</div><div class="opt-desc">Permanent upgrades, bought with gold</div>', onSelect: () => this.showShop(() => this.showMainMenu()) },
        { html: '<div class="opt-title">Settings</div><div class="opt-desc">Text size, camera and screen filters</div>', onSelect: () => this.showSettings(() => this.showMainMenu(), true) },
      ],
    });
  }

  maxPartySize() { return MAX_PARTY + this.shopBonus.partySize; }

  /** The formation in an in-game slot (0 or 1). */
  slotFormation(i) {
    const fm = this.save.formations;
    return fm.list.find(f => f.id === fm.slots[i]) ?? fm.list[0];
  }

  /** Y / Q / Tab / the HUD button: swap to the other in-game formation. */
  switchFormation() {
    if (!this.party) return;
    this.formationSlot = 1 - this.formationSlot;
    const f = this.slotFormation(this.formationSlot);
    this.party.setFormation(f);
    this.hud.toast(`Formation ${this.formationSlot + 1}: ${f.name}`);
  }

  /** Formation library: the two in-game slots, every saved formation, and New. */
  showFormations(keepIndex = false) {
    this.state = 'title';
    const fm = this.save.formations, max = this.maxPartySize();
    const back = () => this.showMainMenu();
    const slotPicker = i => ({
      render: () => pickerHtml(`Formation ${i + 1}`, this.slotFormation(i).name, i ? 'Switch to it in a run with Y, Q or the formation button' : 'Used when a run starts'),
      onAdjust: dir => {
        const at = Math.max(0, fm.list.findIndex(f => f.id === fm.slots[i]));
        fm.slots[i] = fm.list[(at + dir + fm.list.length) % fm.list.length].id;
        writeSave(this.save);
      },
      aside: () => this.formationAside(this.slotFormation(i)),
    });
    const options = [slotPicker(0), slotPicker(1), ...fm.list.map(f => {
      const n = f.positions.length, note = n === max ? `${n} positions` : n < max ? `${n} of ${max} positions: extras fill in behind` : `${n} positions: only the first ${max} are used`;
      return {
        html: `<div class="opt-head"><span class="opt-title">${esc(f.name)}</span><span class="opt-sub">${esc(LAYOUT_BY_ID[f.layout]?.name ?? '')}</span></div><div class="opt-desc">${note}</div>`,
        onSelect: () => new FormationEditor(this, f, () => this.showFormations(true)).open(),
        aside: this.formationAside(f),
      };
    }),
    { html: '<div class="opt-title">New formation</div>', onSelect: () => new FormationEditor(this, null, () => this.showFormations(true)).open() },
    { html: '<div class="opt-title">Back</div>', onSelect: back }];
    this.menu.show({ title: 'Formations', subtitle: `Your party holds ${max} units. Each formation needs that many positions.`, options, onBack: back, className: 'settings formations', keepIndex });
  }

  formationAside(f) {
    return `<h3>${esc(f.name)}</h3>${formationSvg(f, { size: 260, count: this.maxPartySize() })}<p class="opt-desc">${esc(LAYOUT_BY_ID[f.layout]?.name ?? '')} · front is up</p>`;
  }

  /** Level picker (shown when data/levels/index.json lists more than one). */
  showLevelSelect() {
    this.state = 'title';
    const levels = this.data.levels;
    this.menu.show({
      title: 'Choose a level',
      className: 'title',
      onBack: () => this.showMainMenu(),
      options: levels.map(l => {
        const best = this.bestText(l);
        return {
          html: `<div class="opt-head"><span class="opt-title">${esc(l.name)}</span><span class="opt-sub">${MODES[l.mode.type].summary(l.mode)}${best ? ` · ${best}` : ''}</span></div>${l.description ? `<div class="opt-desc">${esc(l.description)}</div>` : ''}`,
          onSelect: () => { this.levelId = l.id; this.save.lastLevel = l.id; writeSave(this.save); this.showTagSelect(); },
        };
      }),
    });
    this.menu.select(Math.max(0, levels.findIndex(l => l.id === this.levelId)));
  }

  showTagSelect() {
    this.state = 'title';
    const rules = resolveRules(this.data.game, this.selectedLevel);
    const back = () => (this.data.levels.length > 1 ? this.showLevelSelect() : this.showMainMenu());
    this.menu.show({
      title: 'Choose a tag',
      subtitle: 'You start with a random unit that has it.',
      className: 'title',
      onBack: back,
      options: TAGS.filter(t => rules.startTagAllowed(t.id)).map(t => ({
        html: `<div class="opt-head"><span class="opt-title">${esc(t.name)}</span><span class="opt-sub">${UNITS.filter(u => u.tags.includes(t.id) && rules.unitAllowed(u)).length} units</span></div>
               <div class="opt-flavor">${esc(t.description)}</div>${this.tierList(t)}`,
        onSelect: () => this.showRunSetup(t.id),
      })),
    });
  }

  /**
   * Run setup, after the starting tag: a challenge (optional, one at a time), and the Tag Favor /
   * Tag Banish picks when those are bought (or needed: Monogamist always has Favor). All are
   * remembered for next time.
   */
  showRunSetup(startTag, keepIndex = false) {
    const setup = this.save.runSetup;
    if (setup.challenge && !CHALLENGE_BY_ID[setup.challenge]) setup.challenge = null;
    const rules = resolveRules(this.data.game, this.selectedLevel, setup.challenge ?? null);
    const mono = rules.favoredOnly, favorOn = rules.tagPicks && (mono || rank(this.save, 'tagFavor')), banishOn = rules.tagPicks && rank(this.save, 'tagBanish');
    if (setup.banish === startTag) setup.banish = null;
    const refresh = () => { writeSave(this.save); this.showRunSetup(startTag, true); };
    const pickTag = (key, label, note, allowed, noneText = 'None') => {
      const ids = () => [null, ...TAGS.map(t => t.id).filter(allowed)];
      return {
        render: () => pickerHtml(label, setup[key] ? this.tagName(setup[key]) : noneText, setup[key] ? TAG_BY_ID[setup[key]].description : note),
        onAdjust: dir => {
          const list = ids(), i = Math.max(0, list.indexOf(setup[key] ?? null));
          setup[key] = list[(i + dir + list.length) % list.length];
          writeSave(this.save);
        },
      };
    };
    const challenges = [null, ...CHALLENGES.map(c => c.id)];
    const options = [{
      render: () => { const c = CHALLENGE_BY_ID[setup.challenge]; return pickerHtml('Challenge', c ? c.name : 'None', c ? c.description : 'A normal run. Challenges are just for fun: rewards are the same.'); },
      onAdjust: dir => { const i = Math.max(0, challenges.indexOf(setup.challenge ?? null)); setup.challenge = challenges[(i + dir + challenges.length) % challenges.length]; refresh(); },
    }];
    if (favorOn) options.push(pickTag('favor', 'Favor a tag', mono ? 'Only units with this tag appear.' : 'Its units are offered twice as often.', id => id !== setup.banish, mono ? `${this.tagName(startTag)} (your starting tag)` : 'None'));
    if (rules.chooseStartUnit) {
      const units = [null, ...this.startUnits(startTag, rules).map(u => u.id)];
      if (!units.includes(setup.unit ?? null)) setup.unit = null;
      options.push({
        render: () => { const u = UNITS.find(d => d.id === setup.unit); return pickerHtml('Starting unit', u ? u.name : 'Random', u ? u.ability : `A random ${this.tagName(startTag)} unit.`); },
        onAdjust: dir => { const i = Math.max(0, units.indexOf(setup.unit ?? null)); setup.unit = units[(i + dir + units.length) % units.length]; writeSave(this.save); },
      });
    }
    if (banishOn) options.push(pickTag('banish', 'Banish a tag', `Its units won't be offered, except ones that also have your favored tag. Can't be your starting tag.`, id => id !== startTag && id !== setup.favor));
    options.push(
      { html: '<div class="opt-title">Start run</div>', onSelect: () => this.startRun(startTag, { favor: favorOn ? setup.favor ?? null : null, banish: banishOn ? setup.banish ?? null : null, challenge: setup.challenge ?? null, unit: rules.chooseStartUnit ? setup.unit ?? null : null }) },
      { html: '<div class="opt-title">Back</div>', onSelect: () => this.showTagSelect() },
    );
    this.menu.show({ title: 'Run setup', subtitle: `${esc(this.selectedLevel.name)} · Starting tag: ${esc(this.tagName(startTag))}`, options, onBack: () => this.showTagSelect(), className: 'settings', keepIndex });
  }

  /** The upgrade shop: A or → buys the next rank, ← sells one back for its full price. */
  showShop(back, keepIndex = false) {
    const save = this.save, ups = this.data.shop.upgrades;
    const refresh = () => { this.shopBonus = shopBonus(save, this.data); this.showShop(back, true); };
    const options = ups.map(u => {
      const r = rank(save, u.id), max = u.costs.length, cost = nextCost(save, u);
      const status = cost == null ? '<span class="shop-max">Maxed</span>'
        : `Next: ${formatBonus(u, r + 1)} for <span class="${save.gold >= cost ? 'gold-text' : 'shop-poor'}">${cost} gold</span>`;
      return {
        html: `<div class="opt-head"><span class="opt-title">${esc(u.name)}</span><span class="picker"><i data-adj="-1">◀</i><b>${r}/${max}</b><i data-adj="1">▶</i></span></div>
               <div class="opt-desc">${esc(u.description)}</div>
               <div class="opt-desc shop-line">${r && u.format !== 'unlock' ? `Now ${formatBonus(u, r)} · ` : ''}${status}</div>`,
        onAdjust: dir => { if (dir > 0 ? buy(save, u) : refund(save, u)) refresh(); },
        onSelect: () => { if (buy(save, u)) refresh(); },
      };
    });
    const total = ups.reduce((a, u) => a + spent(save, u), 0);
    options.push(
      { html: `<div class="opt-title">Refund all</div><div class="opt-desc">${total ? `Get back all ${total} gold spent` : 'Nothing bought yet'}</div>`, onSelect: () => { if (total) { refundAll(save, this.data); refresh(); } } },
      { html: '<div class="opt-title">Back</div>', onSelect: back },
    );
    this.menu.show({
      title: 'Shop',
      subtitle: `<span class="gold-text">${save.gold} gold</span> · A or → buys a rank · ← sells one back for its full price`,
      options, onBack: back, className: 'settings shop', keepIndex,
    });
  }

  /** Tag chips for a unit (a def, or a party unit whose capstone may change its tags). `adding`:
   * true (it joins: every tag counts +1) or a list of tags it gains (a capstone). */
  unitTags(def, adding) {
    return `<div class="tags">${def.tags.map(id => {
      const t = TAG_BY_ID[id], now = this.party.counts[id] ?? 0;
      const gains = adding === true || (Array.isArray(adding) && adding.includes(id));
      const next = gains ? now + 1 : now;
      const hitsTier = gains && TIER_COUNTS.includes(next);
      return `<span class="tag ${hitsTier ? 'hot' : ''}">${esc(t.name)} ${gains ? `${now}→${next}` : now}</span>`;
    }).join('')}</div>`;
  }

  shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  }

  /** Picks up to n entries from a { w } weighted pool, without repeats. */
  weightedPick(pool, n) {
    pool = [...pool];
    const out = [];
    while (out.length < n && pool.length) {
      let r = this.rng() * pool.reduce((a, o) => a + o.w, 0), i = 0;
      while (i < pool.length - 1 && (r -= pool[i].w) >= 0) i++;
      out.push(pool.splice(i, 1)[0]);
    }
    return out;
  }

  goldOfferAmount(level = this.level) { return GOLD_OFFER.base + GOLD_OFFER.perLevel * level; }

  /**
   * Units first (banished units and the banished tag left out, the favored tag weighted up; a unit
   * with both the favored and the banished tag stays in at the normal rate). A unit one level short
   * of the cap offers each of its capstones as its own card instead of a plain level-up (Tag Banish
   * doesn't touch them; Tag Favor counts the tags a capstone adds);
   * ground items and a pile of gold only fill slots no unit can. `skip`: offer keys already shown.
   * `tag`: only units with that tag (events like the Arms Dealer); `filler: false` leaves out items
   * and gold, so fewer than n offers (or none) can come back.
   */
  offers(n, skip = new Set(), { tag = null, filler = true, levelUp = false } = {}) {
    const party = this.party, pool = [];
    // Swap Meat: only new recruits, and on a level-up they keep coming with a full party (taking
    // one replaces a unit). Units never level up.
    const recruitsOnly = this.rules.levelUps === 'recruitsOnly', swap = recruitsOnly && levelUp && party.full;
    const favored = def => this.favoredTag && def.tags.includes(this.favoredTag);
    const bannedTag = def => this.bannedTag && def.tags.includes(this.bannedTag);
    const w = def => (favored(def) && !bannedTag(def) ? FAVOR_WEIGHT : 1);
    const ok = def => !this.banished.has(def.id) && !skip.has(def.id);
    if (!party.full || swap) for (const def of UNITS) if (!party.has(def.id) && ok(def) && this.rules.unitAllowed(def) && (!bannedTag(def) || favored(def))) pool.push({ type: 'recruit', def, key: def.id, w: w(def) });
    if (recruitsOnly && swap) for (const o of pool) o.replace = true;
    for (const u of recruitsOnly ? [] : party.units) {
      if (u.level >= MAX_LEVEL || !ok(u.def)) continue;
      const caps = u.level === MAX_LEVEL - 1 ? u.def.capstones ?? [] : [];
      if (!caps.length) { pool.push({ type: 'level', unit: u, def: u.def, key: u.def.id, w: w(u) }); continue; }
      for (const cap of caps) {
        const key = `${u.def.id}:${cap.id}`;
        if (!skip.has(key) && !this.banished.has(key)) pool.push({ type: 'capstone', unit: u, def: u.def, cap, key, w: w({ tags: [...u.tags, ...(cap.addTags ?? [])] }) });
      }
    }
    const offers = this.weightedPick(tag ? pool.filter(o => (o.unit ?? o.def).tags.includes(tag)) : pool, n);
    if (offers.length < n && filler) {
      const filler = Object.keys(this.data.drops.pickups).map(id => this.drops.resolve(id)).map(({ id, def }) => ({ type: 'item', id, def, key: id }));
      filler.push({ type: 'gold', key: 'gold' });
      offers.push(...this.shuffle(filler.filter(o => !skip.has(o.key))).slice(0, n - offers.length));
    }
    return offers;
  }

  /** A menu option for one offer (a level-up card, or an event's). `done` runs after it is taken. */
  offerOption(o, done) {
    const party = this.party;
    if (o.type === 'recruit' && o.replace) return {
      html: `<div class="opt-head"><span class="opt-title">${esc(o.def.name)}</span><span class="opt-sub new">Recruit · replaces a unit</span></div>
             <div class="opt-desc">${esc(o.def.ability)}</div><div class="opt-flavor">${esc(o.def.description)}</div>${this.unitTags(o.def, true)}`,
      onSelect: () => this.showReplace(o, done),
      aside: this.tagSummary(o.def),
    };
    if (o.type === 'recruit') return {
      html: `<div class="opt-head"><span class="opt-title">${esc(o.def.name)}</span><span class="opt-sub new">Recruit${party.units.length + 1 === party.maxSize ? ' · fills the party' : ''}</span></div>
             <div class="opt-desc">${esc(o.def.ability)}</div><div class="opt-flavor">${esc(o.def.description)}</div>${this.unitTags(o.def, true)}`,
      onSelect: () => { this.applyOffer(o); done(); },
      aside: this.tagSummary(o.def),
    };
    if (o.type === 'level') return {
      html: `<div class="opt-head"><span class="opt-title">${esc(o.unit.name)}</span><span class="opt-sub">Lv ${o.unit.level} → ${o.unit.level + 1}</span></div>
             <div class="opt-desc">${esc(o.unit.ability)}</div><div class="opt-flavor">${esc(o.unit.description)}</div>
             <div class="opt-desc up">${esc(levelUpText(o.unit.def, o.unit.level))}</div>${this.unitTags(o.unit, false)}`,
      onSelect: () => { this.applyOffer(o); done(); },
    };
    if (o.type === 'capstone') {
      const c = o.cap, after = { tags: [...new Set([...o.unit.tags, ...(c.addTags ?? [])])].filter(t => !c.removeTags?.includes(t)) };
      return {
        html: `<div class="opt-head"><span class="opt-title">${esc(o.unit.name)}</span><span class="opt-sub new">Lv ${o.unit.level} → ${o.unit.level + 1} · Capstone</span></div>
               <div class="opt-capstone">${esc(c.name)}</div>${c.summary ? `<div class="opt-desc up">${esc(c.summary)}</div>` : ''}
               <div class="opt-desc">${esc(c.ability ?? o.unit.ability)}</div>${c.description ? `<div class="opt-flavor">${esc(c.description)}</div>` : ''}
               ${this.unitTags(after, c.addTags ?? [])}`,
        onSelect: () => { this.applyOffer(o); done(); },
        aside: this.tagSummary({ tags: c.addTags ?? [] }),
      };
    }
    if (o.type === 'gold') {
      const amount = this.goldOfferAmount(), shown = Math.floor(amount * this.goldMultiplier());
      return {
        html: `<div class="opt-head"><span class="opt-title">Pile of Gold</span><span class="opt-sub">Gold</span></div><div class="opt-desc"><span class="gold-text">+${shown} gold</span>, kept after the run for the shop.</div>`,
        onSelect: () => { this.gainGold(amount); this.hud.toast(`+${shown} gold`); done(); },
      };
    }
    return {
      html: `<div class="opt-head"><span class="opt-title">${esc(o.def.name)}</span><span class="opt-sub">Item</span></div><div class="opt-desc">${esc(describePickup(o.def))}</div>`,
      onSelect: () => { this.drops.applyPickup(o.id, o.def); done(); },
    };
  }

  /** Carries out a unit offer (recruit, level-up or capstone) and returns a line saying what happened. */
  applyOffer(o) {
    const party = this.party;
    if (o.type === 'recruit') { party.recruit(o.def); return `${o.def.name} joins the party`; }
    if (o.type === 'level') { party.levelUp(o.unit); return `${o.unit.name} reaches level ${o.unit.level}`; }
    if (o.type === 'capstone') { party.applyCapstone(o.unit, o.cap); return `${o.unit.name}: ${o.cap.name}`; }
    return '';
  }

  levelUpChoices() {
    if (this.rules.levelUps === 'single') return 1; // Potluck
    return (this.rules.levelUpChoices ?? this.data.game.levelUpChoices) + this.party.mods.extraChoices;
  }

  /** Swap Meat with a full party: pick the unit the new recruit replaces. B goes back to the cards. */
  showReplace(o, done) {
    const back = () => this.openChoice(this.choiceKind, 'keep');
    const options = this.party.units.map(u => ({
      html: `<div class="opt-head"><span class="opt-title">${esc(u.name)}</span><span class="opt-sub">${u.capstone ? esc(u.capstone.name) : `Lv ${u.level}`} · leaves</span></div><div class="opt-desc">${esc(u.ability)}</div>${this.unitTags(u, false)}`,
      onSelect: () => { this.party.replace(u, o.def); this.hud.toast(`${o.def.name} replaces ${u.name}`); done(); },
    }));
    options.push({ html: '<div class="opt-title">Back</div>', onSelect: back });
    this.menu.show({ title: `Who does ${o.def.name} replace?`, subtitle: 'The unit you pick leaves the party (it can be recruited again later).', options, onBack: back, className: 'levelup', aside: this.tagSummary(o.def) });
  }

  openLevelUp(how = 'new') { this.openChoice('level', how); }

  /** A boss chest: choose a relic (rerolls, banishes and skip work as on level-ups). */
  openRelicChest(how = 'new') { this.openChoice('relic', how); }

  /** Relic cards for a chest. `skip`: relic keys already shown. */
  relicOffers(n, skip = new Set()) {
    return rollRelics(this, n, r => this.rules.relicAllowed(r) && relicFits(r, this.party) && !this.banished.has(`relic:${r.id}`) && !skip.has(`relic:${r.id}`))
      .map(def => ({ type: 'relic', def, key: `relic:${def.id}` }));
  }

  relicOption(o, done) {
    const r = o.def, rar = this.data.relics.rarities[r.rarity], have = this.relics.filter(id => id === r.id).length;
    return {
      html: `<div class="opt-head"><span class="opt-title">${esc(r.name)}</span><span class="opt-sub" style="color: ${rar?.color ? this.data.color(rar.color).css : 'inherit'}">${esc(rar?.name ?? r.rarity)}${have ? ` · have ${have}` : ''}</span></div><div class="opt-desc">${esc(r.description)}</div>`,
      onSelect: () => { this.relics.push(r.id); this.party.recount(); this.hud.toast(`${r.name}: ${r.description}`); done(); },
    };
  }

  /** Side panel on the relic screen: the run's relics so far. */
  relicSummary() {
    if (!this.relics.length) return '';
    const counts = {};
    for (const id of this.relics) counts[id] = (counts[id] ?? 0) + 1;
    return `<h3>Your relics</h3>${Object.entries(counts).map(([id, n]) => { const r = this.data.relics.byId[id]; return `<div class="side-tag"><div class="opt-head"><span class="opt-title">${esc(r.name)}</span><span class="opt-sub">${n > 1 ? `×${n}` : ''}</span></div><div class="opt-desc">${esc(r.description)}</div></div>`; }).join('')}`;
  }

  /**
   * The card screen for level-ups (kind 'level') and relic chests ('relic').
   * how: 'new' (fresh cards), 'reroll' (new cards, same choice) or 'keep' (after a banish).
   * Potluck: one card, no reroll, banish or skip. Swap Meat: no skip.
   */
  openChoice(kind, how = 'new') {
    const level = kind === 'level', mode = level ? this.rules.levelUps : 'normal';
    this.choiceKind = kind;
    this.state = level ? 'levelup' : 'relic';
    // Occult: the first reroll of each level-up is free (not banked).
    if (how === 'new') this.freeRerolls = level ? this.party.mods.freeRerollPerLevelUp : 0;
    // Out of unit cards and set to repeat an item: take it without opening the screen.
    if (level && how === 'new' && this.autoFiller && !this.offers(1, new Set(), { levelUp: true, filler: false }).length) {
      this.takeAutoFiller();
      return this.finishLevelUp();
    }
    if (how !== 'keep') this.currentOffers = level ? this.offers(this.levelUpChoices(), new Set(), { levelUp: true }) : this.relicOffers(this.data.game.relicChoices ?? 3);
    const offers = this.currentOffers, party = this.party, done = () => this.finishChoice();
    const options = offers.map(o => (level ? this.offerOption(o, done) : this.relicOption(o, done)));
    const single = mode === 'single';
    // Only items and gold left (no unit can be offered): a toggle to keep taking the chosen one
    // on every later level-up that has no unit cards either.
    if (level && offers.length && offers.every(o => o.type === 'item' || o.type === 'gold')) {
      offers.forEach((o, i) => { const take = options[i].onSelect; options[i].onSelect = () => { if (this.repeatPick) this.autoFiller = o.type === 'gold' ? 'gold' : o.key.replace(/^mushroom:/, ''); take(); }; });
      options.push({
        render: () => pickerHtml('Repeat my pick', this.repeatPick ? 'On' : 'Off', this.repeatPick ? 'The item you choose is taken automatically on later level-ups while no units are offered. Pause to stop.' : 'Turn on to take the same item automatically on later level-ups.'),
        onAdjust: () => { this.repeatPick = !this.repeatPick; },
      });
    }
    const left = this.rerollsLeft(), free = this.freeRerolls > 0;
    let focus = 0;
    if (!single && offers.length && (free || left > 0)) {
      const note = free ? `free${left > 0 && left !== Infinity ? ` · ${left} left after` : ''}` : left === Infinity ? 'unlimited' : `${left} left`;
      if (how === 'reroll') focus = options.length; // keep the cursor on Reroll for quick repeats
      options.push({
        html: `<div class="opt-title reroll">Reroll <span class="opt-sub">${note}</span></div>`,
        onSelect: () => { if (free) this.freeRerolls--; else this.rerollsUsed++; this.openChoice(kind, 'reroll'); },
      });
    }
    if (!single && this.banishesLeft > 0 && offers.some(o => o.def && o.type !== 'item')) {
      if (how === 'keep') focus = options.length;
      options.push({
        html: `<div class="opt-title reroll">Banish <span class="opt-sub">${this.banishesLeft} left</span></div><div class="opt-desc">Remove an offered card from this run</div>`,
        onSelect: () => this.showBanish(),
      });
    }
    if (mode === 'normal' || !offers.length) options.push({ html: `<div class="opt-title reroll">Skip</div><div class="opt-desc">Take nothing ${level ? 'this level-up' : 'from this chest'}</div>`, onSelect: done });
    const title = level ? `Level ${this.level - this.pendingLevelUps + 1}` : 'Relic chest';
    const subtitle = level ? `Choose one · Party ${party.units.length}/${party.maxSize}${this.rules.challenge ? ` · ${esc(this.rules.challenge.name)}` : ''}` : 'Choose a relic. It lasts for the rest of the run.';
    this.menu.show({ title, subtitle, options, className: 'levelup', aside: level ? this.tagSummary() : this.relicSummary(), delay: how === 'new' ? LEVELUP_INPUT_DELAY : 0 });
    if (focus) this.menu.select(focus);
  }

  /**
   * Banish mode: A on an offered card removes it from the run and fills its slot with a new offer.
   * A unit's card banishes the unit; a capstone card banishes only that capstone (the unit's other
   * capstones can still be offered); a relic card banishes that relic.
   */
  showBanish() {
    const kind = this.choiceKind, back = () => this.openChoice(kind, 'keep');
    const options = this.currentOffers.map((o, i) => ['recruit', 'level', 'capstone', 'relic'].includes(o.type) && {
      html: `<div class="opt-head"><span class="opt-title">${esc(o.def.name)}</span><span class="opt-sub">${o.cap ? `<span class="capstone-name">${esc(o.cap.name)}</span> · ` : ''}Banish</span></div><div class="opt-desc">${esc(o.cap?.summary ?? o.unit?.ability ?? o.def.ability ?? o.def.description)}</div>`,
      onSelect: () => {
        this.banished.add(o.key); // a unit's key is its id; a capstone's is unitId:capstoneId; a relic's is relic:id
        this.banishesLeft--;
        const shown = new Set(this.currentOffers.map(x => x.key));
        const [fresh] = kind === 'level' ? this.offers(1, shown, { levelUp: true }) : this.relicOffers(1, shown);
        if (fresh) this.currentOffers[i] = fresh; else this.currentOffers.splice(i, 1);
        this.hud.toast(`${o.cap ? `${o.def.name}: ${o.cap.name}` : o.def.name} banished for this run`);
        back();
      },
    }).filter(Boolean);
    options.push({ html: '<div class="opt-title">Cancel</div>', onSelect: back });
    this.menu.show({ title: 'Banish a card', subtitle: `It won't be offered again this run · ${this.banishesLeft} banish${this.banishesLeft === 1 ? '' : 'es'} left`, options, onBack: back, className: 'levelup' });
  }

  /**
   * Side panel on the level-up screen: every tag the party has, with its tiers. With `adding`
   * (a unit about to be recruited), tags whose tier it raises go first with the new tier marked.
   */
  tagSummary(adding = null) {
    const counts = this.party.counts;
    const gains = id => adding?.tags.includes(id) && TIER_COUNTS.includes((counts[id] ?? 0) + 1);
    const tags = TAGS.filter(t => counts[t.id] || gains(t.id))
      .sort((a, b) => (gains(b.id) - gains(a.id)) || (counts[b.id] ?? 0) - (counts[a.id] ?? 0));
    if (!tags.length) return '';
    return `<h3>Your tags</h3>${tags.map(t => {
      const now = counts[t.id] ?? 0, next = adding?.tags.includes(t.id) ? now + 1 : now, up = gains(t.id);
      return `<div class="side-tag ${up ? 'up' : ''}"><div class="opt-head"><span class="opt-title">${esc(t.name)}</span>
        <span class="opt-sub">${next !== now ? `${now} → ${next}` : now} unit${next > 1 ? 's' : ''}</span></div>
        <div class="opt-flavor">${esc(t.description)}</div>${this.tierList(t, now, next)}</div>`;
    }).join('')}`;
  }

  finishLevelUp() {
    this.pendingLevelUps--;
    if (this.pendingLevelUps > 0 && this.party.alive) this.openLevelUp();
    else this.resume();
  }

  /** A level-up taken automatically: the item (or gold) picked with "Repeat my pick" on. */
  takeAutoFiller() {
    const key = this.autoFiller;
    if (key === 'gold') {
      const amount = this.goldOfferAmount(), shown = Math.floor(amount * this.goldMultiplier());
      this.gainGold(amount);
      this.hud.toast(`Level up: +${shown} gold (repeating)`);
      return;
    }
    const { id, def } = this.drops.resolve(key);
    this.drops.applyPickup(id, def); // (the pickup shows its own toast)
  }

  finishChoice() { if (this.choiceKind === 'level') this.finishLevelUp(); else this.resume(); }

  /** Party and synergy details, shown when paused. */
  partyDetails() {
    const units = this.party.units.map(u => `<div class="pause-item"><b>${esc(u.name)}</b> <span>${u.capstone ? `<i class="capstone-name">${esc(u.capstone.name)}</i>` : `Lv ${u.level}`} · ${Math.ceil(u.hp * 10) / 10}/${Math.round(u.maxHp * 10) / 10} HP</span>
      <div class="opt-desc">${esc(u.ability)}</div>${this.statsLine(u.stats)}${this.unitTags(u, false)}</div>`).join('');
    const tags = TAGS.filter(t => this.party.counts[t.id]).sort((a, b) => this.party.counts[b.id] - this.party.counts[a.id])
      .map(t => `<div class="pause-item"><b>${esc(t.name)}</b> <span>${this.party.counts[t.id]}</span>${this.tierList(t, this.party.counts[t.id])}</div>`).join('');
    const counts = {};
    for (const id of this.relics) counts[id] = (counts[id] ?? 0) + 1;
    const relics = Object.entries(counts).map(([id, n]) => { const r = this.data.relics.byId[id]; return `<div class="pause-item"><b>${esc(r.name)}</b>${n > 1 ? ` <span>×${n}</span>` : ''}<div class="opt-desc">${esc(r.description)}</div></div>`; }).join('');
    const challenge = this.rules.challenge ? `<div class="pause-item"><b>Challenge: ${esc(this.rules.challenge.name)}</b><div class="opt-desc">${esc(this.rules.challenge.description)}</div></div>` : '';
    return `<div class="pause-body"><div class="items"><h3>Party</h3>${units}</div><div class="items">${challenge}<h3>Synergies</h3>${tags || '<p class="opt-desc">None yet</p>'}${relics ? `<h3>Relics</h3>${relics}` : ''}</div></div>`;
  }

  /** One unit's run stats: damage it dealt, damage its enchantments enabled, healing done. */
  statsLine(s) {
    const n = v => (v >= 100 ? Math.round(v).toLocaleString() : (Math.round(v * 10) / 10).toString());
    const parts = [];
    if (s.damage) parts.push(`<span class="st-dmg">${n(s.damage)} damage</span>`);
    if (s.enabled) parts.push(`<span class="st-enabled">${n(s.enabled)} enabled</span>`);
    if (s.healing) parts.push(`<span class="st-heal">${n(s.healing)} healed</span>`);
    if (s.kills) parts.push(`<span class="st-kills">${s.kills} kills</span>`);
    return `<div class="unit-stats">${parts.join('') || '<span class="st-none">No damage or healing yet</span>'}</div>`;
  }

  /** Every unit that was in the party this run, best first. */
  runStats() {
    const rows = [...this.party.stats.values()].sort((a, b) => (b.damage + b.enabled + b.healing) - (a.damage + a.enabled + a.healing));
    if (!rows.length) return '';
    const alive = new Set(this.party.units.map(u => u.def.id)), wiped = !alive.size;
    return `<div class="run-stats"><h3>Party stats</h3><div class="run-grid">${rows.map(s => {
      const gone = !wiped && !alive.has(s.def.id);
      return `<div class="pause-item ${gone ? 'gone' : ''}"><b>${esc(s.def.name)}</b>${s.capstone ? ` <span class="capstone-name">${esc(s.capstone)}</span>` : ''}${gone ? ' <span>fallen</span>' : ''}${this.statsLine(s)}</div>`;
    }).join('')}</div>
      <p class="stats-key"><span class="st-dmg">damage</span> dealt by its own attacks · <span class="st-enabled">enabled</span> dealt through its enchantments · <span class="st-heal">healed</span> HP restored</p></div>`;
  }

  pause(keepIndex = false) {
    this.state = 'paused';
    const quitNote = `Keeps ${Math.floor(this.runGold * QUIT_GOLD_KEEP)} of this run's ${Math.floor(this.runGold)} gold (${Math.round((1 - QUIT_GOLD_KEEP) * 100)}% lost)`;
    this.konami = 0;
    const options = [
      { html: '<div class="opt-title">Resume</div>', onSelect: () => this.resume() },
      ...(this.mode.pauseOptions?.() ?? []),
      ...(this.autoFiller ? [{ html: `<div class="opt-title">Stop repeating ${esc(this.autoFiller === 'gold' ? 'Pile of Gold' : this.data.drops.pickups[this.autoFiller]?.name ?? this.autoFiller)}</div><div class="opt-desc">Level-ups show their cards again</div>`, onSelect: () => { this.autoFiller = null; this.repeatPick = false; this.resume(); } }] : []),
      { html: '<div class="opt-title">Settings</div>', onSelect: () => this.showSettings(() => this.pause()) },
    ];
    if (this.debugUnlocked) options.push({ html: '<div class="opt-title">Debug</div>', onSelect: () => this.showDebug() });
    options.push(
      { html: `<div class="opt-title">Restart</div><div class="opt-desc">${quitNote}</div>`, onSelect: () => { this.bankGold(QUIT_GOLD_KEEP); this.startRun(this.startTag, this.runSetup); } },
      { html: `<div class="opt-title">Quit to main menu</div><div class="opt-desc">${quitNote}</div>`, onSelect: () => { this.bankGold(QUIT_GOLD_KEEP); this.teardown(); this.showMainMenu(); } },
    );
    this.menu.show({ title: 'Paused', body: this.partyDetails(), className: 'pause', options, onBack: () => this.resume(), keepIndex });
  }

  /** Feeds raw presses to the Konami code. Returns true while the code is being finished. */
  trackKonami(tokens) {
    if (this.debugUnlocked || !tokens?.length) return false;
    let swallow = false;
    for (const t of tokens) {
      const p = this.konami;
      if (t === KONAMI[p]) this.konami++;
      else this.konami = t !== 'up' ? 0 : p >= 2 ? 2 : 1; // extra ups keep the "up up" start
      if (this.konami >= 9) swallow = true;
      if (this.konami === KONAMI.length) {
        this.konami = 0;
        this.debugUnlocked = true;
        sessionFlag.set(true);
        this.pause(true);
        this.hud.toast('Debug menu unlocked');
      }
    }
    return swallow;
  }

  /** fromTitle: opened from the main menu, where erasing save data is offered. */
  showSettings(back, fromTitle = false) {
    const s = this.save.settings;
    const options = SETTINGS.map(def => ({
      render: () => pickerHtml(def.label, def.format(s[def.key]), def.note),
      onAdjust: dir => { stepSetting(s, def, dir); applySettings(this); writeSave(this.save); },
    }));
    options.push(
      { html: '<div class="opt-title">Reset to defaults</div>', onSelect: () => { this.save.settings = defaultSettings(this.data); applySettings(this); writeSave(this.save); this.showSettings(back, fromTitle); } },
    );
    if (fromTitle) options.push({ html: '<div class="opt-title">Erase save data</div><div class="opt-desc">Start over from a clean save</div>', onSelect: () => this.confirmErase(() => this.showSettings(back, true)) });
    options.push({ html: '<div class="opt-title">Back</div>', onSelect: back });
    this.menu.show({ title: 'Settings', options, onBack: back, className: 'settings' });
  }

  /** Asks before wiping the save; Cancel is selected first. */
  confirmErase(back) {
    const s = this.save;
    this.menu.show({
      title: 'Erase save data?',
      subtitle: `Everything goes: ${s.gold} gold, ${Object.values(s.shop).reduce((a, b) => a + b, 0)} shop ranks, ${s.runs} runs of records, and your settings. This can't be undone.`,
      options: [
        { html: '<div class="opt-title">Cancel</div>', onSelect: back },
        { html: '<div class="opt-title">Erase everything</div>', onSelect: () => {
          this.save = resetSave();
          this.save.settings = defaultSettings(this.data);
          this.shopBonus = shopBonus(this.save, this.data);
          applySettings(this);
          writeSave(this.save);
          this.showMainMenu();
        } },
      ],
      onBack: back,
      className: 'settings',
    });
  }

  showDebug() {
    const items = Object.entries(this.data.drops.pickups);
    const pick = this.debugPick ??= { item: 0, unit: 0, event: 0 };
    const events = Object.entries(INTERMISSIONS).filter(([, ev]) => !ev.wavesOnly);
    pick.event %= events.length;
    const toggle = (label, get, set) => ({ render: () => pickerHtml(label, get() ? 'On' : 'Off'), onAdjust: () => set(!get()), onSelect: () => set(!get()) });
    const p = this.party;
    const options = [
      toggle('God mode', () => this.godMode, v => { this.godMode = v; }),
      toggle('Infinite rerolls', () => this.debugRerolls, v => { this.debugRerolls = v; }),
      { html: '<div class="opt-title">Level up now</div>', onSelect: () => { this.gainXp((this.xpToNext - this.xp) / (1 + p.mods.xpGain) + 1e-6); this.openLevelUp(); } },
      {
        render: () => pickerHtml('Spawn item', items[pick.item][1].name, 'A spawns it a few steps ahead of the party'),
        onAdjust: dir => { pick.item = (pick.item + dir + items.length) % items.length; },
        onSelect: () => {
          const [id] = items[pick.item], a = p.facing;
          this.drops.spawn(id, p.x + Math.cos(a) * 4, p.y + Math.sin(a) * 4, 0);
          this.hud.toast(`Spawned ${items[pick.item][1].name}`);
        },
      },
      {
        render: () => pickerHtml('Run event', events[pick.event][1].name, 'A runs this between-waves event here, now'),
        onAdjust: dir => { pick.event = (pick.event + dir + events.length) % events.length; },
        onSelect: () => { const [id, ev] = events[pick.event]; this.resume(); ev.run({ g: this, mode: this.mode }, { event: id }); },
      },
      {
        render: () => pickerHtml('Recruit unit', UNITS[pick.unit].name, 'A recruits it, or levels it up if already in the party'),
        onAdjust: dir => { pick.unit = (pick.unit + dir + UNITS.length) % UNITS.length; },
        onSelect: () => {
          const def = UNITS[pick.unit], have = p.units.find(u => u.def.id === def.id);
          if (have) { if (have.level < MAX_LEVEL) p.levelUp(have); this.hud.toast(`${def.name} is level ${have.level}`); }
          else if (p.full) this.hud.toast('Party is full');
          else { p.recruit(def); this.hud.toast(`${def.name} joins the party`); }
        },
      },
      { html: '<div class="opt-title">Defeat the last unit</div><div class="opt-desc">For testing deaths, Struggle and revives</div>', onSelect: () => { const u = p.units[p.units.length - 1]; if (u) { u.hp = 0; p.onUnitDown(u); } if (this.state === 'paused') this.showDebug(); } },
      { html: '<div class="opt-title">Spawn a boss</div><div class="opt-desc">A Tesseract just off screen</div>', onSelect: () => { this.enemies.spawnOffscreen(this.data.enemyById.tesseract); this.resume(); } },
      { html: '<div class="opt-title">Drop a relic chest</div>', onSelect: () => { const a = p.facing; dropRelicChest(this, p.x + Math.cos(a) * 3, p.y + Math.sin(a) * 3); this.resume(); } },
      { html: '<div class="opt-title">Kill all enemies</div>', onSelect: () => { for (const e of [...this.enemies.list]) if (!e.dead) this.enemies.kill(e); this.hud.toast('Enemies cleared'); } },
      { html: '<div class="opt-title">+500 gold</div><div class="opt-desc">Added to your saved gold for the shop</div>', onSelect: () => { addGold(this.save, 500); this.hud.toast(`${this.save.gold} gold`); } },
      { html: '<div class="opt-title">Skip ahead 1 minute</div>', onSelect: () => { this.time += 60; this.hud.toast(`Time ${formatTime(this.time)}`); } },
      { html: '<div class="opt-title">Hide debug menu</div><div class="opt-desc">Enter the code again on the pause screen to bring it back. It also hides when the browser session ends.</div>', onSelect: () => { this.debugUnlocked = false; sessionFlag.set(false); this.pause(); } },
      { html: '<div class="opt-title">Back</div>', onSelect: () => this.pause() },
    ];
    this.menu.show({ title: 'Debug', options, onBack: () => this.pause(), className: 'settings', keepIndex: this.state === 'paused' && this.menu.options.length === options.length });
  }

  resume() { this.menu.hide(); this.state = 'playing'; }

  teardown() {
    this.drops?.dispose();
    this.fixtures?.clear();
    this.enemies?.dispose();
    this.hud.setHint('');
    this.runGold = null;
    this.party = null;
    this.scene = new THREE.Scene();
    this.scene.background = this.data.color('background').three;
  }

  /** Saves the finished run's records once. */
  recordRunOnce() {
    if (this.recorded) return;
    this.recorded = true;
    this.save = recordRun(this.save, { levelId: this.levelDef.id, startTag: this.startTag, seconds: this.time, kills: this.kills, level: this.level, won: this.survived, clearSeconds: MODES[this.levelDef.mode.type].recordsClearTime ? this.time : null, wave: this.mode.wavesCleared?.() ?? null });
  }

  /**
   * Leaving on purpose: a free Black Hole sweeps every coin and XP gem off the floor, then every
   * level-up still owed (including ones that sweep earns) is paid out as a pile of gold.
   */
  cashOut() {
    const xp = this.gems.list.reduce((a, gem) => a + gem.value, 0);
    const coins = this.coins.list.reduce((a, c) => a + c.value, 0);
    this.gems.list = []; this.coins.list = [];
    const before = this.runGold;
    this.gainGold(coins);
    const floor = this.runGold - before;
    this.gainXp(xp);
    const levels = this.pendingLevelUps;
    let levelGold = 0;
    for (let i = 0; i < levels; i++) levelGold += this.goldOfferAmount(this.level - levels + 1 + i);
    this.pendingLevelUps = 0;
    const b2 = this.runGold;
    this.gainGold(levelGold);
    return { found: before, floor, levels, levelGold: this.runGold - b2 };
  }

  /** Banks this run's gold into the save, keeping `keep` of it (dying or quitting keeps less). */
  bankGold(keep = 1) {
    if (this.banked || this.runGold == null) return;
    this.banked = true;
    const total = Math.floor(this.runGold);
    this.goldBanked = Math.floor(this.runGold * keep);
    this.goldLost = total - this.goldBanked;
    this.save.unbankedGold = 0;
    addGold(this.save, this.goldBanked);
    writeSave(this.save);
  }

  /**
   * The mode reached a point where the run can end well (survival: the level's time, then every few
   * minutes in endless): finish now, or keep going if `endlessAllowed` (next chance at `nextExit`).
   */
  offerExit({ endlessAllowed = false, nextExit = null, title = null, keepGoing = null } = {}) {
    const first = !this.survived;
    this.survived = true;
    this.state = 'exit';
    const pct = Math.round((1 - QUIT_GOLD_KEEP) * 100);
    const options = [{
      html: `<div class="opt-title">Finish run</div><div class="opt-desc">Collects every coin and XP gem on the floor; leftover level-ups become piles of gold.</div>`,
      onSelect: () => this.finishRun(),
    }];
    if (endlessAllowed) options.push({
      html: `<div class="opt-title">Keep going</div><div class="opt-desc">${keepGoing ?? 'Enemies keep getting stronger.'}${nextExit != null ? ` Next chance to leave at ${formatTime(nextExit)};` : ''} If your party falls before you leave, ${pct}% of this run's gold is lost.</div>`,
      onSelect: () => { this.mode.continueEndless?.(); this.resume(); },
    });
    this.menu.show({
      title: title ?? (first ? 'You survived!' : `${formatTime(this.time)} survived`),
      subtitle: `${formatTime(this.time)} · level ${this.level} · ${this.kills} kills · <span class="gold-text">${Math.floor(this.runGold)} gold</span> this run`,
      body: this.runStats(),
      className: 'gameover',
      options,
    });
  }

  finishRun() {
    const c = this.cashOut();
    this.bankGold(1);
    this.recordRunOnce();
    const lines = [[`Found during the run`, c.found]];
    if (c.floor >= 1) lines.push([`Swept from the floor`, c.floor]);
    if (c.levels) lines.push([`${c.levels} leftover level${c.levels > 1 ? 's' : ''} cashed out`, c.levelGold]);
    this.showSummary('Run complete', lines);
  }

  /** The party fell: the run's gold is banked with the defeat penalty. */
  endRun() {
    this.bankGold(QUIT_GOLD_KEEP);
    this.recordRunOnce();
    this.showSummary(this.survived ? 'Endless run over' : 'Your party fell', [[`Found during the run`, this.runGold], [`Lost on defeat (${Math.round((1 - QUIT_GOLD_KEEP) * 100)}%)`, -this.goldLost]]);
  }

  showSummary(title, lines) {
    this.state = 'gameover';
    this.fixtures.clear();
    this.hud.setHint('');
    const n = v => (v < 0 ? '−' : '+') + Math.abs(Math.floor(v));
    const body = `<div class="gold-summary">${lines.map(([label, v]) => `<div><span>${esc(label)}</span><b>${n(v)}</b></div>`).join('')}
      <div class="total"><span>Gold kept</span><b class="gold-text">+${this.goldBanked}</b></div><p class="opt-desc">${this.save.gold} gold to spend in the shop</p></div>${this.runStats()}`;
    this.menu.show({
      title,
      subtitle: `${formatTime(this.time)} · level ${this.level} · ${this.kills} kills`,
      body,
      className: 'gameover',
      options: [
        { html: '<div class="opt-title">Try again</div><div class="opt-desc">Same starting tag</div>', onSelect: () => this.startRun(this.startTag, this.runSetup) },
        { html: '<div class="opt-title">Main menu</div><div class="opt-desc">Spend your gold in the shop</div>', onSelect: () => { this.teardown(); this.showMainMenu(); } },
      ],
    });
  }
}
