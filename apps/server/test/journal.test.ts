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
  assert.deepEqual(assistant.journal.list().map((e) => [e.action, e.args.at(-1), e.ok, e.error]), [
    ['upload_media', 'https://example.org/a.png', false, 'Diese Seite steht auf „Nur lesen“.'],
    ['wp_write', 'akismet', false, 'Diese Seite steht auf „Nur lesen“.'],
    ['wp_read', 'akismet', false, 'Dieser Befehl gehört nicht zu denen, die nur lesen.'],
  ]);
});
