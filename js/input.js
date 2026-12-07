// One input layer for keyboard, gamepad and touch.
// Gameplay reads `move` ({x, y}, length <= 1, +y is down the screen).
// Menus read edge-triggered `nav` actions: up, down, left, right, confirm, back, pause, and
// `formation` (Y on a controller, Q or Tab on a keyboard) to switch formations in play, and
// `action` (X on a controller, Space or E on a keyboard) for the mode's in-play prompt (begin the next wave).
//
// Touch steers by finger movement, not by distance from where the finger first landed: the
// joystick's center trails the finger, staying at most `steerRadiusPx` behind it. Slide down and
// you move down; slide back up past the center and you move up, wherever the touch started.

const KEY_NAV = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Enter: 'confirm', Space: 'confirm', Escape: 'back', Backspace: 'back',
};
const PAD = { A: 0, B: 1, X: 2, Y: 3, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
// Raw presses for button codes (the Konami code): arrows/d-pad, B, A, and Start (Enter/Esc on keyboard).
const KEY_TOKEN = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyB: 'b', KeyA: 'a', Enter: 'start', Escape: 'start' };
const PAD_TOKEN = { [PAD.UP]: 'up', [PAD.DOWN]: 'down', [PAD.LEFT]: 'left', [PAD.RIGHT]: 'right', [PAD.B]: 'b', [PAD.A]: 'a', [PAD.START]: 'start' };
const DEADZONE = 0.2;
const REPEAT_DELAY = 0.35, REPEAT_RATE = 0.12;

export class Input {
  constructor(touchSurface, joystickEls, touchOptions = {}) {
    this.keys = new Set();
    this.pressedKeys = [];
    this.move = { x: 0, y: 0 };
    this.nav = {};
    this.lastDevice = 'keyboard';
    this.padPrev = [];
    this.stickRepeat = { dir: null, t: 0 };
    this.touch = null;
    this.joy = joystickEls;
    this.steerRadius = touchOptions.steerRadiusPx ?? 30;
    this.touchDeadzone = touchOptions.deadzonePx ?? 4;
    const d = this.steerRadius * 2 + 24;
    Object.assign(this.joy.base.style, { width: `${d}px`, height: `${d}px`, margin: `${-d / 2}px 0 0 ${-d / 2}px` });

    addEventListener('keydown', e => {
      if (e.target?.tagName === 'INPUT') return; // typing a formation name
      if (e.code in KEY_NAV || e.code.startsWith('Arrow') || e.code === 'Tab') e.preventDefault();
      this.keys.add(e.code);
      this.pressedKeys.push(e.code);
      this.lastDevice = 'keyboard';
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    touchSurface.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || this.touch) return;
      this.touch = { id: e.pointerId, ax: e.clientX, ay: e.clientY, x: e.clientX, y: e.clientY };
      this.lastDevice = 'touch';
      this.showJoystick();
    });
    addEventListener('pointermove', e => {
      const t = this.touch;
      if (!t || e.pointerId !== t.id) return;
      t.x = e.clientX; t.y = e.clientY;
      // Drag the center along so it never trails the finger by more than the steering radius.
      const dx = t.x - t.ax, dy = t.y - t.ay, len = Math.hypot(dx, dy), R = this.steerRadius;
      if (len > R) { t.ax = t.x - dx / len * R; t.ay = t.y - dy / len * R; }
      this.showJoystick();
    });
    const end = e => { if (this.touch && e.pointerId === this.touch.id) { this.touch = null; this.showJoystick(); } };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  }

  showJoystick() {
    const { base, knob } = this.joy;
    if (!this.touch) { base.style.display = knob.style.display = 'none'; return; }
    const t = this.touch;
    base.style.display = knob.style.display = 'block';
    base.style.transform = `translate(${t.ax}px, ${t.ay}px)`;
    knob.style.transform = `translate(${t.x}px, ${t.y}px)`;
  }

  /** Call once per frame. */
  update(dt) {
    const nav = { up: false, down: false, left: false, right: false, confirm: false, back: false, pause: false, formation: false, action: false };
    const tokens = [];
    for (const code of this.pressedKeys) {
      if (KEY_TOKEN[code]) tokens.push(KEY_TOKEN[code]);
      const a = KEY_NAV[code];
      if (a) nav[a] = true;
      if (code === 'Escape' || code === 'KeyP') nav.pause = true;
      if (code === 'KeyQ' || code === 'Tab') nav.formation = true;
      if (code === 'Space' || code === 'KeyE') nav.action = true;
    }
    this.frameKeys = this.pressedKeys;
    this.pressedKeys = [];

    let mx = 0, my = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;

    // Gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad) continue;
      const btn = i => !!pad.buttons[i]?.pressed;
      const edge = i => btn(i) && !this.padPrev[i];
      if (edge(PAD.A)) nav.confirm = true;
      if (edge(PAD.B)) nav.back = true;
      if (edge(PAD.START)) nav.pause = true;
      if (edge(PAD.Y)) nav.formation = true;
      if (edge(PAD.X)) nav.action = true;
      if (edge(PAD.UP)) nav.up = true;
      if (edge(PAD.DOWN)) nav.down = true;
      if (edge(PAD.LEFT)) nav.left = true;
      if (edge(PAD.RIGHT)) nav.right = true;
      for (const [i, t] of Object.entries(PAD_TOKEN)) if (edge(Number(i))) tokens.push(t);
      this.padPrev = pad.buttons.map(b => b.pressed);

      let sx = pad.axes[0] ?? 0, sy = pad.axes[1] ?? 0;
      if (btn(PAD.LEFT)) sx = -1; if (btn(PAD.RIGHT)) sx = 1;
      if (btn(PAD.UP)) sy = -1; if (btn(PAD.DOWN)) sy = 1;
      const len = Math.hypot(sx, sy);
      if (len > DEADZONE) {
        const scale = Math.min(1, (len - DEADZONE) / (1 - DEADZONE)) / len;
        mx += sx * scale; my += sy * scale;
        this.lastDevice = 'gamepad';
      }
      if (pad.buttons.some(b => b.pressed)) this.lastDevice = 'gamepad';

      // Stick menu navigation with key-repeat
      const dir = Math.abs(sy) > 0.6 ? (sy < 0 ? 'up' : 'down') : Math.abs(sx) > 0.6 ? (sx < 0 ? 'left' : 'right') : null;
      if (dir !== this.stickRepeat.dir) { this.stickRepeat = { dir, t: REPEAT_DELAY }; if (dir) nav[dir] = true; }
      else if (dir) { this.stickRepeat.t -= dt; if (this.stickRepeat.t <= 0) { this.stickRepeat.t = REPEAT_RATE; nav[dir] = true; } }
      break; // first connected pad only
    }

    if (this.touch) {
      const dx = this.touch.x - this.touch.ax, dy = this.touch.y - this.touch.ay;
      const len = Math.hypot(dx, dy), dz = this.touchDeadzone;
      if (len > dz) { const s = Math.min(1, (len - dz) / (this.steerRadius - dz)) / len; mx += dx * s; my += dy * s; }
    }

    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    this.move.x = mx; this.move.y = my;
    this.nav = nav;
    this.tokens = tokens;
  }

  justPressed(code) { return !!this.frameKeys?.includes(code); }
}
