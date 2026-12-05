// Boot: load content, set up renderer and input, run the frame loop.
import * as THREE from 'three';
import { loadData } from './data.js';
import { Input } from './input.js';
import { Game } from './game.js';

const status = document.getElementById('status');

async function boot() {
  const data = await loadData();

  // Expose palette colors to CSS as --c-<name> (dots become dashes).
  for (const [key, c] of Object.entries(data.colors)) document.documentElement.style.setProperty(`--c-${key.replace(/\./g, '-')}`, c.css);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  document.getElementById('game').appendChild(renderer.domElement);

  const input = new Input(renderer.domElement, {
    base: document.getElementById('joy-base'),
    knob: document.getElementById('joy-knob'),
  }, data.game.touch);
  const game = new Game(data, renderer, input, {
    menu: document.getElementById('menu'),
    hud: document.getElementById('hud'),
  });
  window.game = game; // handy for poking at state from the console

  if (data.warnings.length) {
    status.textContent = `${data.warnings.length} content warning(s) — see console`;
    status.style.display = 'block';
  } else status.style.display = 'none';

  let last = performance.now();
  renderer.setAnimationLoop(now => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    game.frame(dt);
  });
}

boot().catch(err => {
  console.error(err);
  status.textContent = `Failed to start: ${err.message}`;
  status.style.display = 'block';
});
