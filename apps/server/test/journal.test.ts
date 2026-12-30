import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Assistant } from '../src/assistant.js';
import { newSite } from '../src/config.js';
import { createFolders, resolvePaths } from '../src/paths.js';
import { tempDir } from './helpers.js';

test('the log keeps what was refused, in the language of the person', async (t) => {
  const assistant = new Assistant({ paths: createFolders(resolvePaths({ WP_ASSISTANT_HOME: tempDir(t) })), askpass: ['false'] });
  const site = newSite({ id: 'laden', name: 'Laden', kind: 'live', ssh: { host: 'ssh.example.org', auth: 'password' }, wp: { path: '/srv/www', command: ['wp'] } });
  assistant.config.update((c) => c.sites.push(site));
  await assert.rejects(assistant.read('laden', ['plugin', 'delete', 'akismet']), /not one of the reading commands/);
  await assert.rejects(assistant.write('laden', ['plugin', 'delete', 'akismet']), /read-only/);
  await assert.rejects(assistant.upload('laden', { url: 'https://example.org/a.png?key=secret' }), /read-only/);
  assert.deepEqual(assistant.journal.list().map((e) => [e.action, e.args.at(-1), e.refused, e.error]), [
    ['upload_media', 'https://example.org/a.png', true, 'Diese Seite steht auf „Nur lesen“.'],
    ['wp_write', 'akismet', true, 'Diese Seite steht auf „Nur lesen“.'],
    ['wp_read', 'akismet', true, 'Dieser Befehl gehört nicht zu denen, die nur lesen.'],
  ]);
});

test('the log names the agent, and the overview tells the latest of every site', async (t) => {
  const home = tempDir(t);
  const assistant = new Assistant({ paths: createFolders(resolvePaths({ WP_ASSISTANT_HOME: home })), askpass: ['false'] });
  for (const id of ['a', 'b', 'c']) assistant.config.update((c) => c.sites.push(newSite({ id, name: id, kind: 'live', ssh: { host: 'ssh.example.org', auth: 'password' }, wp: { path: '/srv/www', command: ['wp'] } })));
  assert.deepEqual(assistant.overview(), { sites: { a: {}, b: {}, c: {} }, recent: [] });
  await assert.rejects(assistant.write('a', ['plugin', 'delete', 'x'], undefined, 'Codex'));
  await assert.rejects(assistant.read('b', ['eval', 'x'], 'Cursor'));
  await assert.rejects(assistant.upload('b', {}));
  await assert.rejects(assistant.restore('a', '20260101-000000-000'));
  const backups = path.join(home, 'data/backups/a');
  fs.mkdirSync(backups, { recursive: true });
  fs.writeFileSync(path.join(backups, '20260102-030405-678.sql.gz'), '');
  const { sites, recent } = assistant.overview();
  assert.deepEqual(recent.map((e) => [e.site, e.action, e.agent]), [['a', 'restore', undefined], ['b', 'upload_media', undefined], ['b', 'wp_read', 'Cursor'], ['a', 'wp_write', 'Codex']]);
  assert.equal(sites.a!.last?.agent, 'Codex', 'putting a backup back is no visit of an agent');
  assert.equal(sites.b!.last?.time, recent[1]!.time);
  assert.ok(sites.a!.backup && !sites.b!.backup && !sites.c!.last);
  assert.deepEqual(assistant.journal.list(1, 'a').map((e) => e.action), ['restore']);
  assert.deepEqual(assistant.journal.list(10, 'b').map((e) => e.action), ['upload_media', 'wp_read']);
});

test('the log tells what was refused from what went wrong', async (t) => {
  const assistant = new Assistant({ paths: createFolders(resolvePaths({ WP_ASSISTANT_HOME: tempDir(t) })), askpass: ['false'] });
  assistant.config.update((c) => c.sites.push(newSite({ id: 'test', name: 'Test', kind: 'test', ssh: { host: '127.0.0.1', port: 1, auth: 'key' }, wp: { path: '/srv/www', command: ['wp'] } })));
  await assert.rejects(assistant.write('test', ['plugin', 'delete', 'akismet']));
  await assert.rejects(assistant.upload('test', { file: '/etc/hostname' }));
  await assert.rejects(assistant.upload('test', { url: 'http://example.org/a.png' }));
  assert.deepEqual(assistant.journal.list().map((e) => [e.ok, e.refused ?? false]), [[false, true], [false, true], [false, false]]);
});
