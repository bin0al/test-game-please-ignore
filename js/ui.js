// DOM-based HUD and menus. Menus are vertical lists: up/down moves, confirm picks, back cancels.
// Mouse hover selects and click confirms; touch taps confirm.

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const formatTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Menu {
  constructor(root) {
    this.root = root;
    this.options = [];
    this.index = 0;
    this.open = false;
  }

  /** options: [{ html, onSelect }] */
  /**
   * aside: optional HTML for a reference panel beside the menu (not selectable). An option can
   * carry its own `aside`, shown while it is selected.
   */
  show({ title, subtitle = '', body = '', options, onBack = null, className = '', aside = '' }) {
    this.options = options;
    this.onBack = onBack;
    this.index = 0;
    this.open = true;
    this.aside = aside;
    this.root.className = `menu ${className}`;
    this.root.innerHTML = `
      <div class="menu-panel">
        <h1>${esc(title)}</h1>
        ${subtitle ? `<p class="subtitle">${subtitle}</p>` : ''}
        ${body}
        <div class="options">${options.map((o, i) => `<button class="option" data-i="${i}">${o.html}</button>`).join('')}</div>
        <p class="hint">${onBack ? '↑↓ choose · A / Enter select · B / Esc back' : '↑↓ choose · A / Enter select'}</p>
      </div><aside class="menu-side"></aside>`;
    this.side = this.root.querySelector('.menu-side');
    this.sideHtml = null;
    this.root.style.display = 'flex';
    this.buttons = [...this.root.querySelectorAll('.option')];
    this.buttons.forEach((b, i) => {
      b.addEventListener('mouseenter', () => this.select(i));
      b.addEventListener('click', () => { this.select(i); this.confirm(); });
    });
    this.select(0);
  }

  hide() { this.open = false; this.root.style.display = 'none'; this.root.innerHTML = ''; }

  select(i) {
    if (!this.buttons.length) return;
    this.index = (i + this.buttons.length) % this.buttons.length;
    this.buttons.forEach((b, k) => b.classList.toggle('selected', k === this.index));
    this.buttons[this.index].scrollIntoView({ block: 'nearest' });
    const side = this.options[this.index].aside ?? this.aside;
    if (side !== this.sideHtml) {
      this.sideHtml = side;
      this.side.innerHTML = side;
      this.side.style.display = side ? '' : 'none';
    }
  }

  confirm() {
    const o = this.options[this.index];
    if (o) o.onSelect();
  }

  handle(nav) {
    if (!this.open) return;
    if (nav.up) this.select(this.index - 1);
    else if (nav.down) this.select(this.index + 1);
    else if (nav.confirm) this.confirm();
    else if (nav.back && this.onBack) this.onBack();
  }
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
      <div class="toast"></div>
      <div class="arrow-layer"></div>`;
    this.el = Object.fromEntries(['xpfill', 'level', 'timer', 'kills', 'hud-party', 'hud-tags', 'hud-buffs', 'toast', 'arrow-layer'].map(c => [c, root.querySelector('.' + c)]));
    this.arrowLayer = this.el['arrow-layer'];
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
    this.set('time', formatTime(g.time) + (g.endless ? ' · endless' : ''), v => this.el.timer.textContent = v);
    this.set('kills', g.kills, v => this.el.kills.textContent = `${v} kills`);
    // Party roster with HP bars (overheal shows past the end of the bar).
    const roster = party.units.map(u => `${u.def.id}:${u.level}:${(u.hp / u.maxHp).toFixed(2)}:${u.reloadLeft > 0 ? 1 : 0}`).join('|');
    this.set('party', roster, () => {
      this.el['hud-party'].innerHTML = party.units.map(u => {
        const f = Math.max(0, u.hp / u.maxHp);
        return `<div class="hud-unit"><div class="hud-unit-name"><b>${esc(u.name)}</b> <span>Lv ${u.level}${u.reloadLeft > 0 ? ' · reloading' : ''}</span></div>
          <div class="unit-hp"><div class="unit-hpfill" style="width:${Math.min(1, f) * 100}%"></div>${f > 1 ? `<div class="unit-over" style="width:${Math.min(1, f - 1) * 100}%"></div>` : ''}</div></div>`;
      }).join('');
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
    const buffs = g.partyBuffs.map(b => `+${Math.round(b.value * 100)}% ${b.stat === 'attackSpeed' ? 'attack speed' : b.stat} (${Math.ceil(b.remaining)}s)`).join(' · ');
    this.set('buffs', buffs, v => this.el['hud-buffs'].textContent = v);
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.style.opacity = 0;
    }
  }

  toast(text) {
    this.el.toast.textContent = text;
    this.el.toast.style.opacity = 1;
    this.toastTimer = 1.8;
  }
}
