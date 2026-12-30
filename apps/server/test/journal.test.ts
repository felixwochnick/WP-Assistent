import assert from 'node:assert/strict';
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

test('the log tells what was refused from what went wrong', async (t) => {
  const assistant = new Assistant({ paths: createFolders(resolvePaths({ WP_ASSISTANT_HOME: tempDir(t) })), askpass: ['false'] });
  assistant.config.update((c) => c.sites.push(newSite({ id: 'test', name: 'Test', kind: 'test', ssh: { host: '127.0.0.1', port: 1, auth: 'key' }, wp: { path: '/srv/www', command: ['wp'] } })));
  await assert.rejects(assistant.write('test', ['plugin', 'delete', 'akismet']));
  await assert.rejects(assistant.upload('test', { file: '/etc/hostname' }));
  await assert.rejects(assistant.upload('test', { url: 'http://example.org/a.png' }));
  assert.deepEqual(assistant.journal.list().map((e) => [e.ok, e.refused ?? false]), [[false, true], [false, true], [false, false]]);
});
