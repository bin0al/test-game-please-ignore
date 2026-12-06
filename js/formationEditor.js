// Formation editor: a grid of possible spots. Move the cursor with the stick, d-pad or arrows (or
// hover/click/tap a spot) and press A:
//   empty spot          -> adds it as the next unit's position
//   numbered spot       -> picks it up; then A on another numbered spot swaps the two numbers,
//                          A on an empty spot moves it there, and A on itself removes it
// B lets go of a picked-up spot, or opens the options (layout, name, save, clear, delete, exit).
import { LAYOUTS, LAYOUT_BY_ID, cellOf, changeLayout, layoutExtent } from './formation.js';
import { esc, pickerHtml } from './ui.js';
import { writeSave } from './save.js';

const DIRS = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };

export class FormationEditor {
  /** f: the formation to edit (a copy is edited), or null for a new one. done(): back to the list. */
  constructor(g, f, done) {
    this.g = g;
    this.done = done;
    this.isNew = !f;
    this.f = f ? structuredClone(f) : { id: null, name: '', layout: LAYOUTS[0].id, positions: [] };
    this.original = JSON.stringify(this.f);
    this.cursor = this.layout.cells.reduce((a, c) => (c.x ** 2 + c.y ** 2 < a.x ** 2 + a.y ** 2 ? c : a)).key;
    this.held = null;
    this.active = false;
  }

  get layout() { return LAYOUT_BY_ID[this.f.layout]; }
  get max() { return this.g.maxPartySize(); }
  get valid() { return this.f.positions.length === this.max; }
  get changed() { return JSON.stringify(this.f) !== this.original; }
  get title() { return this.f.name || (this.isNew ? 'New formation' : 'Unnamed formation'); }

  open() {
    const g = this.g;
    g.menu.hide();
    g.editor = this;
    this.active = true;
    const root = this.root = g.menu.root;
    root.className = 'menu formation-editor';
    root.style.display = 'flex';
    this.render();
  }

  close() { this.active = false; this.g.editor = null; this.root.innerHTML = ''; this.root.style.display = 'none'; }

  status() {
    const n = this.f.positions.length, max = this.max;
    if (this.held) return `Holding <b>${this.f.positions.indexOf(this.held) + 1}</b>: A on another number swaps them, on an empty spot moves it, on itself removes it. B lets go.`;
    if (n < max) return `Add ${max - n} more position${max - n > 1 ? 's' : ''} to use this formation.`;
    if (n > max) return `Remove ${n - max} position${n - max > 1 ? 's' : ''}: your party holds ${max}.`;
    return 'Ready to save.';
  }

  render() {
    const f = this.f, n = f.positions.length, ext = layoutExtent(this.layout), top = ext + 0.6;
    const num = new Map(f.positions.map((k, i) => [k, i + 1]));
    const cells = this.layout.cells.map(c => {
      const i = num.get(c.key), cls = [i ? 'on' : 'off', c.key === this.cursor ? 'cursor' : '', c.key === this.held ? 'held' : ''].join(' ');
      const cx = c.x.toFixed(2), cy = (-c.y).toFixed(2);
      return `<g class="fe-cell ${cls}" data-key="${c.key}"><circle cx="${cx}" cy="${cy}" r="0.44"/>${i ? `<text x="${cx}" y="${cy}">${i}</text>` : ''}</g>`;
    }).join('');
    this.root.innerHTML = `
      <div class="fe-panel">
        <div class="fe-head">
          <div><h1>${esc(this.title)}</h1><p class="subtitle">${esc(this.layout.name)} · ${esc(this.layout.note)}</p></div>
          <div class="fe-count ${this.valid ? 'ok' : 'bad'}"><b>${n}</b> / ${this.max}</div>
        </div>
        <svg class="fe-grid" viewBox="${-ext} ${-top} ${ext * 2} ${ext + top}">
          <text class="fe-front" x="0" y="${-top + 0.4}">FRONT</text>${cells}</svg>
        <p class="fe-status">${this.status()}</p>
        <div class="fe-buttons"><button data-act="options">Options</button><button data-act="save" ${this.valid ? '' : 'disabled'}>Save</button></div>
        <p class="hint">Move to choose a spot · A place / pick up · B ${this.held ? 'let go' : 'options'}</p>
      </div>`;
    for (const el of this.root.querySelectorAll('.fe-cell')) {
      el.addEventListener('mouseenter', () => { if (this.cursor !== el.dataset.key) { this.cursor = el.dataset.key; this.render(); } });
      el.addEventListener('click', () => { this.cursor = el.dataset.key; this.press(); });
    }
    this.root.querySelector('[data-act="options"]').addEventListener('click', () => this.showOptions());
    this.root.querySelector('[data-act="save"]').addEventListener('click', () => this.save());
  }

  handle(nav) {
    if (!this.active) return;
    for (const [d, v] of Object.entries(DIRS)) if (nav[d]) { this.move(d, v); return; }
    if (nav.confirm) this.press();
    else if (nav.back) { if (this.held) { this.held = null; this.render(); } else this.showOptions(); }
  }

  /** Steps the cursor to the best spot in a direction (nearest, roughly in line). Repeated sideways
   * steps on a hex grid zigzag around the row they started on. */
  move(dir, [dx, dy]) {
    const cur = cellOf(this.f, this.cursor);
    if (this.lastDir !== dir) this.anchor = cur;
    this.lastDir = dir;
    let best = null, bs = Infinity;
    for (const c of this.layout.cells) {
      const vx = c.x - cur.x, vy = c.y - cur.y, along = vx * dx + vy * dy, perp = Math.abs(vx * dy - vy * dx);
      if (along < 0.1 || perp > along * 1.8) continue;
      const drift = dx ? Math.abs(c.y - this.anchor.y) : Math.abs(c.x - this.anchor.x);
      const s = Math.hypot(vx, vy) + perp * 0.5 + drift * 0.3;
      if (s < bs) { bs = s; best = c; }
    }
    if (best) { this.cursor = best.key; this.render(); }
  }

  press() {
    const p = this.f.positions, k = this.cursor, i = p.indexOf(k);
    if (!this.held) { if (i < 0) p.push(k); else this.held = k; }
    else {
      const h = p.indexOf(this.held);
      if (k === this.held) p.splice(h, 1);
      else if (i >= 0) [p[h], p[i]] = [p[i], p[h]];
      else p[h] = k;
      this.held = null;
    }
    this.render();
  }

  save() {
    if (!this.valid) return;
    const g = this.g, fm = g.save.formations;
    if (!this.f.id) this.f.id = `f${Date.now().toString(36)}`;
    if (!this.f.name) this.f.name = `Formation ${fm.list.length + (this.isNew ? 1 : 0)}`;
    const i = fm.list.findIndex(x => x.id === this.f.id);
    if (i >= 0) fm.list[i] = this.f; else fm.list.push(this.f);
    writeSave(g.save);
    this.close();
    this.done();
  }

  showOptions() {
    const g = this.g, fm = g.save.formations;
    this.active = false;
    const back = () => this.open();
    const options = [
      { html: '<div class="opt-title">Keep editing</div>', onSelect: back },
      {
        render: () => pickerHtml('Layout', this.layout.name, this.layout.note),
        onAdjust: dir => {
          const i = LAYOUTS.findIndex(l => l.id === this.f.layout);
          this.f = changeLayout(this.f, LAYOUTS[(i + dir + LAYOUTS.length) % LAYOUTS.length].id);
          this.cursor = this.f.positions[0] ?? this.layout.cells[Math.floor(this.layout.cells.length / 2)].key;
          this.held = null;
        },
      },
      { html: `<div class="opt-title">Name</div><div class="opt-desc">${esc(this.f.name || 'None (optional)')}</div>`, onSelect: () => this.showName() },
      this.valid
        ? { html: '<div class="opt-title">Save</div>', onSelect: () => this.save() }
        : { html: `<div class="opt-title shop-max">Save</div><div class="opt-desc">Needs exactly ${this.max} positions (${this.f.positions.length} now)</div>`, onSelect: () => {} },
      { html: '<div class="opt-title">Clear all positions</div>', onSelect: () => { this.f.positions = []; this.held = null; back(); } },
    ];
    if (!this.isNew && fm.list.length > 1) options.push({ html: '<div class="opt-title">Delete formation</div>', onSelect: () => this.confirmDelete() });
    options.push({ html: `<div class="opt-title">${this.changed ? 'Exit without saving' : 'Exit'}</div>`, onSelect: () => { this.close(); this.done(); } });
    g.menu.show({ title: this.title, subtitle: `${this.f.positions.length} / ${this.max} positions`, options, onBack: back, className: 'settings' });
  }

  showName() {
    const g = this.g;
    const commit = () => { this.f.name = (g.menu.root.querySelector('.fe-name')?.value ?? '').trim().slice(0, 24); this.showOptions(); };
    g.menu.show({
      title: 'Name this formation',
      body: `<input class="fe-name" maxlength="24" placeholder="Optional" value="${esc(this.f.name)}">`,
      options: [{ html: '<div class="opt-title">Done</div>', onSelect: commit }, { html: '<div class="opt-title">Cancel</div>', onSelect: () => this.showOptions() }],
      onBack: () => this.showOptions(),
      className: 'settings',
    });
    const input = g.menu.root.querySelector('.fe-name');
    input.addEventListener('keydown', e => { if (e.key === 'Enter') commit(); else if (e.key === 'Escape') this.showOptions(); });
    input.focus();
    input.select();
  }

  confirmDelete() {
    const g = this.g, fm = g.save.formations;
    g.menu.show({
      title: `Delete ${this.title}?`,
      options: [
        { html: '<div class="opt-title">Cancel</div>', onSelect: () => this.showOptions() },
        { html: '<div class="opt-title">Delete</div>', onSelect: () => {
          fm.list = fm.list.filter(x => x.id !== this.f.id);
          fm.slots = fm.slots.map(id => (fm.list.some(x => x.id === id) ? id : fm.list[0].id));
          writeSave(g.save);
          this.close();
          this.done();
        } },
      ],
      onBack: () => this.showOptions(),
      className: 'settings',
    });
  }
}
