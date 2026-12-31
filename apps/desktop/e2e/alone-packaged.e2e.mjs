/**
 * The installed app. Everything is real here: Rust, the webview with the security policy of the app, the service as one
 * executable, keyring, SSH and WordPress.
 *   Linux    the deb in its window, then the AppImage (WPA_APPIMAGE); started by dev/desktop/test.sh
 *   Windows  in its window, then what the installer (WPA_INSTALLER) does with an app that is in use
 *   macOS    without clicks, because nothing can drive its webview: start, Dock, start at login, agents, disk image (WPA_DMG)
 * WPA_SHOTS: a folder for screenshots.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startAgent } from '../../server/build/e2e/app.js';
import { instance, keyring } from '../../server/build/e2e/setup.js';
import { Autostart } from '../../server/build/src/autostart.js';
import { resolvePaths } from '../../server/build/src/paths.js';
import { findService } from '../../server/build/src/service.js';
import { inTerminal } from '../../server/build/test/helpers.js';

const { LOCALAPPDATA, APPDATA, WPA_SESSION, WPA_SHOTS, WPA_APPIMAGE, WPA_INSTALLER, WPA_DMG } = process.env;
const HOME = os.homedir();
const { platform } = process;
const [LINUX, WINDOWS, MAC] = ['linux', 'win32', 'darwin'].map((p) => p === platform);
assert.ok(LINUX ? HOME.startsWith(WPA_SESSION) : process.env.CI, 'never the settings of the person who runs this');

const FOLDER = { linux: '/usr/bin', win32: path.join(LOCALAPPDATA ?? '', 'WP-Assistent'), darwin: '/Applications/WP-Assistent.app/Contents/MacOS' }[platform];
const exe = (name) => path.join(FOLDER, WINDOWS ? `${name}.exe` : name);
const APP = exe('wp-assistant-app');
/** What agents start, see launch.ts. */
const ENTRY = LINUX ? APP : exe('wp-assistant');
const claudeConfig = path.join({ linux: path.join(HOME, '.config'), win32: APPDATA ?? '', darwin: path.join(HOME, 'Library/Application Support') }[platform], 'Claude/claude_desktop_config.json');
fs.mkdirSync(path.dirname(claudeConfig), { recursive: true });

const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const entryFile = { linux: path.join(HOME, '.config/autostart/wp-assistant.desktop'), darwin: path.join(HOME, 'Library/LaunchAgents/io.github.felixwochnick.wp-assistant.plist') }[platform];
/** The entry for the start at login as the system sees it, empty when there is none. */
function autostart() {
  if (WINDOWS) return spawnSync('reg', ['query', RUN, '/v', 'WP-Assistent'], { encoding: 'utf8' }).stdout.trim();
  return fs.existsSync(entryFile) ? fs.readFileSync(entryFile, 'utf8') : '';
}

async function becomes(read, wanted, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    if (wanted(await read())) return;
  }
  assert.fail(`still: ${JSON.stringify(await read())}`);
}
const service = () => findService(resolvePaths());
const gone = () => becomes(service, (s) => s === null);
const { site } = instance;

/** Quits the app with `quit`: the agent goes on without it and starts the service itself. */
async function withoutApp(agent, quit) {
  const inApp = await service();
  await quit();
  await becomes(service, (s) => s?.pid !== inApp.pid);
  assert.match(await agent.call('list_sites', {}), /Meine Kundenseite/);
  assert.notEqual((await service()).pid, inApp.pid);
}

test('the installed app: connect a site with a password, connect an agent, quit', { skip: MAC && 'see below' }, async (t) => {
  const { startApp } = await import(WINDOWS ? './webview2.mjs' : './webdriver.mjs');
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
  assert.deepEqual([agent.entry.command, agent.entry.args], [ENTRY, ['mcp-stdio']]);
  assert.match(await agent.call('wp_read', { site: 'meine-kundenseite', args: ['option', 'get', 'blogname'] }), /WP-Assistent Test/);
  await app.click('Protokoll');
  await app.see('wp option get blogname');

  await app.click('Einstellungen');
  await app.click('Beim Anmelden am Rechner starten');
  await becomes(autostart, Boolean);
  if (WINDOWS) assert.ok(autostart().includes(`REG_SZ    "${APP}" --background`), autostart());
  else assert.match(autostart(), /^Exec=\/usr\/bin\/wp-assistant-app --background$/m);
  await shot('settings');
  // The window is gone before the driver can answer.
  await withoutApp(agent, () => app.click('WP-Assistent beenden').catch(() => {}));
  await agent.client.close();
  process.kill((await service()).pid);
  await gone();
  await keyring.delete('meine-kundenseite');
});

test('the AppImage starts in the background, and an agent reaches it through the file itself', { skip: LINUX ? !WPA_APPIMAGE && 'WPA_APPIMAGE is not set' : 'Linux' }, async (t) => {
  const env = { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1' }; // there is no FUSE in containers
  fs.rmSync(claudeConfig, { force: true });
  // Unpacked, the app is a child of the file: both are ended together, as at the end of a session.
  const app = spawn(WPA_APPIMAGE, ['--background'], { env, detached: true, stdio: ['ignore', 'inherit', 'inherit'] });
  const ended = once(app, 'exit');
  const end = () => app.exitCode ?? app.signalCode ?? process.kill(-app.pid);
  t.after(end);
  await becomes(service, Boolean);
  // left over from the first test: the entry follows the program
  assert.ok(autostart().includes(`Exec=${WPA_APPIMAGE} --background`), autostart());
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

// ---------------------------------------------------------------------------------------------------------- Windows

test('the installer replaces an app that is in use, and removes it', { skip: WINDOWS ? !WPA_INSTALLER && 'WPA_INSTALLER is not set' : 'Windows' }, async (t) => {
  const install = (how) => execFileSync(WPA_INSTALLER, [how], { stdio: 'inherit' });
  const size = () => fs.statSync(ENTRY, { throwIfNoEntry: false })?.size;
  const current = size();
  fs.appendFileSync(ENTRY, 'old'); // an older version, for the installer
  const app = spawn(APP, ['--background'], { stdio: 'ignore' });
  await becomes(service, Boolean);
  const agent = await startAgent(t, fs.readFileSync(claudeConfig, 'utf8'));
  assert.match(await agent.call('list_sites', {}), /Meine Kundenseite/);
  const ended = once(app, 'exit');
  install('/S');
  await ended; // the installer closes the app …
  assert.equal(size(), current, 'the program is replaced');
  assert.match(await agent.call('list_sites', {}), /Meine Kundenseite/, '… and the program of the agent goes on');
  assert.ok(autostart().includes(APP), 'the start at login stays');
  // With its window (here without questions), the installer has the old uninstaller remove everything first.
  install('/P');
  assert.equal(size(), current);
  assert.ok(autostart().includes(APP), 'the start at login stays');

  const settings = path.join(resolvePaths().config, 'sites.json');
  assert.ok(fs.existsSync(settings));
  execFileSync(path.join(FOLDER, 'uninstall.exe'), ['/S'], { stdio: 'inherit' });
  await becomes(() => [APP, ENTRY].filter((f) => fs.existsSync(f)), (left) => !left.length);
  await becomes(autostart, (entry) => !entry);
  assert.ok(fs.existsSync(settings), 'sites and backups of the person stay');
  await agent.client.close();
  const left = await service();
  if (left) process.kill(left.pid);
  await gone();
});

// ------------------------------------------------------------------------------------------------------------ macOS

test('the app on a Mac: window, agent, quit, start at login', { skip: !MAC && 'macOS' }, async (t) => {
  const run = (file, ...args) => execFileSync(file, args, { encoding: 'utf8' });
  const shot = (name) => WPA_SHOTS && run('screencapture', '-x', path.join(WPA_SHOTS, `${name}.png`));
  /** "Foreground": with an icon in the Dock and a window; "UIElement": only in the menu bar. */
  const kind = () => /"ApplicationType"="(\w+)"/.exec(run('lsappinfo', 'info', '-only', 'ApplicationType', 'WP-Assistent'))?.[1];
  const quit = () => run('osascript', '-e', 'quit app "WP-Assistent"');
  t.after(() => spawnSync('pkill', ['-x', 'wp-assistant-app']));

  run('open', '-a', 'WP-Assistent');
  await becomes(service, Boolean);
  assert.equal(kind(), 'Foreground');
  await new Promise((r) => setTimeout(r, 3000));
  shot('mac-fresh');

  const add = spawnSync(ENTRY, ['site', 'add', 'Meine Kundenseite', '--host', site.host, '--port', String(site.port), '--user', site.user, '--password', '--live'], { input: `j\n${site.password}\n`, encoding: 'utf8' });
  assert.equal(add.status, 0, add.stderr);
  t.after(() => keyring.delete('meine-kundenseite'));
  assert.equal(await keyring.get('meine-kundenseite'), site.password);
  assert.match(run(ENTRY, 'agent', 'connect', 'claude-desktop'), /Claude Desktop ist verbunden/);
  const agent = await startAgent(t, fs.readFileSync(claudeConfig, 'utf8'));
  assert.deepEqual([agent.entry.command, agent.entry.args], [ENTRY, ['mcp-stdio']]);
  const { pid } = await service();
  assert.match(await agent.call('wp_read', { site: 'meine-kundenseite', args: ['option', 'get', 'blogname'] }), /WP-Assistent Test/);
  assert.equal((await service()).pid, pid, 'the service of the app');
  await new Promise((r) => setTimeout(r, 12_000)); // the window looks every 8 seconds, then it checks the new site
  shot('mac-site');
  // Quitting takes a moment, longer with an agent. Who opens the app again in that time gets a new one.
  quit();
  spawn(APP, ['--background'], { detached: true, stdio: 'ignore' }).unref();
  await becomes(kind, (k) => k === 'UIElement');
  await becomes(service, (s) => s && s.pid !== pid);
  await withoutApp(agent, quit);
  await agent.client.close();
  process.kill((await service()).pid);
  await gone();

  await new Autostart(APP).set(true);
  const domain = `gui/${process.getuid()}`;
  run('launchctl', 'bootstrap', domain, entryFile); // what macOS does at login
  t.after(() => spawnSync('launchctl', ['bootout', domain, entryFile]));
  await becomes(service, Boolean);
  assert.equal(kind(), 'UIElement');
  shot('mac-background');
  run('open', '-a', 'WP-Assistent');
  await becomes(kind, (k) => k === 'Foreground');

  // Quitting does not cut off a change to a site, although macOS ends what belongs to a program that it has started.
  const allow = await inTerminal([ENTRY, 'site', 'access', 'meine-kundenseite', 'write'], process.env, (text) => (/\[j\/N\] ?$/.test(text) ? 'j' : undefined));
  assert.equal(allow.code, 0, allow.out);
  const [started, finished] = ['/tmp/wpa-change-started', '/tmp/wpa-change-finished']; // the website is on this computer
  const other = await startAgent(t, fs.readFileSync(claudeConfig, 'utf8'));
  const change = other.call('wp_write', { site: 'meine-kundenseite', args: ['eval', `touch("${started}"); sleep(6); touch("${finished}");`] });
  await Promise.race([change, becomes(() => fs.existsSync(started), Boolean, 60)]);
  quit();
  assert.match(await change, /Exit code: 0/);
  assert.ok(fs.existsSync(finished));
  await other.client.close();
  await gone();
});

test('the app does not work from the disk image', { skip: MAC ? !WPA_DMG && 'WPA_DMG is not set' : 'macOS' }, async (t) => {
  execFileSync('hdiutil', ['attach', '-nobrowse', '-readonly', WPA_DMG], { stdio: 'inherit' });
  t.after(() => spawnSync('hdiutil', ['detach', '-force', '/Volumes/WP-Assistent']));
  assert.ok(fs.lstatSync('/Volumes/WP-Assistent/Applications').isSymbolicLink());
  const app = spawn('/Volumes/WP-Assistent/WP-Assistent.app/Contents/MacOS/wp-assistant-app', { stdio: 'inherit' });
  await new Promise((r) => setTimeout(r, 6000));
  if (WPA_SHOTS) execFileSync('screencapture', ['-x', path.join(WPA_SHOTS, 'mac-disk-image.png')]);
  assert.equal(app.exitCode, null, 'it shows what to do');
  assert.equal(await service(), null);
  const ended = once(app, 'exit');
  app.kill();
  await ended;
});
