/**
 * The installed app (deb) in its real window, and the AppImage. Everything is real here: Rust, WebKitGTK with the security
 * policy of the app, the service as one executable, keyring, SSH and WordPress.
 * Started by dev/desktop/test.sh. WPA_APPIMAGE: the AppImage. WPA_SHOTS: a folder for screenshots.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { startAgent } from '../../server/build/e2e/app.js';
import { instance, keyring } from '../../server/build/e2e/setup.js';
import { resolvePaths } from '../../server/build/src/paths.js';
import { findService } from '../../server/build/src/service.js';
import { startApp } from './webdriver.mjs';

const APP = '/usr/bin/wp-assistant-app';
const { HOME, WPA_SESSION, WPA_SHOTS, WPA_APPIMAGE } = process.env;
assert.ok(HOME.startsWith(WPA_SESSION), 'never the settings of the person who runs this');
const claudeConfig = path.join(HOME, '.config/Claude/claude_desktop_config.json');
const autostart = path.join(HOME, '.config/autostart/wp-assistant.desktop');
fs.mkdirSync(path.dirname(claudeConfig), { recursive: true });

async function becomes(read, wanted, seconds = 20) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    if (wanted(await read())) return;
  }
  assert.fail(`still: ${await read()}`);
}
const service = () => findService(resolvePaths());
const gone = () => becomes(service, (s) => s === null);

test('the installed app: connect a site with a password, connect an agent, quit', async (t) => {
  const app = await startApp(APP);
  t.after(() => app.stop());
  const shot = (name) => WPA_SHOTS && app.screenshot(path.join(WPA_SHOTS, `${name}.png`));
  await app.see('Bereit');
  await app.see('Noch ist keine Seite verbunden');
  await shot('fresh');

  // Fonts, colours and styles in attributes get through the security policy
  assert.equal(await app.js(() => [...document.fonts].filter((f) => f.status === 'error').length), 0);
  assert.ok(await app.js(() => [...document.fonts].some((f) => f.status === 'loaded' && f.family.includes('Instrument Sans'))));
  assert.notEqual(await app.js(() => getComputedStyle(document.querySelector('aside')).backgroundColor), 'rgba(0, 0, 0, 0)');

  const { site } = instance;
  await app.click('Seite verbinden');
  await app.type('Name', 'Meine Kundenseite');
  await app.type('SSH-Server', site.host);
  await app.type('Port', String(site.port));
  await app.type('Benutzer', site.user);
  await app.type('Passwort', site.password);
  await shot('connect');
  await app.click('Weiter');
  await app.see('So weist sich');
  await app.click('Ja, das ist mein Server');
  await app.see(instance.wpPath);
  await app.click('Live');
  await shot('kind');
  await app.click('Seite verbinden');
  await app.see('Agenten dürfen diese Seite ansehen.');
  await app.click('Plugins und Themes');
  await app.see('Akismet');
  await shot('site');
  assert.equal(await keyring.get('meine-kundenseite'), site.password);
  await app.click('Seiten');
  await app.see('Nur lesen');
  await shot('sites');

  await app.click('Agenten');
  await app.click('Claude Desktop verbinden');
  await app.see('Beende Claude Desktop ganz und starte es neu.');
  await shot('agents');
  const agent = await startAgent(t, fs.readFileSync(claudeConfig, 'utf8'));
  assert.deepEqual([agent.entry.command, agent.entry.args], [APP, ['mcp-stdio']]);
  assert.match(await agent.call('wp_read', { site: 'meine-kundenseite', args: ['option', 'get', 'blogname'] }), /WP-Assistent Test/);
  await app.click('Protokoll');
  await app.see('wp option get blogname');

  await app.click('Einstellungen');
  await app.click('Beim Anmelden am Computer starten');
  await becomes(() => fs.existsSync(autostart), Boolean);
  assert.match(fs.readFileSync(autostart, 'utf8'), /^Exec=\/usr\/bin\/wp-assistant-app --background$/m);
  await shot('settings');
  const inApp = await service();
  // The window is gone before the driver can answer.
  await app.click('WP-Assistent beenden').catch(() => {});
  await becomes(service, (s) => s?.pid !== inApp.pid);
  // The agent goes on without the app and starts the service itself
  assert.match(await agent.call('list_sites', {}), /Meine Kundenseite/);
  assert.notEqual((await service()).pid, inApp.pid);
  await agent.client.close();
  process.kill((await service()).pid);
  await gone();
  await keyring.delete('meine-kundenseite');
});

test('the AppImage starts in the background, and an agent reaches it through the file itself', { skip: WPA_APPIMAGE ? false : 'WPA_APPIMAGE is not set' }, async (t) => {
  const env = { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1' }; // there is no FUSE in containers
  fs.rmSync(claudeConfig, { force: true });
  // Unpacked, the app is a child of the file: both are ended together, as at the end of a session.
  const app = spawn(WPA_APPIMAGE, ['--background'], { env, detached: true, stdio: ['ignore', 'inherit', 'inherit'] });
  const ended = once(app, 'exit');
  const end = () => app.exitCode ?? app.signalCode ?? process.kill(-app.pid);
  t.after(end);
  await becomes(service, Boolean);
  // left over from the first test: the entry follows the program
  assert.ok(fs.readFileSync(autostart, 'utf8').includes(`Exec=${WPA_APPIMAGE} --background`), fs.readFileSync(autostart, 'utf8'));
  process.env.APPIMAGE_EXTRACT_AND_RUN = '1';
  const entry = { command: WPA_APPIMAGE, args: ['mcp-stdio'], env: { APPIMAGE_EXTRACT_AND_RUN: '1' } };
  const agent = await startAgent(t, JSON.stringify({ mcpServers: { 'wp-assistant': entry } }));
  assert.match(await agent.call('list_sites', {}), /Meine Kundenseite/);
  await agent.client.close();
  const { pid } = await service();
  end();
  await ended;
  await becomes(service, (s) => s?.pid !== pid);
});
