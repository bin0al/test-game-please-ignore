// Game state machine (title, playing, levelup, paused, gameover) and per-run orchestration.
import * as THREE from 'three';
import { TileMap } from './map.js';
import { Party, MAX_PARTY, MAX_LEVEL } from './party.js';
import { UNITS } from './units/index.js';
import { TAGS, TAG_BY_ID, TIER_COUNTS } from './tags.js';
import { Combat } from './combat.js';
import { Enemies } from './enemies.js';
import { Gems, Drops, describePickup } from './pickups.js';
import { Fx } from './fx.js';
import { Menu, Hud, formatTime, esc, pickerHtml } from './ui.js';
import { loadSave, recordRun, writeSave } from './save.js';
import { SETTINGS, defaultSettings, stepSetting, applySettings } from './settings.js';

// Up up down down left right left right B A start, on the pause screen, unlocks the debug menu.
const KONAMI = ['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right', 'b', 'a', 'start'];
const LEVELUP_INPUT_DELAY = 0.35; // seconds the level-up menu ignores input after popping up

export class Game {
  constructor(data, renderer, input, dom) {
    this.data = data;
    this.renderer = renderer;
    this.input = input;
    this.menu = new Menu(dom.menu);
    this.hud = new Hud(dom.hud);
    this.save = loadSave();
    this.save.settings = { ...defaultSettings(data), ...this.save.settings };
    this.rng = Math.random;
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
    const autoPause = () => { if (this.state === 'playing') this.pause(); };
    addEventListener('blur', autoPause);
    addEventListener('gamepaddisconnected', autoPause);
    document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });
    this.hud.show(false);
    this.showTitle();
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

  async startRun(startTag) {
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
    this.map = this.mapCache ??= await TileMap.load(this.data.level, this.data);
    this.map.flowFrom = -1;
    this.map.buildMeshes(this.scene);
    this.fx = new Fx(this.scene);
    this.partyBuffs = [];
    this.time = 0; this.kills = 0; this.level = 1; this.xp = 0;
    this.combat = new Combat(this);
    this.party = new Party(this);
    this.enemies = new Enemies(this);
    this.gems = new Gems(this);
    this.drops = new Drops(this);
    this.xpToNext = this.xpForLevel(1);
    this.pendingLevelUps = 0;
    this.rerollsUsed = 0;
    this.endless = false;
    this.survived = false;
    const options = UNITS.filter(u => u.tags.includes(startTag));
    const first = options[Math.floor(this.rng() * options.length)];
    this.party.recruit(first);
    this.state = 'playing';
    this.hud.show(true);
    this.hud.toast(`${first.name} joins the party`);
  }

  /** Clock used for enemy HP growth and spawn rates. In endless mode it can stop at the level's duration. */
  scalingTime() {
    const lvl = this.data.level;
    return this.endless && lvl.endless?.scalingStopsAtDuration ? Math.min(this.time, lvl.durationSeconds) : this.time;
  }

  rerollsLeft() {
    const r = this.data.game.levelUpRerolls;
    if (this.debugRerolls) return Infinity;
    if (!r) return 0;
    return r.unlimited ? Infinity : Math.max(0, r.perRun - this.rerollsUsed);
  }

  tagName(id) { return TAG_BY_ID[id]?.name ?? id; }

  xpForLevel(n) { const c = this.data.game.xpCurve; return c.firstLevel + c.increasePerLevel * (n - 1); }

  /** Timed buffs on the whole party (from drops). Refresh on reapply. */
  addPartyBuff({ key, stat, value, duration }) {
    const cur = this.partyBuffs.find(b => b.key === key);
    if (cur) { cur.remaining += duration; cur.value = value; } // repeat pickups add their time
    else this.partyBuffs.push({ key, stat, value, remaining: duration });
  }
  partyBuffTotal(stat) { let v = 0; for (const b of this.partyBuffs) if (b.stat === stat) v += b.value; return v; }

  gainXp(v) {
    this.xp += v * (1 + this.party.mods.xpGain);
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level++;
      this.xpToNext = this.xpForLevel(this.level);
      this.pendingLevelUps++;
    }
  }

  onEnemyKilled(e, src) {
    this.kills++;
    if (src?.unit?.stats) src.unit.stats.kills++;
    this.gems.drop(e.x, e.y, e.xp);
    this.drops.onEnemyKilled(e);
    for (const u of this.party.units) u.def.onEnemyKilled?.(u, e, this.combat);
  }

  onPartyWiped() { this.endRun(false); }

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
    this.drops.update(dt);
    this.fx.update(dt);

    if (!this.endless && this.time >= this.data.level.durationSeconds) { this.endRun(true); return; }
    if (this.pendingLevelUps > 0 && this.state === 'playing') this.openLevelUp();
  }

  render() {
    if (this.party) {
      const d = 40, flat = Math.cos(this.pitch) * d;
      this.camera.position.set(this.party.x + Math.sin(this.yaw) * flat, Math.sin(this.pitch) * d, this.party.y + Math.cos(this.yaw) * flat);
      this.camera.lookAt(this.party.x, 0, this.party.y);
      this.enemies.render();
      this.gems.render();
      this.drops.render();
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
      else this.update(dt);
    } else if (this.menu.open) {
      if (this.state === 'paused' && this.trackKonami(input.tokens)) { /* swallow B, A and start mid-code */ }
      else if (this.state === 'paused' && input.nav.pause && !input.nav.back) this.resume();
      else this.menu.handle(input.nav);
    }
    if (this.party && this.state !== 'title' && this.state !== 'loading') this.hud.update(this, dt);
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

  showTitle() {
    this.state = 'title';
    this.hud.show(false);
    const best = this.save.levels[this.data.level.id]?.bestSeconds ?? 0;
    this.menu.show({
      title: 'Test Game Please Ignore',
      subtitle: `${esc(this.data.level.name)} · survive ${formatTime(this.data.level.durationSeconds)}${best ? ` · best ${formatTime(best)}` : ''}<br>Choose a tag. You start with a random unit that has it.`,
      className: 'title',
      options: TAGS.map(t => ({
        html: `<div class="opt-head"><span class="opt-title">${esc(t.name)}</span><span class="opt-sub">${UNITS.filter(u => u.tags.includes(t.id)).length} units</span></div>
               <div class="opt-flavor">${esc(t.description)}</div>${this.tierList(t)}`,
        onSelect: () => this.startRun(t.id),
      })).concat([{ html: '<div class="opt-title">Settings</div><div class="opt-desc">Text size, camera and screen filters</div>', onSelect: () => this.showSettings(() => this.showTitle()) }]),
    });
  }

  /** Tag chips for a unit; `adding` shows what the party's count becomes if this unit joins. */
  unitTags(def, adding) {
    return `<div class="tags">${def.tags.map(id => {
      const t = TAG_BY_ID[id], now = this.party.counts[id] ?? 0, next = adding ? now + 1 : now;
      const hitsTier = adding && TIER_COUNTS.includes(next);
      return `<span class="tag ${hitsTier ? 'hot' : ''}">${esc(t.name)} ${adding ? `${now}→${next}` : now}</span>`;
    }).join('')}</div>`;
  }

  shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  }

  /** Units first; ground items (the drop pickups) only fill slots no unit can. */
  offers(n) {
    const party = this.party, pool = [];
    if (!party.full) for (const def of UNITS) if (!party.has(def.id)) pool.push({ type: 'recruit', def });
    for (const u of party.units) if (u.level < MAX_LEVEL) pool.push({ type: 'level', unit: u });
    const offers = this.shuffle(pool).slice(0, n);
    if (offers.length < n) {
      const items = this.shuffle(Object.entries(this.data.drops.pickups).map(([id, def]) => ({ type: 'item', id, def })));
      offers.push(...items.slice(0, n - offers.length));
    }
    return offers;
  }

  openLevelUp(rerolled = false) {
    this.state = 'levelup';
    // Occult: the first reroll of each level-up is free (not banked).
    if (!rerolled) this.freeRerolls = this.party.mods.freeRerollPerLevelUp;
    const choices = this.data.game.levelUpChoices + this.party.mods.extraChoices;
    const offers = this.offers(choices);
    const options = offers.map(o => {
      if (o.type === 'recruit') return {
        html: `<div class="opt-head"><span class="opt-title">${esc(o.def.name)}</span><span class="opt-sub new">Recruit${this.party.units.length + 1 === MAX_PARTY ? ' · fills the party' : ''}</span></div>
               <div class="opt-desc">${esc(o.def.ability)}</div><div class="opt-flavor">${esc(o.def.description)}</div>${this.unitTags(o.def, true)}`,
        onSelect: () => {
          this.party.recruit(o.def);
          this.finishLevelUp();
        },
        aside: this.tagSummary(o.def),
      };
      if (o.type === 'level') return {
        html: `<div class="opt-head"><span class="opt-title">${esc(o.unit.name)}</span><span class="opt-sub">Lv ${o.unit.level} → ${o.unit.level + 1}</span></div>
               <div class="opt-desc">${esc(o.unit.def.ability)}</div><div class="opt-flavor">${esc(o.unit.def.description)}</div>
               <div class="opt-desc up">+30% damage and effect strength, +20% max HP.</div>${this.unitTags(o.unit.def, false)}`,
        onSelect: () => { this.party.levelUp(o.unit); this.finishLevelUp(); },
      };
      return {
        html: `<div class="opt-head"><span class="opt-title">${esc(o.def.name)}</span><span class="opt-sub">Item</span></div><div class="opt-desc">${esc(describePickup(o.def))}</div>`,
        onSelect: () => { this.drops.applyPickup(o.id, o.def); this.finishLevelUp(); },
      };
    });
    const left = this.rerollsLeft(), free = this.freeRerolls > 0;
    if (offers.length && (free || left > 0)) {
      const note = free ? `free${left > 0 && left !== Infinity ? ` · ${left} left after` : ''}` : left === Infinity ? 'unlimited' : `${left} left`;
      options.push({
        html: `<div class="opt-title reroll">Reroll <span class="opt-sub">${note}</span></div>`,
        onSelect: () => { if (free) this.freeRerolls--; else this.rerollsUsed++; this.openLevelUp(true); },
      });
    }
    const size = `Party ${this.party.units.length}/${MAX_PARTY}`;
    this.menu.show({ title: `Level ${this.level - this.pendingLevelUps + 1}`, subtitle: `Choose one · ${size}`, options, className: 'levelup', aside: this.tagSummary(), delay: rerolled ? 0 : LEVELUP_INPUT_DELAY });
    if (rerolled) this.menu.select(options.length - 1); // keep the cursor on Reroll for quick repeats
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

  /** Party and synergy details, shown when paused. */
  partyDetails() {
    const units = this.party.units.map(u => `<div class="pause-item"><b>${esc(u.name)}</b> <span>Lv ${u.level} · ${Math.ceil(u.hp * 10) / 10}/${Math.round(u.maxHp * 10) / 10} HP</span>
      <div class="opt-desc">${esc(u.def.ability)}</div>${this.statsLine(u.stats)}${this.unitTags(u.def, false)}</div>`).join('');
    const tags = TAGS.filter(t => this.party.counts[t.id]).sort((a, b) => this.party.counts[b.id] - this.party.counts[a.id])
      .map(t => `<div class="pause-item"><b>${esc(t.name)}</b> <span>${this.party.counts[t.id]}</span>${this.tierList(t, this.party.counts[t.id])}</div>`).join('');
    return `<div class="pause-body"><div class="items"><h3>Party</h3>${units}</div><div class="items"><h3>Synergies</h3>${tags || '<p class="opt-desc">None yet</p>'}</div></div>`;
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
      return `<div class="pause-item ${gone ? 'gone' : ''}"><b>${esc(s.def.name)}</b>${gone ? ' <span>fallen</span>' : ''}${this.statsLine(s)}</div>`;
    }).join('')}</div>
      <p class="stats-key"><span class="st-dmg">damage</span> dealt by its own attacks · <span class="st-enabled">enabled</span> dealt through its enchantments · <span class="st-heal">healed</span> HP restored</p></div>`;
  }

  pause(keepIndex = false) {
    this.state = 'paused';
    this.konami = 0;
    const options = [
      { html: '<div class="opt-title">Resume</div>', onSelect: () => this.resume() },
      { html: '<div class="opt-title">Settings</div>', onSelect: () => this.showSettings(() => this.pause()) },
    ];
    if (this.save.settings.debugUnlocked) options.push({ html: '<div class="opt-title">Debug</div>', onSelect: () => this.showDebug() });
    options.push(
      { html: '<div class="opt-title">Restart</div>', onSelect: () => this.startRun(this.startTag) },
      { html: '<div class="opt-title">Quit to title</div>', onSelect: () => { this.teardown(); this.showTitle(); } },
    );
    this.menu.show({ title: 'Paused', body: this.partyDetails(), className: 'pause', options, onBack: () => this.resume(), keepIndex });
  }

  /** Feeds raw presses to the Konami code. Returns true while the code is being finished. */
  trackKonami(tokens) {
    if (this.save.settings.debugUnlocked || !tokens?.length) return false;
    let swallow = false;
    for (const t of tokens) {
      const p = this.konami;
      if (t === KONAMI[p]) this.konami++;
      else this.konami = t !== 'up' ? 0 : p >= 2 ? 2 : 1; // extra ups keep the "up up" start
      if (this.konami >= 9) swallow = true;
      if (this.konami === KONAMI.length) {
        this.konami = 0;
        this.save.settings.debugUnlocked = true;
        writeSave(this.save);
        this.pause(true);
        this.hud.toast('Debug menu unlocked');
      }
    }
    return swallow;
  }

  showSettings(back) {
    const s = this.save.settings;
    const options = SETTINGS.map(def => ({
      render: () => pickerHtml(def.label, def.format(s[def.key]), def.note),
      onAdjust: dir => { stepSetting(s, def, dir); applySettings(this); writeSave(this.save); },
    }));
    options.push(
      { html: '<div class="opt-title">Reset to defaults</div>', onSelect: () => { this.save.settings = { ...defaultSettings(this.data), debugUnlocked: s.debugUnlocked }; applySettings(this); writeSave(this.save); this.showSettings(back); } },
      { html: '<div class="opt-title">Back</div>', onSelect: back },
    );
    this.menu.show({ title: 'Settings', options, onBack: back, className: 'settings' });
  }

  showDebug() {
    const items = Object.entries(this.data.drops.pickups);
    const pick = this.debugPick ??= { item: 0, unit: 0 };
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
      { html: '<div class="opt-title">Kill all enemies</div>', onSelect: () => { for (const e of [...this.enemies.list]) if (!e.dead) this.enemies.kill(e); this.hud.toast('Enemies cleared'); } },
      { html: '<div class="opt-title">Skip ahead 1 minute</div>', onSelect: () => { this.time += 60; this.hud.toast(`Time ${formatTime(this.time)}`); } },
      { html: '<div class="opt-title">Hide debug menu</div><div class="opt-desc">Enter the code again on the pause screen to bring it back</div>', onSelect: () => { this.save.settings.debugUnlocked = false; writeSave(this.save); this.pause(); } },
      { html: '<div class="opt-title">Back</div>', onSelect: () => this.pause() },
    ];
    this.menu.show({ title: 'Debug', options, onBack: () => this.pause(), className: 'settings', keepIndex: this.state === 'paused' && this.menu.options.length === options.length });
  }

  resume() { this.menu.hide(); this.state = 'playing'; }

  teardown() {
    this.drops?.dispose();
    this.party = null;
    this.scene = new THREE.Scene();
    this.scene.background = this.data.color('background').three;
  }

  /** Saves the finished run once. Called when the player leaves the end screen or dies in endless. */
  recordRunOnce() {
    if (this.recorded) return;
    this.recorded = true;
    this.save = recordRun(this.save, { levelId: this.data.level.id, startTag: this.startTag, seconds: this.time, kills: this.kills, level: this.level, won: this.survived });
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
        html: '<div class="opt-title">Keep going</div><div class="opt-desc">Endless mode: enemies stop getting stronger, the run lasts until your party falls.</div>',
        onSelect: () => { this.endless = true; this.resume(); },
      });
    }
    options.push(
      { html: '<div class="opt-title">Try again</div><div class="opt-desc">Same starting tag</div>', onSelect: () => { this.recordRunOnce(); this.startRun(this.startTag); } },
      { html: '<div class="opt-title">Choose a tag</div>', onSelect: () => { this.recordRunOnce(); this.teardown(); this.showTitle(); } },
    );
    this.menu.show({
      title: victory ? 'You survived!' : this.survived ? 'Endless run over' : 'Your party fell',
      subtitle: `${formatTime(this.time)} · level ${this.level} · ${this.kills} kills`,
      body: this.runStats(),
      className: 'gameover',
      options,
    });
  }
}

