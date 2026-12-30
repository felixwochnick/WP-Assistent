import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { VERSION } from '../src/version.js';

test('all packages have the version of the program, and it is a pre-release', () => {
  for (const file of ['../../package.json', '../../../../package.json']) {
    assert.equal(JSON.parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8')).version, VERSION, file);
  }
  assert.match(VERSION, /^0\.\d+\.\d+$/);
});
