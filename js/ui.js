// DOM-based HUD and menus. Menus are vertical lists: up/down moves, confirm picks, back cancels.
// Mouse hover selects and click confirms; touch taps confirm.

import { formationSvg } from './formation.js';

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const formatTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Menu {
  constructor(root) {
    this.root = root;
    this.options = [];
    this.index = 0;
    this.open = false;
    this.lockUntil = 0;
  }

  /**
   * options: [{ html or render(), onSelect, onAdjust(dir), aside }]. `render` is for options whose
   * text changes (settings, toggles): it is re-run after each select or adjust. `onAdjust` makes an
   * option a value picker: left/right (or its arrows, or a click) change it.
   * aside: optional HTML for a reference panel beside the menu (not selectable). An option can
   * carry its own `aside`, shown while it is selected.
   * delay: seconds to ignore input after opening (so a button held in play doesn't pick anything).
   */
  show({ title, subtitle = '', body = '', options, onBack = null, className = '', aside = '', delay = 0, keepIndex = false }) {
    const index = keepIndex ? this.index : 0;
    // Re-shown in place (shop purchases, toggles): keep the list scrolled where it was.
    const scroll = keepIndex ? this.root.querySelector('.menu-panel')?.scrollTop ?? 0 : 0;
    this.options = options;
    this.onBack = onBack;
    this.open = true;
    this.aside = aside;
    this.lockUntil = performance.now() + delay * 1000;
    this.root.className = `menu ${className}`;
    this.root.innerHTML = `
      <div class="menu-panel ${delay ? 'locked' : ''}">
        <h1>${esc(title)}</h1>
        ${subtitle ? `<p class="subtitle">${subtitle}</p>` : ''}
        ${body}
        <div class="options">${options.map((o, i) => `<button class="option ${o.onAdjust ? 'adjustable' : ''}" data-i="${i}">${o.render ? o.render() : o.html}</button>`).join('')}</div>
        <p class="hint">↑↓ choose${options.some(o => o.onAdjust) ? ' · ←→ change' : ''} · A / Enter select${onBack ? ' · B / Esc back' : ''}</p>
      </div><aside class="menu-side"></aside>`;
    this.side = this.root.querySelector('.menu-side');
    this.sideHtml = null;
    this.root.style.display = 'flex';
    this.buttons = [...this.root.querySelectorAll('.option')];
    this.buttons.forEach((b, i) => {
      b.addEventListener('mouseenter', () => this.select(i));
      b.addEventListener('click', ev => {
        if (this.locked) return;
        this.select(i);
        const adj = ev.target.closest('[data-adj]');
        if (adj && this.options[i].onAdjust) this.adjust(Number(adj.dataset.adj));
        else if (!this.options[i].onSelect && this.options[i].onAdjust) this.adjust(1);
        else this.confirm();
      });
    });
    if (scroll) this.root.querySelector('.menu-panel').scrollTop = scroll;
    if (delay) setTimeout(() => this.root.querySelector('.menu-panel')?.classList.remove('locked'), delay * 1000);
    this.select(Math.min(index, options.length - 1));
  }

  get locked() { return performance.now() < this.lockUntil; }

  hide() { this.open = false; this.root.style.display = 'none'; this.root.innerHTML = ''; }

  select(i) {
    if (!this.buttons.length) return;
    this.index = (i + this.buttons.length) % this.buttons.length;
    this.buttons.forEach((b, k) => b.classList.toggle('selected', k === this.index));
    this.buttons[this.index].scrollIntoView({ block: 'nearest' });
    this.updateSide();
  }

  /** Shows the selected option's `aside` (HTML, or a function returning it) or the menu's own. */
  updateSide() {
    let side = this.options[this.index]?.aside ?? this.aside;
    if (typeof side === 'function') side = side();
    if (side !== this.sideHtml) {
      this.sideHtml = side;
      this.side.innerHTML = side;
      this.side.style.display = side ? '' : 'none';
    }
  }

  /** Re-renders options that have `render` (after a value changed). */
  refresh() {
    this.options.forEach((o, i) => { if (o.render && this.buttons[i]) this.buttons[i].innerHTML = o.render(); });
    this.updateSide();
  }

  confirm() {
    const opts = this.options, o = opts[this.index];
    if (!o) return;
    if (o.onSelect) o.onSelect(); else if (o.onAdjust) o.onAdjust(1);
    if (this.options === opts) this.refresh();
  }

  adjust(dir) {
    const opts = this.options, o = opts[this.index];
    if (!o?.onAdjust) return;
    o.onAdjust(dir);
    if (this.options === opts) this.refresh();
  }

  handle(nav) {
    if (!this.open || this.locked) return;
    if (nav.up) this.select(this.index - 1);
    else if (nav.down) this.select(this.index + 1);
    else if (nav.left) this.adjust(-1);
    else if (nav.right) this.adjust(1);
    else if (nav.confirm) this.confirm();
    else if (nav.back && this.onBack) this.onBack();
  }
}

/** A value-picker row: label on the left, ◀ value ▶ on the right. */
export const pickerHtml = (label, value, note = '') =>
  `<div class="opt-head"><span class="opt-title">${esc(label)}</span><span class="picker"><i data-adj="-1">◀</i><b>${esc(value)}</b><i data-adj="1">▶</i></span></div>${note ? `<div class="opt-desc">${esc(note)}</div>` : ''}`;

const ENCHANT_LABEL = { fire: 'Fire', frost: 'Frost', poison: 'Poison', bolt: 'Bolt', kabbalist: 'Gematria' };
const BUFF_LABEL = { damage: '+Dmg', attackSpeed: '+Spd', vulnerability: 'Vulnerable' };
const secs = r => (r === Infinity ? '∞' : `${Math.ceil(r)}s`);

/** Active effects on a unit, for the roster: [cssClass, label, time]. */
function unitChips(u) {
  const out = [];
  for (const b of u.buffs) {
    if (b.stat === 'enchant') out.push([`ench-${b.enchant}`, ENCHANT_LABEL[b.enchant] ?? b.enchant, secs(b.remaining)]);
    else out.push([b.debuff ? 'debuff' : 'buff', BUFF_LABEL[b.stat] ?? b.stat, secs(b.remaining)]);
  }
  if (u.hots.length) out.push(['heal', 'Regen', secs(Math.max(...u.hots.map(h => h.remaining)))]);
  if (u.dots.length) out.push(['debuff', 'Burning', '']);
  return out;
}

export class Hud {
  constructor(root) {
    this.root = root;
    root.innerHTML = `
      <div class="xpbar"><div class="xpfill"></div></div>
      <div class="hud-top">
        <div class="level"></div>
        <div class="timer"></div>
        <div class="kills"></div>
      </div>
      <div class="hud-party"></div>
      <div class="hud-tags"></div>
      <div class="hud-buffs"></div>
      <button class="hud-formation"></button>
      <div class="boss-bars"></div>
      <div class="wave-hint"></div>
      <div class="toast"></div>
      <div class="arrow-layer"></div>`;
    this.formationButton = root.querySelector('.hud-formation');
    this.formationButton.addEventListener('click', () => { this.formationClicked = true; });
    this.el = Object.fromEntries(['xpfill', 'level', 'timer', 'kills', 'hud-party', 'hud-tags', 'hud-buffs', 'toast', 'arrow-layer'].map(c => [c, root.querySelector('.' + c)]));
    this.arrowLayer = this.el['arrow-layer'];
    this.bossBars = root.querySelector('.boss-bars');
    this.waveHint = root.querySelector('.wave-hint');
    this.waveHint.addEventListener('click', () => { this.hintClicked = true; });
    this.cache = {};
    this.toastTimer = 0;
  }

  reset() { this.cache = {}; }

  set(key, value, apply) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    apply(value);
  }

  show(visible) { this.root.style.display = visible ? 'block' : 'none'; }

  update(g, dt) {
    const party = g.party;
    this.set('xp', (g.xp / g.xpToNext).toFixed(3), v => this.el.xpfill.style.width = `${v * 100}%`);
    this.set('lvl', g.level, v => this.el.level.textContent = `Lv ${v}`);
    this.set('time', g.mode.hudText(), v => this.el.timer.textContent = v);
    this.set('kills', `${g.kills} kills · ${Math.floor(g.runGold)} gold`, v => this.el.kills.textContent = v);
    // Party roster: fallen units (grayed, until a recruit replaces them), then the living with HP
    // bars (overheal shows past the end of the bar) and their active buffs.
    const chips = party.units.map(unitChips);
    const roster = party.fallen.map(f => f.name).join(',') + '#' + party.units.map((u, i) =>
      `${u.def.id}:${u.level}:${u.capstone?.id ?? ''}:${(u.hp / u.maxHp).toFixed(2)}:${u.reloadLeft > 0 ? 1 : 0}:${chips[i].map(c => c.join()).join()}`).join('|');
    this.set('party', roster, () => {
      const fallen = party.fallen.map(f => `<div class="hud-unit fallen"><div class="hud-unit-name"><b>${esc(f.name)}</b> <span>Lv ${f.level} · fallen</span></div><div class="unit-hp"></div></div>`);
      const living = party.units.map((u, i) => {
        const f = Math.max(0, u.hp / u.maxHp);
        const chipHtml = chips[i].length ? `<div class="unit-chips">${chips[i].map(([cls, label, t]) => `<span class="chip ${cls}">${label}${t ? ` ${t}` : ''}</span>`).join('')}</div>` : '';
        return `<div class="hud-unit"><div class="hud-unit-name"><b>${esc(u.name)}</b> <span>${u.capstone ? `<i class="capstone-name">${esc(u.capstone.name)}</i>` : `Lv ${u.level}`}${u.reloadLeft > 0 ? ' · reloading' : ''}</span></div>
          <div class="unit-hp"><div class="unit-hpfill" style="width:${Math.min(1, f) * 100}%"></div>${f > 1 ? `<div class="unit-over" style="width:${Math.min(1, f - 1) * 100}%"></div>` : ''}</div>${chipHtml}</div>`;
      });
      this.el['hud-party'].innerHTML = [...fallen, ...living].join('');
    });
    // Active tags: count and which tiers are on.
    const tags = Object.entries(party.counts).sort((a, b) => b[1] - a[1]);
    this.set('tags', JSON.stringify(tags), () => {
      this.el['hud-tags'].innerHTML = tags.map(([id, n]) => {
        const name = g.tagName(id);
        const pips = [2, 3, 4].map(c => `<i class="${n >= c ? 'on' : ''}"></i>`).join('');
        return `<div class="hud-tag ${n >= 2 ? 'active' : ''}"><span>${esc(name)} ${n}</span><span class="pips">${pips}</span></div>`;
      }).join('');
    });
    // Active formation: a small picture, its slot and name, and how to switch.
    const f = party.formation, key = { gamepad: 'Y', touch: 'Tap' }[g.input.lastDevice] ?? 'Q';
    this.set('formation', `${g.formationSlot}|${f?.id}|${f?.name}|${key}|${party.units.length}`, () => {
      this.formationButton.innerHTML = f ? `${formationSvg(f, { size: 46, numbers: false, count: party.units.length })}<span><b>${g.formationSlot + 1}</b> ${esc(f.name)}<small>${key} to switch</small></span>` : '';
    });
    const statName = { attackSpeed: 'attack speed', xpGain: 'XP' };
    const buffs = g.partyBuffs.map(b => `+${Math.round(b.value * 100)}% ${statName[b.stat] ?? b.stat} (${b.pending ? 'next wave' : b.remaining === Infinity ? 'this wave' : `${Math.ceil(b.remaining)}s`})`).join(' · ');
    this.set('buffs', buffs, v => this.el['hud-buffs'].textContent = v);
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.style.opacity = 0;
    }
  }

  /** The waves "press X to begin" line (html; '' hides it). */
  setHint(html) {
    if (this.hintHtml === html) return;
    this.hintHtml = html;
    this.waveHint.innerHTML = html;
    this.waveHint.style.display = html ? 'block' : 'none';
  }

  toast(text) {
    this.el.toast.textContent = text;
    this.el.toast.style.opacity = 1;
    this.toastTimer = 1.8;
  }
}
