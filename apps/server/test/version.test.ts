import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { VERSION } from '../src/version.js';

test('all packages have the version of the program, and it is a pre-release', () => {
  const root = new URL('../../../../', import.meta.url);
  const read = (file: string) => fs.readFileSync(new URL(file, root), 'utf8');
  for (const file of ['package.json', ...fs.readdirSync(new URL('apps', root)).map((app) => `apps/${app}/package.json`)]) {
    assert.equal(JSON.parse(read(file)).version, VERSION, file);
  }
  assert.equal(/^version = "(.*)"$/m.exec(read('apps/desktop/src-tauri/Cargo.toml'))?.[1], VERSION, 'Cargo.toml');
  assert.match(VERSION, /^0\.\d+\.\d+$/);
});
