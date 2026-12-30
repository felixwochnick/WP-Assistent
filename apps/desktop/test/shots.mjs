/**
 * The pictures of the window for the website, with the simulated service: node test/shots.mjs (needs cwebp).
 * Result: apps/website/public/fenster/<name>-<light|dark>.webp
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openWindow } from './page.mjs';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../website/public/fenster');
fs.mkdirSync(out, { recursive: true });
const win = await openWindow();
for (const [name, route] of [['seiten', '/'], ['verbinden', '/verbinden']]) {
  for (const mode of ['light', 'dark']) {
    const page = await win.page({ route, height: 640, scale: 2, dark: mode === 'dark' });
    await page.waitForFunction(() => document.querySelector('h1') && !document.querySelector('.animate-spin'));
    if (name === 'verbinden') {
      await page.getByLabel('Name').first().fill('Blumenladen am Markt');
      await page.getByLabel('SSH-Server').fill('ssh.example.org');
      await page.getByLabel('Benutzer').fill('web123');
      await page.evaluate(() => document.activeElement.blur());
    }
    const png = path.join(out, `${name}-${mode}.png`);
    await page.screenshot({ path: png });
    execFileSync('cwebp', ['-quiet', '-near_lossless', '60', png, '-o', png.replace(/png$/, 'webp')]);
    fs.rmSync(png);
  }
}
win.check();
await win.close();
