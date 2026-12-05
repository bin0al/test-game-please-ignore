// DOM-based HUD and menus. Menus are vertical lists: up/down moves, confirm picks, back cancels.
// Mouse hover selects and click confirms; touch taps confirm.

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const formatTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function tagChips(tags) {
  return `<div class="tags">${tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>`;
}

export class Menu {
  constructor(root) {
    this.root = root;
    this.options = [];
    this.index = 0;
    this.open = false;
  }

  /** options: [{ html, onSelect }] */
  show({ title, subtitle = '', body = '', options, onBack = null, className = '' }) {
    this.options = options;
    this.onBack = onBack;
    this.index = 0;
    this.open = true;
    this.root.className = `menu ${className}`;
    this.root.innerHTML = `
      <div class="menu-panel">
        <h1>${esc(title)}</h1>
        ${subtitle ? `<p class="subtitle">${subtitle}</p>` : ''}
        ${body}
        <div class="options">${options.map((o, i) => `<button class="option" data-i="${i}">${o.html}</button>`).join('')}</div>
        <p class="hint">${onBack ? '↑↓ choose · A / Enter select · B / Esc back' : '↑↓ choose · A / Enter select'}</p>
      </div>`;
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
        <div class="hud-left">
          <div class="hpbar"><div class="hpfill"></div><span class="hptext"></span></div>
          <div class="level"></div>
        </div>
        <div class="timer"></div>
        <div class="kills"></div>
      </div>
      <div class="hud-items"></div>
      <div class="hud-buffs"></div>
      <div class="toast"></div>`;
    this.el = Object.fromEntries(['xpfill', 'hpfill', 'hptext', 'level', 'timer', 'kills', 'hud-items', 'hud-buffs', 'toast'].map(c => [c, root.querySelector('.' + c)]));
    this.cache = {};
    this.toastTimer = 0;
  }

  set(key, value, apply) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    apply(value);
  }

  show(visible) { this.root.style.display = visible ? 'block' : 'none'; }

  update(g, dt) {
    const p = g.player;
    this.set('xp', (g.xp / g.xpToNext).toFixed(3), v => this.el.xpfill.style.width = `${v * 100}%`);
    this.set('hp', (p.hp / p.stats.maxHp).toFixed(3), v => this.el.hpfill.style.width = `${Math.max(0, v) * 100}%`);
    this.set('hpt', `${Math.ceil(p.hp * 10) / 10} / ${p.stats.maxHp}`, v => this.el.hptext.textContent = v);
    this.set('lvl', g.level, v => this.el.level.textContent = `Lv ${v}`);
    this.set('time', formatTime(g.time) + (g.endless ? ' · endless' : ''), v => this.el.timer.textContent = v);
    this.set('kills', g.kills, v => this.el.kills.textContent = `${v} kills`);
    this.set('items', g.inventory.version, () => {
      this.el['hud-items'].innerHTML = g.inventory.items.map(i =>
        `<div class="hud-item ${i.def.category}"><b>${esc(i.form.name)}</b> <span>Lv ${i.level}</span></div>`).join('');
    });
    const buffs = g.buffs.map(b => `${g.formatStat(b.stat, b.value)} (${Math.ceil(b.remaining)}s)`).join(' · ');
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
