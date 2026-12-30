/** The window with a simulated service (app/utils/mock-backend.ts), in a browser and with the security policy of the app. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, afterEach, before, describe, test } from 'node:test';
import { openWindow } from './page.mjs';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
let win;
before(async () => { win = await openWindow(); });
after(() => win?.close());

const heading = (page, name) => page.getByRole('heading', { name, level: 1, exact: true }).waitFor();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const see = (page, text) => page.getByText(text).first().waitFor();

/** Waits until `read` gives the expected value. */
async function becomes(read, expected, message) {
  let value;
  for (const end = Date.now() + 5000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
    value = await read();
    if (value === expected) return;
  }
  assert.equal(value, expected, message);
}

/** Nothing is spinning any more. */
const settled = (page) => page.waitForFunction(() => !document.querySelector('.animate-spin'));

/** Accessibility and layout of what is shown right now. */
async function inspect(page, where) {
  const wide = await page.evaluate(() => [document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth));
  assert.deepEqual(wide, [0, 0], `${where}: scrolls sideways`);
  // evaluate() is not subject to the policy of the page, a script element would be
  await page.evaluate(axe);
  const found = await page.evaluate(async () => (await globalThis.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`));
  assert.deepEqual(found, [], where);
}

describe('every page', { concurrency: 4 }, () => {
  const PAGES = {
    '/': 'Seiten', '/verbinden': 'Seite verbinden', '/seiten/hotel': 'Hotel Seeblick', '/seiten/blumenladen?bereich=erweiterungen': 'Blumenladen am Markt', '/seiten/verein?bereich=sicherungen': 'Turnverein Nord',
    '/seiten/relaunch?bereich=verbindung': 'Relaunch Seeblick', '/seiten/praxis': 'Praxis Lindner', '/seiten/weg': 'Seite', '/medien': 'Medien', '/agenten': 'Agenten', '/protokoll': 'Protokoll', '/einstellungen': 'Einstellungen',
  };
  for (const [route, title] of Object.entries(PAGES)) {
    test(`${route} is readable for everyone, light and dark, wide and narrow`, async () => {
      for (const [width, dark] of [[1200, false], [760, true]]) {
        const page = await win.page({ route, width, height: width === 760 ? 540 : 780, dark });
        await heading(page, title);
        await settled(page);
        await inspect(page, `${route} ${width}`);
        await page.context().close();
      }
    });
  }

  const STATES = [
    ['fresh', '/', 'Noch ist keine Seite verbunden'], ['fresh', '/medien', 'Noch ist kein Ordner freigegeben'], ['fresh', '/protokoll', 'Hier steht später jeder Befehl'],
    ['no-ai', '/agenten', 'Keiner der unterstützten Agenten.'], ['moved', '/agenten', 'Verbunden mit WP-Assistent an einem anderen Ort'], ['no-tray', '/einstellungen', 'beim Schließen nur verkleinert'], ['background', '/einstellungen', 'vor diesem Fenster gestartet'],
    ['error', '/', 'Der Dienst wurde unerwartet beendet (Code 1).'], ['error', '/einstellungen', 'Technisches Protokoll öffnen'], ['starting', '/', 'WP-Assistent startet …'],
  ];
  for (const [scenario, route, text] of STATES) {
    test(`${scenario} ${route}: ${text}`, async () => {
      const page = await win.page({ scenario, route });
      await see(page, text);
      await inspect(page, `${scenario} ${route}`);
      await page.context().close();
    });
  }
});

describe('using it', { concurrency: 4 }, () => {
  async function connect(page, { name = 'Neue Seite', host = 'ssh.example.org', password = 'geheim' } = {}) {
    await page.getByLabel('Name', { exact: false }).first().fill(name);
    await page.getByLabel('SSH-Server').fill(host);
    await page.getByLabel('Benutzer').fill('web123');
    if (password) await page.getByRole('textbox', { name: 'Passwort' }).fill(password);
    await button(page, 'Weiter').click();
  }

  test('connects a live site with a password; it starts read-only', async () => {
    const page = await win.page({ route: '/verbinden' });
    await connect(page);
    await see(page, 'So weist sich ssh.example.org aus');
    await inspect(page, 'fingerprint');
    await button(page, 'Ja, das ist mein Server').click();
    await page.getByRole('radio', { name: '/homepages/12/htdocs/neu' }).click();
    assert.equal(await button(page, 'Seite verbinden').isDisabled(), true, 'nothing is chosen for the person');
    await page.getByRole('radio', { name: 'Live' }).click();
    await inspect(page, 'choose WordPress');
    await button(page, 'Seite verbinden').click();
    await heading(page, 'Neue Seite');
    assert.equal(await page.getByRole('radio', { name: 'Nur lesen' }).isChecked(), true);
    await page.context().close();
  });

  test('a wrong password and an unreachable server lead back to the form, with the reason', async () => {
    const page = await win.page({ route: '/verbinden' });
    await connect(page, { password: 'falsch' });
    await button(page, 'Ja, das ist mein Server').click();
    await see(page, 'Der Server hat das Passwort abgelehnt.');
    assert.equal(await page.getByLabel('SSH-Server').inputValue(), 'ssh.example.org', 'nothing has to be typed again');
    await inspect(page, 'refused');
    await page.getByLabel('SSH-Server').fill('aus.example.org');
    await button(page, 'Weiter').click();
    await see(page, 'aus.example.org ist nicht erreichbar');
    await page.context().close();
  });

  test('finds WordPress in a container', async () => {
    const page = await win.page({ route: '/verbinden' });
    await page.getByRole('radio', { name: 'SSH-Schlüssel' }).click();
    await button(page, 'Auswählen').click();
    await becomes(() => page.getByLabel('Schlüsseldatei').inputValue(), '/home/eva/.ssh/id_ed25519');
    await connect(page, { host: 'docker.example.org', password: '' });
    await button(page, 'Ja, das ist mein Server').click();
    await page.getByRole('radio', { name: 'mariadb' }).click();
    await see(page, 'WordPress wurde nicht gefunden.');
    await page.getByRole('radio', { name: 'wordpress' }).click();
    await page.getByRole('radio', { name: 'Test' }).click();
    assert.equal(await page.getByRole('radio', { name: '/var/www/html' }).isChecked(), true, 'the only one is chosen');
    await button(page, 'Seite verbinden').click();
    await heading(page, 'Neue Seite');
    assert.equal(await page.getByRole('radio', { name: 'Änderungen erlaubt' }).isChecked(), true);
    await page.context().close();
  });

  test('WordPress directly on the server and in a container: the person chooses', async () => {
    const page = await win.page({ route: '/verbinden' });
    await connect(page, { host: 'beides.example.org' });
    await button(page, 'Ja, das ist mein Server').click();
    const [direct, inside] = [page.getByRole('radio', { name: 'Direkt auf dem Server' }), page.getByRole('radio', { name: 'Im Container wordpress' })];
    await direct.waitFor();
    assert.equal(await direct.isChecked(), true);
    const folder = (name) => page.getByRole('radio', { name, exact: true });
    await becomes(() => folder('/var/www/alt').isChecked(), true);
    await inspect(page, 'where');
    await inside.click();
    await becomes(() => folder('/var/www/html').isChecked().catch(() => false), true);
    await direct.click();
    await becomes(() => folder('/var/www/alt').isChecked().catch(() => false), true);
    await inside.click();
    await page.getByRole('radio', { name: 'Test' }).click();
    await button(page, 'Seite verbinden').click();
    await heading(page, 'Neue Seite');
    await page.getByRole('tab', { name: 'Verbindung' }).click();
    await see(page, '/var/www/html');
    await page.context().close();
  });

  test('asks for the folder when WordPress is not found', async () => {
    const page = await win.page({ route: '/verbinden' });
    await connect(page, { host: 'leer.example.org' });
    await button(page, 'Ja, das ist mein Server').click();
    await page.getByLabel('Ordner auf dem Server').fill('/srv/www');
    await page.getByRole('radio', { name: 'Test' }).click();
    await button(page, 'Seite verbinden').click();
    await heading(page, 'Neue Seite');
    await page.context().close();
  });

  test('changes on a live site are allowed only after a question, and forbidden at once', async () => {
    const page = await win.page({ route: '/seiten/blumenladen' });
    const read = page.getByRole('radio', { name: 'Nur lesen' });
    const write = page.getByRole('radio', { name: 'Änderungen erlaubt' });
    await write.click({ force: true });
    await page.getByRole('dialog', { name: 'Änderungen erlauben?' }).waitFor();
    await inspect(page, 'question');
    await button(page, 'Abbrechen').click();
    assert.equal(await read.isChecked(), true, 'cancelled: nothing changes');
    await write.click({ force: true });
    await button(page, 'Änderungen erlauben').click();
    await see(page, 'Agenten dürfen diese Live-Seite ändern.');
    assert.equal(await write.isChecked(), true);
    await read.click({ force: true });
    await see(page, 'Agenten dürfen diese Seite ansehen.');
    assert.equal(await read.isChecked(), true);
    await page.context().close();
  });

  test('the access can be changed with the keyboard', async () => {
    const page = await win.page({ route: '/seiten/verein' });
    await see(page, 'Agenten dürfen diese Live-Seite ändern.');
    await page.getByRole('radio', { name: 'Änderungen erlaubt' }).focus();
    await page.keyboard.press('ArrowLeft');
    await see(page, 'Agenten dürfen diese Seite ansehen.');
    await page.context().close();
  });

  test('puts a backup back', async () => {
    const page = await win.page({ route: '/seiten/verein?bereich=sicherungen' });
    const rows = page.getByRole('button', { name: /^Sicherung von .* zurückspielen$/ });
    await rows.first().waitFor();
    assert.equal(await rows.count(), 4);
    await rows.nth(2).click();
    await page.getByRole('dialog', { name: 'Sicherung zurückspielen?' }).waitFor();
    await button(page, 'Zurückspielen').click();
    await see(page, 'Die Sicherung ist zurückgespielt');
    await becomes(() => rows.count(), 5, 'the state before is a backup as well');
    await page.context().close();
  });

  test('a live site becomes a test site after a question', async () => {
    const page = await win.page({ route: '/seiten/verein?bereich=verbindung' });
    await button(page, 'Als Test einordnen').click();
    const dialog = page.getByRole('dialog', { name: 'Als Test einordnen?' });
    await see(page, 'Vor Änderungen gibt es dann keine Sicherung mehr.');
    await dialog.getByRole('button', { name: 'Einordnung ändern' }).click();
    await button(page, 'Als Live einordnen').waitFor();
    await dialog.waitFor({ state: 'detached' });
    await page.context().close();
  });

  test('disconnects a site', async () => {
    const page = await win.page({ route: '/seiten/praxis?bereich=verbindung' });
    await button(page, 'Seite trennen').click();
    const dialog = page.getByRole('dialog', { name: '„Praxis Lindner“ trennen?' });
    await dialog.getByRole('checkbox', { name: 'Auch die Sicherungen' }).click();
    await dialog.getByRole('button', { name: 'Seite trennen' }).click();
    await heading(page, 'Seiten');
    await see(page, '„Praxis Lindner“ ist getrennt');
    assert.equal(await page.getByRole('main').getByRole('link', { name: 'Praxis Lindner' }).count(), 0);
    await page.context().close();
  });

  test('a site that cannot be reached is asked once, not again and again', async () => {
    const page = await win.page();
    await see(page, 'Nicht erreichbar');
    await page.getByRole('main').getByRole('link', { name: 'Praxis Lindner' }).click();
    await see(page, 'WP-Assistent kommt gerade nicht auf diese Seite');
    await page.getByRole('tab', { name: 'Plugins und Themes' }).click();
    await see(page, 'Zu sehen, sobald die Verbindung wieder klappt.');
    assert.equal(await page.locator('.animate-spin').count(), 0, 'no new try without a click');
    await button(page, 'Neu prüfen').click();
    await page.locator('.animate-spin').first().waitFor();
    await see(page, 'WP-Assistent kommt gerade nicht auf diese Seite');
    await page.context().close();
  });

  test('approves a folder and takes it back', async () => {
    const page = await win.page({ scenario: 'fresh', route: '/medien' });
    await button(page, 'Ordner freigeben').click();
    await see(page, '/home/eva/Bilder/Verein');
    await button(page, 'Freigabe beenden').click();
    await see(page, 'Noch ist kein Ordner freigegeben.');
    await page.context().close();
  });

  test('connects an agent and says what to do next', async () => {
    const page = await win.page({ scenario: 'fresh', route: '/agenten' });
    await see(page, 'Kein Agent verbunden');
    await button(page, 'Claude Desktop verbinden').click();
    await see(page, 'Beende Claude Desktop ganz und starte es neu.');
    await see(page, '1 Agent verbunden');
    await see(page, 'Zum Testen');
    await inspect(page, 'connected');
    await button(page, 'Claude Desktop trennen').click();
    await see(page, 'Claude Desktop ist getrennt');
    await see(page, 'Eine laufende Sitzung behält den Zugriff, bis du sie beendest.');
    await see(page, 'Kein Agent verbunden');
    await page.context().close();
  });

  test('an entry that leads somewhere else can be renewed or replaced, a file that is not understood is left alone', async () => {
    const page = await win.page({ scenario: 'moved', route: '/agenten' });
    await button(page, 'Claude Code erneuern').click();
    await button(page, 'Claude Code trennen').waitFor();
    await see(page, 'ist schon ein anderes Programm eingetragen: npx some-other-server');
    await button(page, 'Cursor ersetzen').click();
    await button(page, 'Cursor trennen').waitFor();
    await see(page, 'settings.json ist nicht lesbar');
    assert.equal(await page.getByRole('button', { name: /^Zed/ }).count(), 0);
    await page.context().close();
  });

  test('an agent whose entry starts an older version is named on the first page', async () => {
    const page = await win.page({ scenario: 'moved' });
    await see(page, 'Claude Code: Der Eintrag führt zu WP-Assistent an einem anderen Ort.');
    assert.equal(await page.getByText('Noch kennt kein Agent').count(), 0);
    await page.getByRole('link', { name: 'Verbindung erneuern' }).click();
    await button(page, 'Claude Code erneuern').waitFor();
    await page.context().close();
  });

  test('copies the entry for any other agent', async () => {
    const page = await win.page({ route: '/agenten' });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await button(page, 'Eintrag kopieren').click();
    await button(page, 'Kopiert').waitFor();
    assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), { mcpServers: { 'wp-assistant': { command: 'wp-assistant', args: ['mcp-stdio'] } } });
    await page.context().close();
  });

  test('finds sites by name and address, and narrows them down', async () => {
    const page = await win.page();
    await settled(page);
    const rows = page.getByRole('main').getByRole('row');
    const names = async () => (await rows.getByRole('link').allTextContents()).map((n) => n.trim()).join(', ');
    await becomes(names, 'Bäckerei Sommer, Blumenladen am Markt, Hotel Seeblick, Kanzlei Weber, Praxis Lindner, Relaunch Seeblick, Theme-Werkstatt, Turnverein Nord, Weingut Hahn');
    await button(page, 'Mit Updates 5').click();
    await becomes(names, 'Blumenladen am Markt, Hotel Seeblick, Kanzlei Weber, Theme-Werkstatt, Turnverein Nord');
    await button(page, 'Änderungen erlaubt 4').click();
    await becomes(names, 'Hotel Seeblick, Relaunch Seeblick, Theme-Werkstatt, Turnverein Nord');
    await page.getByRole('searchbox', { name: 'Seiten durchsuchen' }).fill('SEEBLICK .example');
    await becomes(names, 'Hotel Seeblick');
    await page.getByRole('searchbox').fill('gibt es nicht');
    await see(page, 'Keine Seite passt dazu.');
    await inspect(page, 'nothing found');
    await button(page, 'Alle anzeigen').click();
    await becomes(() => rows.count(), 10);
    // Text that is marked somewhere else does not hold up the click: most of the window cannot be marked, so it stays
    await page.evaluate(() => {
      const text = document.querySelector('main section h2');
      text.style.userSelect = 'text';
      getSelection().selectAllChildren(text);
    });
    await rows.nth(1).getByText('Aktuell').click();
    await heading(page, 'Bäckerei Sommer');
    await page.context().close();
  });

  test('the history of a site offers the state before a change as long as there is its backup', async () => {
    const page = await win.page({ route: '/seiten/hotel' });
    const entries = page.getByRole('main').locator('ol > li');
    await becomes(() => entries.count(), 5);
    await page.getByRole('checkbox', { name: 'Nur Änderungen' }).click();
    await becomes(() => entries.count(), 4);
    const back = page.getByRole('button', { name: /^Stand davor/ });
    assert.equal(await back.count(), 3, 'the backup of the oldest change is gone');
    await back.first().click();
    const dialog = page.getByRole('dialog', { name: 'Sicherung zurückspielen?' });
    await inspect(page, 'restore');
    await dialog.getByRole('button', { name: 'Zurückspielen' }).click();
    await see(page, 'Die Sicherung ist zurückgespielt');
    await becomes(() => entries.count(), 5, 'that is in the history as well');
    await page.context().close();
  });

  test('the log can be narrowed down', async () => {
    const page = await win.page({ route: '/protokoll' });
    const entries = page.getByRole('main').locator('ol > li');
    await entries.first().waitFor();
    assert.equal(await entries.count(), 15);
    await see(page, 'Diese Seite steht auf „Nur lesen“.');
    await page.getByRole('checkbox', { name: 'Nur Änderungen' }).click();
    await becomes(() => entries.count(), 9);
    await page.getByRole('combobox', { name: 'Seite' }).click();
    await page.getByRole('option', { name: 'Turnverein Nord' }).click();
    await becomes(() => entries.count(), 2);
    await page.getByRole('combobox', { name: 'Seite' }).click();
    await page.getByRole('option', { name: 'Weingut Hahn' }).click();
    await see(page, 'Dazu gibt es keine Einträge.');
    await page.getByRole('checkbox', { name: 'Nur Änderungen' }).click();
    await becomes(() => entries.count(), 1);
    await page.context().close();
  });

  test('settings are saved at once', async () => {
    const page = await win.page({ route: '/einstellungen' });
    const start = page.getByRole('switch', { name: 'Beim Anmelden' });
    assert.equal(await start.isChecked(), true);
    await start.click();
    await page.waitForFunction(() => document.querySelector('[role=switch]').getAttribute('aria-checked') === 'false');
    await page.getByRole('spinbutton').press('ArrowUp');
    await page.getByRole('link', { name: 'Seiten' }).first().click();
    await page.getByRole('main').getByRole('link', { name: 'Turnverein Nord' }).click();
    await page.getByRole('tab', { name: 'Sicherungen' }).click();
    await see(page, 'Die letzten 11 bleiben.');
    await page.context().close();
  });

  test('starts the service again after an error', async () => {
    const page = await win.page({ scenario: 'error' });
    await button(page, 'Neu starten').click();
    await page.getByRole('main').getByRole('link', { name: 'Hotel Seeblick' }).waitFor();
    await becomes(() => page.getByRole('status').first().textContent(), 'Bereit');
    await page.context().close();
  });
});

describe('when something goes wrong or takes long', { concurrency: 4 }, () => {
  const siteOf = (id) => ({ id, name: `Seite ${id}`, kind: 'live', access: 'read', ssh: { host: 'ssh.example.org', user: 'web', auth: 'password' }, wp: { path: '/srv/www', command: ['wp'] } });
  const CHECK = { version: '7.2', wpCli: '2.13.0', url: 'https://example.org', title: 'x', updates: { core: 0, plugins: 0, themes: 0 } };
  const refused = () => { throw Object.assign(new Error('Der Server hat das Passwort abgelehnt.'), { problem: 'login' }); };
  const STATUS = { state: 'running', url: null, code: null, message: null };

  /** A window whose service answers as the test says; `asked()` counts the requests. */
  async function served({ route = '/', sites = ['a'], status = () => STATUS, ...answers } = {}, size = {}) {
    const requests = [];
    const api = {
      'state': () => ({ version: '0.0.0', sites: sites.map(siteOf), mediaFolders: [], keepBackups: 10, autostart: false, service: { running: true, background: false }, folders: { config: '/c', backups: '/b' } }),
      'clients': () => ({ clients: [], stdio: ['/app', 'mcp-stdio'], entry: '{}' }), 'overview': () => ({ sites: {}, recent: [] }), 'folders': () => [], 'backups': () => [], 'journal': () => [],
      'site-check': () => CHECK, 'site-extensions': () => ({ plugins: [], themes: [] }), 'site-password': () => {}, ...answers,
    };
    const commands = { 'plugin:event|listen': () => 1, 'server_status': () => status(opened), 'app_info': () => ({ version: '0.0.0', log_dir: null, tray: true }) };
    const opened = win.page({
      route,
      ...size,
      invoke: async (command, { action, input }) => {
        if (command !== 'api') return commands[command]();
        requests.push(input?.site ? `${action} ${input.site}` : action);
        try {
          return { ok: true, value: (await api[action](input)) ?? null };
        } catch (err) {
          return { ok: false, error: err.message, ...(err.problem ? { problem: err.problem } : {}) };
        }
      },
    });
    return { page: await opened, asked: (name) => requests.filter((r) => r === name).length };
  }
  const goTo = (page, area) => page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: area }).click();
  const DOWN = 'WP-Assistent kommt gerade nicht auf diese Seite';

  test('a password that has stopped working is one failed login, however often the page is opened', async () => {
    const { page, asked } = await served({ route: '/seiten/a?bereich=erweiterungen', 'site-extensions': refused });
    await see(page, DOWN);
    for (let i = 0; i < 2; i++) {
      await goTo(page, 'Medien');
      await heading(page, 'Medien');
      await goTo(page, 'Seiten');
      await page.getByRole('main').getByRole('link', { name: 'Seite a' }).click();
      await see(page, DOWN);
      await page.getByRole('tab', { name: 'Plugins und Themes' }).click();
      await see(page, 'Zu sehen, sobald die Verbindung wieder klappt.');
    }
    assert.deepEqual([asked('site-check a'), asked('site-extensions a')], [1, 1]);
    await button(page, 'Passwort ändern').click();
    await page.getByRole('dialog', { name: 'Passwort ändern' }).waitFor();
    await page.context().close();
  });

  test('a new password is tried after the check that is running, and nothing else at the same time', async () => {
    const [first, second] = [Promise.withResolvers(), Promise.withResolvers()];
    const checks = [() => first.promise.then(refused), () => second.promise.then(() => CHECK)];
    const { page, asked } = await served({ route: '/seiten/a?bereich=verbindung', 'site-check': () => checks.shift()() });
    await button(page, 'Passwort ändern').click();
    await page.getByLabel('Neues Passwort').fill('neu');
    await button(page, 'Speichern').click();
    await see(page, 'Das Passwort liegt im Schlüsselbund');
    assert.equal(asked('site-check a'), 1);
    first.resolve();
    await becomes(() => asked('site-check a'), 2, 'checked again with the new password');
    await page.getByRole('tab', { name: 'Plugins und Themes' }).click();
    assert.equal(asked('site-extensions a'), 0);
    second.resolve();
    await becomes(() => asked('site-extensions a'), 1);
    await page.getByText('7.2', { exact: true }).waitFor();
    await page.context().close();
  });

  test('a new password is tried once, also when the check before it goes well', async () => {
    const first = Promise.withResolvers();
    const checks = [() => first.promise.then(() => CHECK), refused];
    const { page, asked } = await served({ route: '/seiten/a?bereich=verbindung', 'site-check': () => checks.shift()(), 'site-extensions': refused });
    await button(page, 'Passwort ändern').click();
    await page.getByLabel('Neues Passwort').fill('falsch');
    await button(page, 'Speichern').click();
    await see(page, 'Das Passwort liegt im Schlüsselbund');
    await page.getByRole('tab', { name: 'Plugins und Themes' }).click();
    await see(page, 'Wird geladen …');
    first.resolve();
    await see(page, DOWN);
    assert.deepEqual([asked('site-check a'), asked('site-extensions a')], [2, 0]);
    await page.context().close();
  });

  test('an old list that fails late does not overrule a newer check', async () => {
    const late = Promise.withResolvers();
    const lists = [() => late.promise.then(refused), () => ({ plugins: [{ name: 'x', title: 'Neues Plugin', version: '1', status: 'active' }], themes: [] })];
    const { page, asked } = await served({ route: '/seiten/a?bereich=erweiterungen', 'site-extensions': () => lists.shift()() });
    await becomes(() => asked('site-extensions a'), 1);
    await button(page, 'Neu prüfen').click();
    await see(page, 'Neues Plugin');
    late.resolve();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await page.getByText(DOWN).count(), 0);
    await see(page, 'Neues Plugin');
    await page.context().close();
  });

  test('a container that could not be looked into can be chosen again', async () => {
    const looks = [() => { throw new Error('Der Container antwortet nicht.'); }, () => ({ wp: ['/usr/local/bin/wp'], docker: [], installations: [{ path: '/var/www/html', owner: 'www-data' }] })];
    const { page } = await served({
      'route': '/verbinden', 'connect-scan': () => ({ id: 'neu', fingerprint: 'SHA256:x', type: 'ED25519' }), 'connect-abort': () => {},
      'connect-login': () => ({ wp: [], docker: ['/usr/bin/docker'], installations: [], containers: [{ name: 'blog', image: 'wordpress' }] }), 'connect-look': () => looks.shift()(),
    });
    await page.getByLabel('Name', { exact: false }).first().fill('Neu');
    await page.getByLabel('SSH-Server').fill('ssh.example.org');
    await page.getByRole('textbox', { name: 'Passwort' }).fill('geheim');
    await button(page, 'Weiter').click();
    await button(page, 'Ja, das ist mein Server').click();
    const container = page.getByRole('radio', { name: 'Im Container blog' });
    await container.click();
    await see(page, 'Der Container antwortet nicht.');
    await becomes(() => container.isChecked(), false);
    await container.click();
    await page.getByRole('radio', { name: '/var/www/html' }).waitFor();
    assert.equal(await container.isChecked(), true);
    await page.context().close();
  });

  test('nothing moves when the person has asked the system for that, except what is loading', async () => {
    const { page } = await served({ route: '/seiten/a' });
    await page.getByRole('radio', { name: 'Änderungen erlaubt' }).click({ force: true });
    await page.getByRole('dialog', { name: 'Änderungen erlauben?' }).waitFor();
    const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.animationName !== 'spin' && a.effect.getTiming().duration > 1).map((a) => a.animationName ?? a.transitionProperty));
    assert.deepEqual(moving, []);
    await page.context().close();
  });

  test('plugins are not asked for while a known site is being checked again', async () => {
    const again = Promise.withResolvers();
    const checks = [() => CHECK, () => again.promise.then(() => CHECK)];
    const { page, asked } = await served({ route: '/seiten/a?bereich=verbindung', 'site-check': () => checks.shift()() });
    await page.getByText('7.2', { exact: true }).waitFor();
    await button(page, 'Neu prüfen').click();
    await becomes(() => asked('site-check a'), 2);
    await page.getByRole('tab', { name: 'Plugins und Themes' }).click();
    await see(page, 'Wird geladen …');
    assert.equal(asked('site-extensions a'), 0);
    again.resolve();
    await becomes(() => asked('site-extensions a'), 1);
    await page.context().close();
  });

  test('every site is checked once at the start, also when one of them is open', async () => {
    const sites = [...'abcdefg'];
    const { page, asked } = await served({ route: '/seiten/a', sites, 'site-check': ({ site }) => new Promise((r) => setTimeout(() => r(CHECK), 'abc'.includes(site) ? 600 : 50)) });
    await becomes(() => sites.every((s) => asked(`site-check ${s}`) > 0), true);
    await new Promise((r) => setTimeout(r, 1200));
    assert.deepEqual(sites.map((s) => asked(`site-check ${s}`)), sites.map(() => 1));
    await page.context().close();
  });

  test('news about the service win over an older answer', async () => {
    const { page } = await served({
      status: async (opened) => {
        await (await opened).evaluate((status) => window.sendEvent(status), STATUS);
        return { ...STATUS, state: 'starting' };
      },
    });
    await becomes(() => page.getByRole('status').first().textContent(), 'Bereit');
    await page.getByRole('main').getByRole('link', { name: 'Seite a' }).waitFor();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await page.getByRole('status').first().textContent(), 'Bereit');
    await page.context().close();
  });

  test('many sites, long names and every problem stay readable in a narrow window', async () => {
    const problems = ['host-unknown', 'host-changed', 'login', 'unreachable', undefined];
    const sites = Array.from({ length: 60 }, (_, i) => `${i}`);
    const { page } = await served({
      'sites': sites,
      'state': () => ({ version: '0.0.0', sites: sites.map((id) => ({ ...siteOf(id), access: Number(id) % 2 ? 'write' : 'read', name: `${id} ${'Donaudampfschifffahrtsgesellschaft'.repeat(1 + (Number(id) % 3))}` })), mediaFolders: ['/m'], keepBackups: 10, autostart: false, service: { running: true, background: false }, folders: { config: '/c', backups: '/b' } }),
      'site-check': ({ site }) => {
        if (Number(site) % 6 === 0) return { ...CHECK, version: '7.2-beta1-59000', url: `https://ein-sehr-langer-name-einer-webseite-${site}.example.org/unterordner/`, updates: { core: 1, plugins: 120, themes: 3 } };
        throw Object.assign(new Error('Geht nicht.'), { problem: problems[Number(site) % 6 - 1] });
      },
    }, { width: 760, height: 540 });
    await page.getByText('Server hat sich geändert').first().waitFor();
    await settled(page);
    await inspect(page, 'many sites');
    assert.equal(await page.getByRole('main').getByRole('row').count(), 61);
    await page.context().close();
  });

  test('a password that was typed and not saved is forgotten', async () => {
    const { page } = await served({ route: '/seiten/a?bereich=verbindung' });
    for (const typed of ['geheim', '']) {
      await button(page, 'Passwort ändern').click();
      const field = page.getByLabel('Neues Passwort');
      if (typed) await field.fill(typed);
      else assert.equal(await field.inputValue(), '');
      await button(page, 'Abbrechen').click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
    }
    await page.context().close();
  });

  test('when putting back fails, the state before is in the list', async () => {
    const backup = (minute) => ({ id: `20261230-08${minute}00-120`, site: 'a', createdAt: `2026-12-30T08:${minute}:00.120Z`, bytes: 5000 });
    const backups = [backup(10)];
    const { page } = await served({
      'route': '/seiten/a?bereich=sicherungen', 'backups': () => backups,
      'backup-restore': () => {
        backups.unshift(backup(20));
        throw new Error('Das Zurückspielen ist fehlgeschlagen.');
      },
    });
    await page.getByRole('button', { name: /^Sicherung von .* zurückspielen$/ }).click();
    await button(page, 'Zurückspielen').click();
    await see(page, 'Das Zurückspielen ist fehlgeschlagen.');
    await button(page, 'Abbrechen').click();
    await becomes(() => page.getByRole('button', { name: /^Sicherung von .* zurückspielen$/ }).count(), 2);
    await page.context().close();
  });

  const MINUTE = 60_000;
  const before = (ms) => new Date(Date.now() - ms).toISOString();
  const backupOf = (id, ms) => ({ id, site: 'a', createdAt: before(ms), bytes: 5000 });
  const written = (args, ms, more = {}) => ({ time: before(ms), site: 'a', agent: 'Codex', action: 'wp_write', args: args.split(' '), ms: 3, ok: true, ...more });
  const only = (list, { limit, changes }) => list.filter((e) => !changes || e.action !== 'wp_read').slice(0, limit);

  test('two backups of the same minute can be told apart, and the chosen one is put back', async () => {
    const at = Math.floor(Date.now() / MINUTE) * MINUTE - 5 * MINUTE;
    const [older, newer] = [Date.now() - at - 10_000, Date.now() - at - 40_000];
    const chosen = [];
    const { page } = await served({
      'route': '/seiten/a?bereich=sicherungen', 'backups': () => [backupOf('neu', newer), backupOf('alt', older)],
      'journal': (input) => only([written('plugin update akismet', newer, { backup: 'neu' }), written('theme activate x', older, { backup: 'alt' })], input),
      'backup-restore': ({ backup }) => void chosen.push(backup),
    });
    await see(page, 'Vor „Theme aktivieren“ durch Codex');
    const rows = page.getByRole('button', { name: /^Sicherung von .* zurückspielen$/ });
    const names = await rows.evaluateAll((all) => all.map((e) => e.getAttribute('aria-label')));
    assert.equal(new Set(names).size, 2, names.join());
    await inspect(page, 'backups');
    await rows.nth(1).click();
    await see(page, /auf den Stand von .+:10, vor „Theme aktivieren“\./);
    await button(page, 'Zurückspielen').click();
    await see(page, 'Die Sicherung ist zurückgespielt');
    assert.deepEqual(chosen, ['alt']);
    await page.context().close();
  });

  test('a list that cannot be loaded afterwards does not make putting back a failure', async () => {
    let done = false;
    const { page, asked } = await served({
      'route': '/seiten/a?bereich=sicherungen', 'backup-restore': () => void (done = true),
      'backups': () => {
        if (done) throw new Error('Die Liste ist nicht lesbar.');
        return [backupOf('b', MINUTE)];
      },
    });
    await page.getByRole('button', { name: /^Sicherung von .* zurückspielen$/ }).click();
    await button(page, 'Zurückspielen').click();
    await see(page, 'Die Sicherung ist zurückgespielt');
    assert.equal(await page.getByText('Das hat nicht geklappt').count(), 0);
    await becomes(() => asked('site-check a'), 2, 'versions and updates may be other ones now');
    await page.context().close();
  });

  test('a button in the history stays the same when something new comes in above it', async () => {
    const list = [written('plugin update akismet', 3 * MINUTE, { backup: 'b1' })];
    const { page } = await served({ route: '/seiten/a', journal: (input) => only(list, input), backups: () => list.map((e) => backupOf(e.backup, 3 * MINUTE)) }, { clock: true });
    const back = page.getByRole('button', { name: /^Stand davor: Plugin aktualisieren/ });
    await back.focus();
    list.unshift(written('option update blogname x', 0, { backup: 'b2' }));
    await page.clock.fastForward(9000);
    await page.getByRole('button', { name: /^Stand davor/ }).nth(1).waitFor();
    assert.equal(await back.evaluate((e) => e === document.activeElement), true);
    await page.keyboard.press('Enter');
    await see(page, ', vor „Plugin aktualisieren“.');
    await page.context().close();
  });

  test('a change is found behind hundreds of reads', async () => {
    const list = [...Array.from({ length: 250 }, (_, i) => written('option get home', i * 1000, { action: 'wp_read' })), written('plugin update akismet', 60 * MINUTE)];
    for (const route of ['/seiten/a', '/protokoll']) {
      const { page } = await served({ route, journal: (input) => only(list, input) });
      const entries = page.getByRole('main').locator('ol > li');
      await see(page, 'Das sind die letzten 200 Einträge.');
      assert.equal(await entries.count(), 200);
      await page.getByRole('checkbox', { name: 'Nur Änderungen' }).click();
      await becomes(() => entries.count(), 1, route);
      await see(page, 'Plugin aktualisieren');
      await page.context().close();
    }
  });

  test('a site is checked again when an agent has changed it and it is quiet since', async () => {
    const checks = [{ ...CHECK, updates: { core: 0, plugins: 3, themes: 0 } }, CHECK];
    let change;
    const { page, asked } = await served({ 'site-check': () => checks.shift(), 'overview': () => ({ sites: { a: { ...(change ? { change } : {}) } }, recent: [] }) }, { clock: true });
    const updates = page.getByRole('main').getByRole('row').nth(1);
    await updates.getByText('3', { exact: true }).waitFor();
    change = new Date(Date.now() + 1000).toISOString();
    await page.clock.fastForward(9000);
    await becomes(() => asked('overview'), 2);
    assert.equal(asked('site-check a'), 1, 'maybe the agent is still at work');
    await page.clock.fastForward(9000);
    await updates.getByText('Aktuell').waitFor();
    await page.clock.fastForward(9000);
    await becomes(() => asked('overview'), 4);
    assert.equal(asked('site-check a'), 2);
    await page.context().close();
  });

  test('a site that was away comes back by itself; a refused login is not repeated', async () => {
    const away = [() => { throw Object.assign(new Error('Nicht erreichbar.'), { problem: 'unreachable' }); }, () => CHECK];
    const { page, asked } = await served({ 'sites': ['a', 'b'], 'site-check': ({ site }) => (site === 'a' ? away.shift()() : refused()) }, { clock: true });
    await see(page, 'Nicht erreichbar');
    await becomes(() => asked('site-check b'), 1);
    await page.clock.fastForward(30_000);
    await becomes(() => asked('overview'), 2);
    assert.equal(asked('site-check a'), 1);
    await page.clock.fastForward(40_000);
    await page.getByRole('main').getByText('7.2', { exact: true }).waitFor();
    assert.deepEqual([asked('site-check a'), asked('site-check b')], [2, 1]);
    await page.context().close();
  });

  test('an agent that was entered by hand is known from the log', async () => {
    for (const [recent, hints] of [[[], 1], [[written('option get home', 0, { action: 'wp_read' })], 0]]) {
      const { page } = await served({ overview: () => ({ sites: {}, recent }) });
      await see(page, 'gib einen Ordner frei');
      assert.equal(await page.getByText('Noch kennt kein Agent deine Seiten.').count(), hints);
      assert.equal(await page.getByText('Kein Agent verbunden').count(), hints);
      await page.context().close();
    }
  });

  test('an entry that a removed agent has left behind can be taken away', async () => {
    const zed = { id: 'zed', name: 'Zed', uses: 'Editor', next: '', installed: false, state: 'connected', file: '/x' };
    const { page } = await served({ 'route': '/agenten', 'clients': () => ({ clients: [zed, { ...zed, id: 'cline', name: 'Cline', state: 'other', detail: 'npx x' }], stdio: ['/app'], entry: '{}' }), 'client-disconnect': () => void (zed.state = 'off') });
    await see(page, 'Nicht mehr installiert, der Eintrag ist noch da');
    await see(page, 'Cline');
    assert.equal(await page.getByRole('button', { name: /Cline/ }).count(), 0, 'not ours, not here');
    await button(page, 'Eintrag entfernen: Zed').click();
    await see(page, 'Zed, Cline');
    await page.context().close();
  });

  test('long names from agents and files stay inside a narrow window', async () => {
    const [agent, name] = ['A'.repeat(40), 'x'.repeat(90)];
    const list = [written(`plugin install ${name}`, 0, { agent, site: 'y'.repeat(100), ok: false, error: name }), written('plugin update x', 0, { agent, backup: 'b' })];
    for (const [route, width] of [['/', 760], ['/', 1040], ['/seiten/a', 760], ['/seiten/a?bereich=sicherungen', 760], ['/protokoll', 760], ['/medien', 760], ['/agenten', 760]]) {
      const { page } = await served({
        route,
        journal: (input) => only(list, input), backups: () => [backupOf('b', 0)],
        overview: () => ({ sites: { a: { last: { time: before(0), agent }, backup: before(0) } }, recent: list }),
        folders: () => [{ folder: `/${name}`, exists: true, files: 2, more: false, newest: [`${name}.jpg`] }],
        clients: () => ({ clients: [{ id: 'z', name: 'Google Antigravity', uses: 'Desktop-App, Editor und Befehlszeile', next: '', installed: true, state: 'outdated', detail: `/${name}`, file: '/x' }], stdio: [`/${name}`, 'mcp-stdio'], entry: '{}' }),
      }, { width, height: 540 });
      await page.getByText(route.startsWith('/seiten') ? agent : name).filter({ visible: true }).first().waitFor();
      await settled(page);
      await inspect(page, `${route} ${width}`);
      await page.context().close();
    }
  });

  test('when an agent cannot be connected, the page shows what is there now', async () => {
    const code = { id: 'claude-code', name: 'Claude Code', uses: 'Befehlszeile', next: '', installed: true, state: 'outdated', detail: '/alt', file: '/x' };
    const { page } = await served({
      'route': '/agenten', 'clients': () => ({ clients: [code], stdio: ['/app', 'mcp-stdio'], entry: '{}' }),
      'client-connect': () => {
        code.state = 'off';
        throw new Error('Der bisherige Eintrag ist schon entfernt.');
      },
    });
    await button(page, 'Claude Code erneuern').click();
    await see(page, 'Der bisherige Eintrag ist schon entfernt.');
    await see(page, 'Nicht verbunden');
    await button(page, 'Claude Code verbinden').waitFor();
    await page.context().close();
  });

  test('the log says what was asked for and what became of it', async () => {
    const entry = (args, more = {}) => ({ time: new Date().toISOString(), site: 'a', action: 'wp_write', args: args.split(' '), ms: 3, ok: true, ...more });
    const expected = [
      [entry('plugin update --all', { refused: true, ok: false, error: 'x' }), 'Plugins aktualisieren', 'Abgelehnt'],
      [entry('plugin install akismet --activate', { ok: false, error: 'x' }), 'Plugin installieren', 'Fehlgeschlagen'],
      [entry('plugin delete hello akismet', { backup: 'b' }), 'Plugins löschen', 'Gesichert, ausgeführt'],
      [entry('post update 12 - --post_status=publish'), 'Inhalt ändern', 'Ausgeführt'],
      [entry('post delete 12 13'), 'Inhalte löschen', 'Ausgeführt'],
      [entry('core update'), 'WordPress aktualisieren', 'Ausgeführt'],
      [entry('post create /tmp/a.txt b --post_title=x'), 'Inhalt anlegen', 'Ausgeführt'],
      [entry('post generate --count=5'), 'Inhalte anlegen', 'Ausgeführt'],
      [entry('post meta update 12 farbe blau'), 'Inhalt ändern', 'Ausgeführt'],
      [entry('option update blogname Neu'), 'Einstellung ändern', 'Ausgeführt'],
      [entry('term create category Neuigkeiten'), 'Kategorie anlegen', 'Ausgeführt'],
      [entry('term delete post_tag 3 4'), 'Schlagwörter löschen', 'Ausgeführt'],
      [entry('term update marke 7 --name=x'), 'Begriff ändern', 'Ausgeführt'],
      [entry('language core install de_DE'), 'Sprachpaket installieren', 'Ausgeführt'],
      [entry('language plugin install akismet de_DE'), 'Sprachpaket installieren', 'Ausgeführt'],
      [entry('language core is-installed de_DE'), 'Sprachpakete ansehen', 'Ausgeführt'],
      [entry('db export -'), 'Datenbank exportieren', 'Ausgeführt'],
      [entry('menu item add-post main 12'), 'Menü ändern', 'Ausgeführt'],
      [entry('rewrite flush'), 'Permalinks ändern', 'Ausgeführt'],
      [entry('search-replace a b'), 'Suchen und ersetzen', 'Ausgeführt'],
      [entry('eval echo'), 'PHP ausführen', 'Ausgeführt'],
      [entry('yoast index'), 'Ändern', 'Ausgeführt'],
      [entry('option get home', { action: 'wp_read' }), 'Einstellungen ansehen', 'Ausgeführt'],
      [entry('yoast status', { action: 'wp_read' }), 'Ansehen', 'Ausgeführt'],
      [entry('/b/Foto.png --alt=x', { action: 'upload_media' }), 'Datei hochladen', 'Ausgeführt'],
      [entry('20261221-120000-000', { action: 'restore', backup: 'b' }), 'Sicherung zurückspielen', 'Ausgeführt'],
    ];
    const { page } = await served({ route: '/protokoll', journal: () => expected.map(([e]) => e) });
    const entries = page.getByRole('main').locator('ol > li');
    await entries.last().waitFor();
    for (const [i, text] of (await entries.allInnerTexts()).entries()) {
      const [, title, result] = expected[i];
      assert.ok(text.split('\n').some((l) => l.startsWith(title)) && text.includes(result), `${title}, ${result}: ${text}`);
    }
    await page.context().close();
  });
});

// Errors in the console, blocked or missing files, requests to other servers
afterEach(() => win.check());

test('the accessibility check finds something when there is something', async () => {
  const page = await win.page({ route: '/medien' });
  await heading(page, 'Medien');
  await page.evaluate(() => document.querySelector('main').append(document.createElement('button')));
  await assert.rejects(inspect(page, 'button without a name'), /button-name/);
  await page.context().close();
});
