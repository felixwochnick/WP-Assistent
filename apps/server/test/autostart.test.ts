import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Autostart, DESKTOP_ENTRY, LAUNCH_AGENT, RegistryEntry, systemEntry } from '../src/autostart.js';
import { tempDir } from './helpers.js';

const app = (program: string | undefined, home: string, platform: NodeJS.Platform) => new Autostart(program, systemEntry(platform, {}, home));

test('Linux: the entry starts the app without its window', async (t) => {
  const home = tempDir(t);
  const file = path.join(home, '.config/autostart/wp-assistant.desktop');
  const autostart = app('/opt/wp-assistant-app', home, 'linux');
  assert.equal(await autostart.enabled(), false);
  await autostart.set(true);
  assert.equal(await autostart.enabled(), true);
  assert.match(fs.readFileSync(file, 'utf8'), /^Exec=\/opt\/wp-assistant-app --background$/m);

  await app('/home/x/Neu/WP Assistent.AppImage', home, 'linux').repair();
  assert.match(fs.readFileSync(file, 'utf8'), /^Exec="\/home\/x\/Neu\/WP Assistent.AppImage" --background$/m);
  await autostart.set(false);
  await autostart.repair();
  assert.ok(!fs.existsSync(file));
});

test('Linux: an entry that the desktop has switched off is off, and stays off', async (t) => {
  const home = tempDir(t);
  const file = path.join(home, '.config/autostart/wp-assistant.desktop');
  const autostart = app('/opt/wp-assistant-app', home, 'linux');
  for (const line of ['X-GNOME-Autostart-enabled=false', 'Hidden=true', 'X-MATE-Autostart-enabled=false']) {
    await autostart.set(true);
    const text = `${fs.readFileSync(file, 'utf8').replace(/^X-GNOME.*\n/m, '')}${line}\nName[de]=Meiner\n`;
    fs.writeFileSync(file, text);
    assert.equal(await autostart.enabled(), false, line);
    await autostart.repair();
    assert.equal(fs.readFileSync(file, 'utf8'), text, 'nothing to repair');
    await app('/neu/$&/app', home, 'linux').repair();
    assert.equal(fs.readFileSync(file, 'utf8'), text.replace(/^Exec=.*$/m, () => DESKTOP_ENTRY.part(['/neu/$&/app', '--background'])), 'only the program is replaced');
    await autostart.set(true);
    assert.equal(await autostart.enabled(), true, 'the person switches it on again');
  }
});

test('Linux: special characters in the path stay special characters', () => {
  assert.match(DESKTOP_ENTRY.whole(['/a/100%/$x "y"', '--background']), /^Exec="\/a\/100%%\/\\\\\$x \\\\"y\\\\"" --background$/m);
});

test('macOS: a launch agent, which follows the app and can be switched off', async (t) => {
  const home = tempDir(t);
  const file = path.join(home, 'Library/LaunchAgents/io.github.felixwochnick.wp-assistant.plist');
  const program = '/Applications/WP-Assistent.app/Contents/MacOS/wp-assistant-app';
  const autostart = app(program, home, 'darwin');
  assert.equal(await autostart.enabled(), false);
  await autostart.set(true);
  assert.equal(await autostart.enabled(), true);
  await app('/Users/eva/A & B <neu>/wp-assistant-app', home, 'darwin').repair();
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /<string>\/Users\/eva\/A &amp; B &lt;neu&gt;\/wp-assistant-app<\/string>\n\t\t<string>--background<\/string>/);
  assert.equal(text, LAUNCH_AGENT.whole(['/Users/eva/A & B <neu>/wp-assistant-app', '--background']));
  if (process.platform === 'darwin') assert.match(execFileSync('plutil', ['-lint', file], { encoding: 'utf8' }), /OK/);
  fs.writeFileSync(file, text.replace('<key>RunAtLoad</key>', '<key>Disabled</key>\n\t<true/>\n\t<key>RunAtLoad</key>'));
  assert.equal(await autostart.enabled(), false);
  await autostart.set(false);
  assert.ok(!fs.existsSync(file));
});

/** reg.exe with a registry of its own. */
function registry() {
  const values = new Map<string, string>();
  const calls: string[][] = [];
  const reg = async ([action, key, ...rest]: readonly string[]): Promise<string | null> => {
    calls.push([action!, key!, ...rest]);
    const old = values.get(key!);
    if (action === 'add') values.set(key!, rest[rest.indexOf('/d') + 1]!);
    else if (old === undefined) return null;
    if (action === 'delete') values.delete(key!);
    return action === 'query' ? `\r\n${key}\r\n    WP-Assistent    ${key!.includes('Approved') ? 'REG_BINARY' : 'REG_SZ'}    ${old}\r\n\r\n` : '';
  };
  return { values, calls, autostart: (program: string) => new Autostart(program, new RegistryEntry(reg)) };
}

test('Windows: a value under "Run", which the Task Manager can switch off', async () => {
  const { values, calls, autostart } = registry();
  const [RUN, APPROVED] = ['Run', 'Explorer\\StartupApproved\\Run'].map((k) => `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\${k}`) as [string, string];
  const own = autostart('C:\\Users\\Eva Müller\\AppData\\Local\\WP-Assistent\\wp-assistant-app.exe');
  assert.equal(await own.enabled(), false);
  await own.repair();
  assert.equal(values.size, 0, 'nothing to repair');
  await own.set(true);
  assert.equal(values.get(RUN), '"C:\\Users\\Eva Müller\\AppData\\Local\\WP-Assistent\\wp-assistant-app.exe" --background');
  assert.equal(await own.enabled(), true);
  const asked = calls.length;
  await own.enabled();
  assert.equal(calls.length, asked, 'the window asks often');

  values.set(APPROVED, '0300000012AB');
  const again = autostart('D:\\neu\\app.exe');
  assert.equal(await again.enabled(), false, 'switched off in the Task Manager');
  await again.repair();
  assert.equal(values.get(RUN), '"D:\\neu\\app.exe" --background');
  assert.equal(await again.enabled(), false, 'and it stays off');
  await again.set(true);
  assert.equal(await again.enabled(), true);
  values.set(APPROVED, '020000000000');
  assert.equal(await autostart('x').enabled(), true);
  await again.set(false);
  assert.equal(values.size, 0);
});

test('without the app there is nothing to start', async (t) => {
  const home = tempDir(t);
  for (const platform of ['linux', 'darwin'] as const) {
    const autostart = app(undefined, home, platform);
    await autostart.set(true);
    await autostart.repair();
    assert.equal(await autostart.enabled(), null);
  }
  assert.deepEqual(fs.readdirSync(home), []);
});
