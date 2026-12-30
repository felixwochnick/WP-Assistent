import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ConfigStore, newSite, type SiteInput } from '../src/config.js';
import { tempDir } from './helpers.js';

const input: SiteInput = { id: 'test-1', name: 'Test 1', kind: 'test', ssh: { host: 'example.org', user: 'web', auth: 'key' }, wp: { path: '/var/www/html', command: ['wp'] } };

test('a live site starts read-only, whatever was asked for', () => {
  assert.equal(newSite({ ...input, kind: 'live' }).access, 'read');
  assert.equal(newSite({ ...input, kind: 'live', access: 'write' } as never).access, 'read');
  assert.equal(newSite(input).access, 'write');
});

test('values that ssh or docker would read as options are refused', () => {
  const bad = [
    { ...input, id: '../x' }, { ...input, ssh: { ...input.ssh, host: '-oProxyCommand=id' } }, { ...input, ssh: { ...input.ssh, user: '-x' } },
    { ...input, ssh: { ...input.ssh, port: 70000 } }, { ...input, wp: { ...input.wp, path: 'html' } }, { ...input, wp: { ...input.wp, command: [] } },
    { ...input, wp: { ...input.wp, command: ['--x'] } }, { ...input, docker: { command: '/usr/bin/docker', container: '--privileged' } },
    { ...input, docker: { command: 'docker', container: 'wp', user: '-x' } },
  ];
  for (const b of bad) assert.throws(() => newSite(b as never), Error, JSON.stringify(b));
});

test('saves and reads back, readable only by the user', (t) => {
  const file = path.join(tempDir(t), 'sites.json');
  const store = new ConfigStore(file);
  assert.deepEqual(store.read(), { version: 1, sites: [], mediaFolders: [], keepBackups: 10 });
  store.update((c) => c.sites.push(newSite(input)));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(new ConfigStore(file).site('test-1').ssh.host, 'example.org');
  assert.throws(() => store.site('nope'), /test-1/);
  assert.throws(() => store.update((c) => c.sites.push(newSite(input))), /test-1/);
  assert.equal(store.read().sites.length, 1);
});

test('a broken file is reported and never overwritten', (t) => {
  const file = path.join(tempDir(t), 'sites.json');
  fs.writeFileSync(file, '{ broken');
  const store = new ConfigStore(file);
  assert.throws(() => store.read(), /sites\.json/);
  assert.throws(() => store.update((c) => (c.keepBackups = 3)), /sites\.json/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ broken');
});
