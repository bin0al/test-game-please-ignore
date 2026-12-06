// Renders every unit model (and every capstone that changes a model), front and back, to
// docs/unit-renders/*.png, using tools/unit-sheet.html in headless Edge or Chrome.
// Run: node tools/render-units.mjs   (plain node; serves the repo itself, no dev server needed)
// Set BROWSER=<path to chrome/edge> if neither is found.
import { createServer } from 'node:http';
import { readFile, readdir, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const run = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs', 'unit-renders');

const browser = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge',
].find(p => p && existsSync(p));
if (!browser) { console.error('No Edge or Chrome found; set BROWSER to its path.'); process.exit(1); }

// A tiny static server for the repo, so the page's relative module imports work.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
let gotList;
const listPosted = new Promise(r => { gotList = r; });
const server = createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/__unit-list') {
    let data = '';
    for await (const chunk of req) data += chunk;
    gotList(JSON.parse(data));
    res.writeHead(204).end();
    return;
  }
  const path = join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!path.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  let body;
  try { body = await readFile(path); } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/tools/unit-sheet.html`;

const profile = join(tmpdir(), `unit-renders-${process.pid}`);
const flags = [`--user-data-dir=${profile}`, '--headless=new', '--use-angle=swiftshader', '--hide-scrollbars', '--virtual-time-budget=20000', '--no-first-run'];
try {
  // The list page posts its keys back to the server above; then wait for that browser to exit so
  // the screenshot runs can use the same profile.
  const listRun = run(browser, [...flags, `--screenshot=${join(profile, 'list.png')}`, `${base}?list`]).catch(() => {});
  const keys = await Promise.race([listPosted, listRun.then(() => {
    throw new Error('The sheet page sent no unit list (open tools/unit-sheet.html in the dev server and check the console).');
  })]);
  await listRun;

  await mkdir(OUT, { recursive: true });
  for (const f of await readdir(OUT)) if (f.endsWith('.png')) await rm(join(OUT, f));
  // Number by unit in roster order; capstones share their unit's number.
  let n = 0;
  for (const key of keys) {
    const [id, cap] = key.split(':');
    if (!cap) n++;
    const file = join(OUT, `${String(n).padStart(2, '0')}-${id}${cap ? '-' + cap : ''}.png`);
    await run(browser, [...flags, '--window-size=1600,1000', `--screenshot=${file}`, `${base}?unit=${encodeURIComponent(key)}`]);
    console.log('rendered', key);
  }
  console.log(`${keys.length} images in docs/unit-renders/`);
} finally {
  server.close();
  server.closeAllConnections();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
}
