/**
 * The built window with the real service and a real WordPress: what a person clicks, and what an agent can do then.
 * Only the Rust side of the app is replaced (apps/desktop/src-tauri), it passes the calls on just like this.
 * Started by: node dev/wordpress/e2e.mjs window
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { startAgent, startApp } from '../../server/build/e2e/app.js';
import { instance, keyring, nextToWordPress } from '../../server/build/e2e/setup.js';
import { openWindow } from '../test/page.mjs';

const { site: direct, dockerHost: host } = instance;
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** The app with its window; `picked` is what the person chooses in the dialogs of the system. */
async function start(t) {
  const app = await startApp(t);
  const win = await openWindow();
  t.after(() => win.close());
  const picked = {};
  const opened = [];
  const commands = {
    'plugin:event|listen': () => 1,
    'server_status': () => ({ state: 'running', url: null, code: null, message: null }),
    'app_info': () => ({ version: '0.0.0', log_dir: null, tray: true }),
    'open_external': ({ url }) => void opened.push(url),
    'pick_folder': () => picked.folder ?? null,
    'pick_key': () => picked.key ?? null,
    'api': ({ action, input }) => app.ask(action, input),
  };
  const page = await win.page({ invoke: async (command, args) => (await commands[command](args)) ?? null });
  page.setDefaultTimeout(30_000); // real logins and backups
  return { ...app, win, page, picked, opened, main: page.getByRole('main'), click: (name) => page.getByRole('button', { name, exact: true }).click(), see: (text) => page.getByText(text).first().waitFor() };
}

test('a live site: connected, looked at, changed by an agent and put back, all in the window', async (t) => {
  const { win, page, main, picked, opened, home, click, see } = await start(t);
  const name = `Kundenseite ${crypto.randomBytes(3).toString('hex')}`;
  const id = name.toLowerCase().replace(' ', '-');
  t.after(() => keyring.delete(id));
  const goTo = (area) => page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: area }).click();

  // connect: first a wrong password
  await main.getByRole('link', { name: 'Seite verbinden' }).first().click();
  await page.getByLabel('Name').first().fill(name);
  await page.getByLabel('SSH-Server').fill(direct.host);
  await page.getByLabel('Port').fill(String(direct.port));
  await page.getByLabel('Benutzer').fill(direct.user);
  const password = page.getByRole('textbox', { name: 'Passwort' });
  await password.fill('falsch');
  await click('Weiter');
  await click('Ja, das ist mein Server');
  await see(/Passwort abgelehnt/);
  await password.fill(direct.password);
  await click('Weiter');
  await click('Ja, das ist mein Server');
  assert.equal(await page.getByRole('radio', { name: instance.wpPath }).isChecked(), true);
  await page.getByRole('radio', { name: 'Live' }).click();
  await click('Seite verbinden');
  await main.getByRole('heading', { name, level: 1 }).waitFor();
  assert.equal(await keyring.get(id), direct.password);
  await main.locator('dd').filter({ hasText: /^\d+\.\d/ }).waitFor();
  await see('Noch hat kein Agent hier etwas gelesen oder geändert.');
  await page.getByRole('tab', { name: 'Plugins und Themes' }).click();
  await main.getByRole('columnheader', { name: 'Plugins' }).waitFor();
  await see('Akismet');
  await main.getByRole('button', { name: /im Browser öffnen$/ }).click();
  assert.deepEqual(opened, [instance.url]);

  // a folder with a picture
  picked.folder = path.join(home, 'Bilder');
  fs.mkdirSync(picked.folder);
  fs.writeFileSync(path.join(picked.folder, 'Sommerfest.png'), PICTURE);
  await goTo('Medien');
  await click('Ordner freigeben');
  await see('1 Datei, zuletzt Sommerfest.png');

  // An agent: only the settings of the test are changed
  const config = path.join(process.env.HOME, '.config/Claude/claude_desktop_config.json');
  assert.ok(config.startsWith(process.env.WPA_SESSION));
  fs.mkdirSync(path.dirname(config), { recursive: true });
  await goTo('Agenten');
  await click('Claude Desktop verbinden');
  await see('Beende Claude Desktop ganz und starte es neu.');
  const agent = await startAgent(t, fs.readFileSync(config, 'utf8'));
  assert.match(await agent.call('list_sites', {}), new RegExp(id));
  const option = `wpa_${crypto.randomBytes(4).toString('hex')}`;
  const change = { site: id, args: ['option', 'update', option, '1'] };
  const refused = await agent.ask('wp_write', change);
  assert.ok(!refused.ok && /read-only/.test(refused.text), refused.text);

  // the person allows it
  await goTo('Seiten');
  await main.getByRole('link', { name }).click();
  await page.getByRole('radio', { name: 'Änderungen erlaubt' }).click({ force: true });
  await click('Änderungen erlauben');
  await see('Agenten dürfen diese Live-Seite ändern. Vor jeder Änderung wird die Datenbank gesichert.');
  assert.match(await agent.call('wp_write', change), /Exit code: 0/);
  const media = JSON.parse(await agent.call('upload_media', { site: id, file: path.join(picked.folder, 'Sommerfest.png') }));
  assert.equal((await fetch(media.url)).status, 200);

  await goTo('Protokoll');
  const entries = main.locator('ol > li');
  await entries.filter({ hasText: 'Datei hochladen' }).waitFor();
  const wanted = [['Datei hochladen', 'Gesichert, ausgeführt'], ['Einstellung ändern', 'Gesichert, ausgeführt'], ['Einstellung ändern', 'Abgelehnt']];
  assert.equal(await entries.count(), wanted.length);
  for (const [i, words] of wanted.entries()) for (const w of [...words, name, 'Claude Desktop']) await entries.nth(i).getByText(w, { exact: true }).waitFor();
  await see('Diese Seite steht auf „Nur lesen“.');

  // back to the state before both changes
  await goTo('Seiten');
  await main.getByRole('row', { name }).getByText('Claude Desktop').waitFor();
  await main.getByRole('link', { name }).click();
  await main.getByRole('button', { name: /^Stand davor: Einstellung ändern/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zurückspielen' }).click();
  await see('Die Sicherung ist zurückgespielt');
  await page.getByRole('tab', { name: 'Sicherungen' }).click();
  const backups = main.getByRole('button', { name: /^Sicherung von .* zurückspielen$/ });
  await backups.nth(2).waitFor();
  assert.equal(await backups.count(), 3, 'before both changes and before putting back');
  assert.match((await agent.ask('wp_read', { site: id, args: ['option', 'get', option] })).text, /Exit code: 1/, 'the change is undone');

  await page.getByRole('tab', { name: 'Verbindung' }).click();
  await see(`${direct.user}@${direct.host}, Port ${direct.port}`);
  await click('Seite trennen');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').click();
  await dialog.getByRole('button', { name: 'Seite trennen' }).click();
  await see(`„${name}“ ist getrennt`);
  assert.equal(await keyring.get(id), null);
  assert.deepEqual(fs.readdirSync(path.join(home, 'data/backups')).filter((d) => d === id), []);
  win.check();
});

test('a test site in a container, with a key', async (t) => {
  const { win, page, main, picked, click, see } = await start(t);
  picked.key = host.keyFile;
  await main.getByRole('link', { name: 'Seite verbinden' }).first().click();
  await page.getByLabel('Name').first().fill('Testseite im Container');
  await page.getByLabel('SSH-Server').fill(host.host);
  await page.getByLabel('Port').fill(String(host.port));
  await page.getByLabel('Benutzer').fill(host.user);
  await page.getByRole('radio', { name: 'SSH-Schlüssel' }).click();
  await click('Auswählen');
  await click('Weiter');
  await click('Ja, das ist mein Server');
  await page.getByRole('radio', { name: host.container }).click();
  await page.getByRole('radio', { name: 'Test' }).click();
  await click('Seite verbinden');
  await main.getByRole('heading', { name: 'Testseite im Container', level: 1 }).waitFor();
  assert.equal(await page.getByRole('radio', { name: 'Änderungen erlaubt' }).isChecked(), true);
  const version = nextToWordPress('wp', '--path=/var/www/html', '--allow-root', 'core', 'version').trim();
  await main.locator('dd').filter({ hasText: version }).waitFor();
  win.check();
});
