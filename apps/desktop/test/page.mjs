/** Opens the built window in a browser, with the security policy it has inside the app. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.join(desktop, '.output/public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };

/** The rules of tauri.conf.json; like Tauri, this allows the inline scripts of index.html by their hash. */
function policy() {
  const { csp } = JSON.parse(fs.readFileSync(path.join(desktop, 'src-tauri/tauri.conf.json'), 'utf8')).app.security;
  const scripts = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const hashes = scripts.map((s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`);
  return csp.replace("script-src 'self'", `script-src 'self' ${hashes.join(' ')}`);
}

/** `check()` throws when anything went wrong on a page: errors, blocked or missing files, requests to other servers. */
export async function openWindow() {
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error('build the window first: pnpm --filter @wp-assistant/desktop generate');
  const problems = [];
  const csp = policy();
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(root, name === '/' ? 'index.html' : name);
    if (!file.startsWith(root) || !fs.existsSync(file)) {
      problems.push(`missing: ${name}`);
      return void res.writeHead(404).end();
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-security-policy': csp }).end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const executablePath = [process.env.CHROMIUM, '/usr/bin/chromium', '/usr/bin/google-chrome'].find((f) => f && fs.existsSync(f));
  const browser = await chromium.launch(executablePath ? { executablePath } : {});

  return {
    problems,
    check() {
      if (problems.length) throw new Error(problems.splice(0).join('\n'));
    },
    /**
     * now: the time that the window sees; it stands still.
     * clock: page.clock.fastForward(ms) lets time pass in the window.
     * invoke(command, args): answers instead of the Rust side of the app; without it the simulated backend does.
     * Events from there: page.evaluate(() => window.sendEvent(payload))
     */
    async page({ scenario = 'ready', route = '/', width = 1040, height = 740, scale = 1, dark = false, now, clock = false, invoke } = {}) {
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: dark ? 'dark' : 'light', locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      if (now) await page.clock.setFixedTime(new Date(now));
      if (clock) await page.clock.install();
      const where = () => `${scenario} ${new URL(page.url()).hash || route} ${width}${dark ? ' dark' : ''}`;
      page.on('request', (r) => { if (!r.url().startsWith(`${base}/`) && !r.url().startsWith('data:')) problems.push(`${where()}: request to ${r.url()}`); });
      page.on('pageerror', (e) => problems.push(`${where()}: ${e.stack ?? e}`));
      page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${where()}: ${m.text()}`); });
      if (invoke) {
        await page.exposeFunction('answerInvoke', invoke);
        await page.addInitScript(() => {
          const listeners = [];
          window.sendEvent = (payload) => listeners.forEach((listener) => listener({ payload }));
          window.__TAURI_INTERNALS__ = { invoke: (command, args) => window.answerInvoke(command, args ?? {}), transformCallback: (listener) => listeners.push(listener) };
        });
      }
      await page.goto(`${base}/?scenario=${scenario}#${route}`);
      return page;
    },
    async close() {
      await browser.close();
      server.closeAllConnections();
      server.close();
    },
  };
}
