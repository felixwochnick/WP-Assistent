import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Autostart, autostartEntry } from '../src/autostart.js';
import { tempDir } from './helpers.js';

test('the entry starts the app without its window', (t) => {
  const file = path.join(tempDir(t), 'autostart/wp-assistant.desktop');
  const autostart = new Autostart('/opt/wp-assistant-app', file, 'linux');
  assert.equal(autostart.enabled(), false);
  autostart.set(true);
  assert.equal(autostart.enabled(), true);
  assert.match(fs.readFileSync(file, 'utf8'), /^Exec=\/opt\/wp-assistant-app --background$/m);

  new Autostart('/home/x/Neu/WP Assistent.AppImage', file, 'linux').repair();
  assert.match(fs.readFileSync(file, 'utf8'), /^Exec="\/home\/x\/Neu\/WP Assistent.AppImage" --background$/m);
  autostart.set(false);
  autostart.repair();
  assert.ok(!fs.existsSync(file));
});

test('an entry that the desktop has switched off is off, and stays off', (t) => {
  const file = path.join(tempDir(t), 'wp-assistant.desktop');
  const autostart = new Autostart('/opt/wp-assistant-app', file, 'linux');
  for (const line of ['X-GNOME-Autostart-enabled=false', 'Hidden=true', 'X-MATE-Autostart-enabled=false']) {
    autostart.set(true);
    const text = `${fs.readFileSync(file, 'utf8').replace(/^X-GNOME.*\n/m, '')}${line}\nName[de]=Meiner\n`;
    fs.writeFileSync(file, text);
    assert.equal(autostart.enabled(), false, line);
    autostart.repair();
    assert.equal(fs.readFileSync(file, 'utf8'), text, 'nothing to repair');
    new Autostart('/neu/$&/app', file, 'linux').repair();
    assert.equal(fs.readFileSync(file, 'utf8'), text.replace(/^Exec=.*$/m, () => autostartEntry(['/neu/$&/app', '--background']).match(/^Exec=.*$/m)![0]), 'only the program is replaced');
    autostart.set(true);
    assert.equal(autostart.enabled(), true, 'the person switches it on again');
  }
});

test('special characters in the path stay special characters', () => {
  assert.match(autostartEntry(['/a/100%/$x "y"', '--background']), /^Exec="\/a\/100%%\/\\\\\$x \\\\"y\\\\"" --background$/m);
});

test('not offered without the app or on other systems', (t) => {
  const file = path.join(tempDir(t), 'x.desktop');
  for (const autostart of [new Autostart(undefined, file, 'linux'), new Autostart('/app', file, 'darwin')]) {
    autostart.set(true);
    assert.equal(autostart.enabled(), null);
  }
  assert.ok(!fs.existsSync(file));
});
