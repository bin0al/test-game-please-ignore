// Player settings: text size, camera and screen filters. Stored in the save (save.settings) and
// applied to the page, renderer and camera by applySettings().

export const FILTERS = [
  { id: 'none', name: 'Off' },
  { id: 'pixel', name: 'Pixelated' },
  { id: 'crt', name: 'CRT' },
  { id: 'noir', name: 'Noir' },
  { id: 'sepia', name: 'Sepia' },
  { id: 'vivid', name: 'Vivid' },
];

const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => +(from + i * step).toFixed(3));
const pct = v => `${Math.round(v * 100)}%`;

/** Each setting steps through a fixed list of values; `wrap` loops past the ends. */
export const SETTINGS = [
  { key: 'textScale', label: 'Text size', values: [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8], format: pct },
  // Zoom changes how much of the field you can see, so its range stays small.
  { key: 'zoom', label: 'Zoom', values: [0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2], format: pct, note: 'Kept to a small range, since it changes how far you can see.' },
  { key: 'tilt', label: 'Camera tilt', values: range(30, 85, 5), format: v => `${v}°` },
  { key: 'pan', label: 'Camera rotation', values: range(0, 345, 15), format: v => `${v}°`, wrap: true },
  { key: 'filter', label: 'Screen filter', values: FILTERS.map(f => f.id), format: v => FILTERS.find(f => f.id === v)?.name ?? v, wrap: true },
];

export const defaultSettings = data => ({
  textScale: 1, zoom: 1, tilt: data.game.camera.pitchDegrees, pan: 0, filter: 'none', debugUnlocked: false,
});

/** Moves a setting one step; returns the new value. */
export function stepSetting(settings, def, dir) {
  const vals = def.values;
  let i = vals.indexOf(settings[def.key]);
  if (i < 0) i = vals.indexOf(vals.reduce((a, b) => (Math.abs(b - settings[def.key]) < Math.abs(a - settings[def.key]) ? b : a)));
  i = def.wrap ? (i + dir + vals.length) % vals.length : Math.max(0, Math.min(vals.length - 1, i + dir));
  return (settings[def.key] = vals[i]);
}

export function applySettings(g) {
  const s = g.save.settings;
  document.documentElement.style.setProperty('--ui-scale', s.textScale);
  document.body.dataset.filter = s.filter;
  g.pitch = s.tilt * Math.PI / 180;
  g.yaw = s.pan * Math.PI / 180;
  g.zoom = s.zoom;
  g.renderer.setPixelRatio(s.filter === 'pixel' ? 0.25 : Math.min(devicePixelRatio, 2));
  g.resize();
}
