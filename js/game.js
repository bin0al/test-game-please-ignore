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
import { Menu, Hud, formatTime, esc } from './ui.js';
import { loadSave, recordRun } from './save.js';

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
    this.gems.drop(e.x, e.y, e.xp);
    this.drops.onEnemyKilled(e);
    for (const u of this.party.units) u.def.onEnemyKilled?.(u, e, this.combat);
  }

  onPartyWiped() { this.endRun(false); }

  update(dt) {
    const input = this.input;
    const dbg = this.data.game.debug ?? {};
    if (dbg.instantLevelUpKey && input.justPressed(dbg.instantLevelUpKey)) this.gainXp((this.xpToNext - this.xp) / (1 + this.party.mods.xpGain) + 1e-6);
    if (dbg.godModeKey && input.justPressed(dbg.godModeKey)) { this.godMode = !this.godMode; this.hud.toast(this.godMode ? 'God mode on' : 'God mode off'); }

    for (const b of this.partyBuffs) b.remaining -= dt;
    this.partyBuffs = this.partyBuffs.filter(b => b.remaining > 0);

    this.time += dt;
    this.party.update(dt, input.move);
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
      const d = 40;
      this.camera.position.set(this.party.x, Math.sin(this.pitch) * d, this.party.y + Math.cos(this.pitch) * d);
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
      if (this.state === 'paused' && input.nav.pause && !input.nav.back) this.resume();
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
      })),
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
    const choices = this.data.game.levelUpChoices + this.party.mods.extraChoices;
    const offers = this.offers(choices);
    const options = offers.map(o => {
      if (o.type === 'recruit') return {
        html: `<div class="opt-head"><span class="opt-title">${esc(o.def.name)}</span><span class="opt-sub new">Recruit${this.party.units.length + 1 === MAX_PARTY ? ' · fills the party' : ''}</span></div>
               <div class="opt-desc">${esc(o.def.ability)}</div><div class="opt-flavor">${esc(o.def.description)}</div>${this.unitTags(o.def, true)}`,
        onSelect: () => {
          this.party.recruit(o.def);
          if (this.party.mods.freeRerollPerRecruit) this.rerollsUsed -= this.party.mods.freeRerollPerRecruit;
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
    const left = this.rerollsLeft();
    if (offers.length && left > 0) {
      options.push({
        html: `<div class="opt-title reroll">Reroll <span class="opt-sub">${left === Infinity ? 'unlimited' : `${left} left`}</span></div>`,
        onSelect: () => { this.rerollsUsed++; this.openLevelUp(true); },
      });
    }
    const size = `Party ${this.party.units.length}/${MAX_PARTY}`;
    this.menu.show({ title: `Level ${this.level - this.pendingLevelUps + 1}`, subtitle: `Choose one · ${size}`, options, className: 'levelup', aside: this.tagSummary() });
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
      <div class="opt-desc">${esc(u.def.ability)}</div>${this.unitTags(u.def, false)}</div>`).join('');
    const tags = TAGS.filter(t => this.party.counts[t.id]).sort((a, b) => this.party.counts[b.id] - this.party.counts[a.id])
      .map(t => `<div class="pause-item"><b>${esc(t.name)}</b> <span>${this.party.counts[t.id]}</span>${this.tierList(t, this.party.counts[t.id])}</div>`).join('');
    return `<div class="pause-body"><div class="items"><h3>Party</h3>${units}</div><div class="items"><h3>Synergies</h3>${tags || '<p class="opt-desc">None yet</p>'}</div></div>`;
  }

  pause() {
    this.state = 'paused';
    this.menu.show({
      title: 'Paused',
      body: this.partyDetails(),
      className: 'pause',
      options: [
        { html: '<div class="opt-title">Resume</div>', onSelect: () => this.resume() },
        { html: '<div class="opt-title">Restart</div>', onSelect: () => this.startRun(this.startTag) },
        { html: '<div class="opt-title">Quit to title</div>', onSelect: () => { this.teardown(); this.showTitle(); } },
      ],
      onBack: () => this.resume(),
    });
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
      className: 'gameover',
      options,
    });
  }
}

