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
    '/': 'Seiten', '/verbinden': 'Seite verbinden', '/seiten/blumenladen': 'Blumenladen am Markt', '/seiten/verein?bereich=sicherungen': 'Turnverein',
    '/seiten/test-1?bereich=verbindung': 'Testseite', '/seiten/alt': 'Alte Seite', '/seiten/weg': 'Seite', '/medien': 'Medien', '/claude': 'Claude verbinden', '/protokoll': 'Protokoll', '/einstellungen': 'Einstellungen',
  };
  for (const [route, title] of Object.entries(PAGES)) {
    test(`${route} is readable for everyone, light and dark, wide and narrow`, async () => {
      for (const [width, dark] of [[1040, false], [760, true]]) {
        const page = await win.page({ route, width, height: width === 760 ? 540 : 740, dark });
        await heading(page, title);
        await settled(page);
        await inspect(page, `${route} ${width}`);
        await page.context().close();
      }
    });
  }

  const STATES = [
    ['fresh', '/', 'Fang mit einer Testseite an'], ['fresh', '/medien', 'Noch ist kein Ordner freigegeben'], ['fresh', '/protokoll', 'Hier steht später jeder Befehl'],
    ['no-ai', '/claude', 'Auf diesem Computer nicht gefunden'], ['no-tray', '/einstellungen', 'beim Schließen nur verkleinert'], ['background', '/einstellungen', 'vor diesem Fenster gestartet'],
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
    await page.getByRole('radio', { name: 'Echte Seite' }).click();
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
    await page.getByRole('radio', { name: 'Testseite' }).click();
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
    await page.getByRole('radio', { name: 'Testseite' }).click();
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
    await page.getByRole('radio', { name: 'Testseite' }).click();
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
    await see(page, 'Claude kann die Seite ändern.');
    assert.equal(await write.isChecked(), true);
    await read.click({ force: true });
    await see(page, 'Claude kann sich die Seite ansehen.');
    assert.equal(await read.isChecked(), true);
    await page.context().close();
  });

  test('the access can be changed with the keyboard', async () => {
    const page = await win.page({ route: '/seiten/verein' });
    await see(page, 'Claude kann die Seite ändern.');
    await page.getByRole('radio', { name: 'Änderungen erlaubt' }).focus();
    await page.keyboard.press('ArrowLeft');
    await see(page, 'Claude kann sich die Seite ansehen.');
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

  test('disconnects a site', async () => {
    const page = await win.page({ route: '/seiten/alt?bereich=verbindung' });
    await button(page, 'Seite trennen').click();
    const dialog = page.getByRole('dialog', { name: '„Alte Seite“ trennen?' });
    await dialog.getByRole('checkbox', { name: 'Auch die Sicherungen' }).click();
    await dialog.getByRole('button', { name: 'Seite trennen' }).click();
    await heading(page, 'Seiten');
    await see(page, '„Alte Seite“ ist getrennt');
    assert.equal(await page.getByRole('main').getByRole('link', { name: 'Alte Seite' }).count(), 0);
    await page.context().close();
  });

  test('a site that cannot be reached is asked once, not again and again', async () => {
    const page = await win.page();
    await see(page, 'Nicht erreichbar');
    await page.getByRole('main').getByRole('link', { name: 'Alte Seite' }).click();
    await see(page, 'WP-Assistent kommt gerade nicht auf diese Seite');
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

  test('connects Claude and says what to do next', async () => {
    const page = await win.page({ scenario: 'fresh', route: '/claude' });
    await button(page, 'Verbinden').first().click();
    await see(page, 'Beende Claude Desktop ganz und starte es neu.');
    await see(page, 'Zum Ausprobieren');
    await button(page, 'Von Hand eintragen').click();
    await see(page, '"mcpServers"');
    await inspect(page, 'by hand');
    await button(page, 'Trennen').click();
    await see(page, 'Claude Desktop ist getrennt');
    await page.context().close();
  });

  test('the log can be narrowed down', async () => {
    const page = await win.page({ route: '/protokoll' });
    const entries = page.getByRole('main').locator('ol > li');
    await entries.first().waitFor();
    assert.equal(await entries.count(), 6);
    await page.getByRole('checkbox', { name: 'Nur Änderungen' }).click();
    await becomes(() => entries.count(), 5);
    await page.getByRole('combobox', { name: 'Seite' }).click();
    await page.getByRole('option', { name: 'Turnverein' }).click();
    await becomes(() => entries.count(), 3);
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
    await page.getByRole('main').getByRole('link', { name: 'Turnverein' }).click();
    await page.getByRole('tab', { name: 'Sicherungen' }).click();
    await see(page, 'Die letzten 11 bleiben.');
    await page.context().close();
  });

  test('starts the service again after an error', async () => {
    const page = await win.page({ scenario: 'error' });
    await button(page, 'Neu starten').click();
    await page.getByRole('main').getByRole('link', { name: 'Testseite' }).waitFor();
    await see(page, 'Bereit für Claude');
    await page.context().close();
  });
});

describe('when something goes wrong or takes long', { concurrency: 4 }, () => {
  const siteOf = (id) => ({ id, name: `Seite ${id}`, kind: 'live', access: 'read', ssh: { host: 'ssh.example.org', user: 'web', auth: 'password' }, wp: { path: '/srv/www', command: ['wp'] } });
  const CHECK = { version: '7.2', wpCli: '2.13.0', url: 'https://example.org', title: 'x', updates: { core: 0, plugins: 0, themes: 0 } };
  const refused = () => { throw Object.assign(new Error('Der Server hat das Passwort abgelehnt.'), { problem: 'login' }); };
  const STATUS = { state: 'running', url: null, code: null, message: null };

  /** A window whose service answers as the test says; `asked()` counts the requests. */
  async function served({ route = '/', sites = ['a'], status = () => STATUS, ...answers } = {}) {
    const requests = [];
    const api = {
      'state': () => ({ version: '0.0.0', sites: sites.map(siteOf), mediaFolders: [], keepBackups: 10, autostart: false, service: { running: true, background: false }, folders: { config: '/c', backups: '/b' } }),
      'clients': () => ({ clients: [], stdio: ['/app', 'mcp-stdio'] }), 'folders': () => [], 'backups': () => [], 'journal': () => [],
      'site-check': () => CHECK, 'site-extensions': () => ({ plugins: [], themes: [] }), 'site-password': () => {}, ...answers,
    };
    const commands = { 'plugin:event|listen': () => 1, 'server_status': () => status(opened), 'app_info': () => ({ version: '0.0.0', log_dir: null, tray: true }) };
    const opened = win.page({
      route,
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
    const { page, asked } = await served({ route: '/seiten/a', 'site-extensions': refused });
    await see(page, DOWN);
    for (let i = 0; i < 2; i++) {
      await goTo(page, 'Medien');
      await heading(page, 'Medien');
      await goTo(page, 'Seiten');
      await page.getByRole('main').getByRole('link', { name: 'Seite a' }).click();
      await see(page, DOWN);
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
    await see(page, 'WordPress 7.2');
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
    const { page, asked } = await served({ route: '/seiten/a', 'site-extensions': () => lists.shift()() });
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
    await see(page, 'WordPress 7.2');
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
    await see(page, 'Bereit für Claude');
    await page.getByRole('main').getByRole('link', { name: 'Seite a' }).waitFor();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await page.getByRole('status').first().textContent(), 'Bereit für Claude');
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

  test('when Claude cannot be connected, the page shows what is there now', async () => {
    const code = { id: 'claude-code', name: 'Claude Code', installed: true, state: 'outdated', detail: '/alt', file: '/x' };
    const { page } = await served({
      'route': '/claude', 'clients': () => ({ clients: [code], stdio: ['/app', 'mcp-stdio'] }),
      'client-connect': () => {
        code.state = 'off';
        throw new Error('Der bisherige Eintrag ist schon entfernt.');
      },
    });
    await button(page, 'Erneuern').click();
    await see(page, 'Der bisherige Eintrag ist schon entfernt.');
    await see(page, 'Nicht verbunden');
    await button(page, 'Verbinden').waitFor();
    await page.context().close();
  });

  test('the log tells what was refused from what went wrong', async () => {
    const entry = (more) => ({ time: new Date().toISOString(), site: 'a', action: 'wp_write', args: ['plugin', 'list'], ms: 3, ok: false, error: 'x', ...more });
    const { page } = await served({ route: '/protokoll', journal: () => [entry({ refused: true }), entry({}), entry({ ok: true, error: undefined })] });
    const entries = page.getByRole('main').locator('ol > li');
    await entries.nth(2).waitFor();
    assert.deepEqual(await entries.locator('p:first-child .font-semibold').allTextContents(), ['Abgelehnt', 'Fehlgeschlagen', 'Geändert']);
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
