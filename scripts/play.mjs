/**
 * Opens Sarab in its own window on the fast graphics card.
 *
 * Laptops with two graphics chips usually give a browser the slow one, and a
 * page cannot ask for the other. This starts Chrome or Edge with the switch
 * that can, in a separate profile inside this folder, so your own browser and
 * its settings are not touched.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url)), port = 5179, url = `http://localhost:${port}/`;
const up = async () => { try { return /<title>Sarab</.test(await (await fetch(url)).text()); } catch { return false; } };
let server;
if (!(await up())) {
  const { build, preview } = await import('vite'); console.log('Preparing Sarab...');
  await build({ root, logLevel: 'warn' }); server = await preview({ root, preview: { port, strictPort: true }, logLevel: 'warn' });
}
const { env } = process, places = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
const browser = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].flatMap((p) => places.map((d) => join(d, p))).find(existsSync);
if (!browser) { console.log(`No Chrome or Edge found. Sarab is running at ${url}\nPress Ctrl+C to stop.`); }
else {
  const extra = process.argv.slice(2); // for tests
  const p = spawn(browser, [`--app=${url}`, `--user-data-dir=${join(root, '.browser')}`, '--force_high_performance_gpu', '--start-maximized', '--no-first-run', '--no-default-browser-check', ...extra], { stdio: 'ignore' });
  console.log('Sarab is open in its own window. Close that window to stop.'); p.on('exit', async () => { await server?.close(); process.exit(0); });
}
