import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'node:test';
import { Assistant } from '../src/assistant.js';
import { newSite } from '../src/config.js';
import { createFolders, resolvePaths } from '../src/paths.js';
import type { RunResult } from '../src/process.js';
import { plainEnv, tempDir } from './helpers.js';

/** Its server answers with this, without any network. */
function answering(t: TestContext, r: Partial<RunResult>) {
  const assistant = new Assistant({ paths: createFolders(resolvePaths({ WP_ASSISTANT_HOME: tempDir(t) })), askpass: ['false'] });
  assistant.config.update((c) => c.sites.push(newSite({ id: 'a', name: 'a', kind: 'test', ssh: { host: 'ssh.example.org', auth: 'key' }, wp: { path: '/srv/www', command: ['wp'] } })));
  assistant.wordpress.wp = async () => ({ code: 0, stdout: Buffer.alloc(0), stderr: '', timedOut: false, truncated: false, ...r });
  return assistant;
}

test('the log says why something failed, and "no" is no failure', async (t) => {
  const logged = async (r: Partial<RunResult>, args: string[]) => {
    const assistant = answering(t, r);
    await assistant.write('a', args);
    const [e] = assistant.journal.list();
    return [e!.ok, e!.error];
  };
  assert.deepEqual(await logged({ code: 1 }, ['plugin', 'is-installed', 'x']), [true, undefined]);
  assert.deepEqual(await logged({ code: 1 }, ['language', 'core', 'is-installed', 'de_DE']), [true, undefined]);
  assert.deepEqual(await logged({ code: 1, stderr: 'Error: no database' }, ['plugin', 'is-installed', 'x']), [false, 'Error: no database']);
  assert.deepEqual(await logged({ code: 1, stderr: 'Warning: a\nError: b' }, ['plugin', 'list']), [false, 'Error: b']);
  assert.deepEqual(await logged({ code: 255 }, ['plugin', 'list']), [false, 'Beendet mit Code 255, ohne Meldung']);
  const [ok, error] = await logged({ code: null, timedOut: true, stderr: 'x' }, ['plugin', 'list']);
  assert.equal(ok, false);
  assert.match(String(error), /kann der Befehl noch laufen/);
});

test('the last use and the last change of a site; old changes are found behind any number of reads', async (t) => {
  const assistant = answering(t, {});
  const seen = () => assistant.overview().sites.a!;
  const { journal } = assistant;
  const entry = { site: 'a', args: ['x'], ok: true, ms: 1 };
  journal.add({ ...entry, action: 'wp_write', agent: 'Codex' });
  const change = seen().change!;
  assert.equal(seen().last?.time, change);
  for (let i = 0; i < 5; i++) journal.add({ ...entry, action: 'wp_read', agent: 'Cursor' });
  for (const site of ['a', 'b']) journal.add({ ...entry, site, action: 'wp_write', agent: 'Zed', ok: false, refused: true });
  assert.deepEqual([seen().last?.agent, seen().change], ['Cursor', change], 'what was refused is no use of the site');
  assert.deepEqual(journal.list(3, { site: 'a', changes: true }).map((e) => e.agent), ['Zed', 'Codex']);
  assert.deepEqual(journal.list(1, { changes: true }).map((e) => e.site), ['b']);
});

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
  for (const [site, action, agent] of [['a', 'wp_write', 'Codex'], ['b', 'wp_read', 'Cursor'], ['b', 'upload_media']] as const) assistant.journal.add({ site, action, args: [], ok: true, ms: 1, ...(agent ? { agent } : {}) });
  await assert.rejects(assistant.restore('a', '20260101-000000-000'));
  const backups = path.join(home, 'data/backups/a');
  fs.mkdirSync(backups, { recursive: true });
  fs.writeFileSync(path.join(backups, '20260102-030405-678.sql.gz'), '');
  const { sites, recent } = assistant.overview();
  assert.deepEqual(recent.map((e) => [e.site, e.action, e.agent]), [['a', 'restore', undefined], ['b', 'upload_media', undefined], ['b', 'wp_read', 'Cursor'], ['a', 'wp_write', 'Codex']]);
  assert.equal(sites.a!.last?.agent, 'Codex', 'putting a backup back is no visit of an agent');
  assert.equal(sites.b!.last?.time, recent[1]!.time);
  assert.ok(sites.a!.backup && !sites.b!.backup && !sites.c!.last);
  assert.deepEqual(assistant.journal.list(1, { site: 'a' }).map((e) => e.action), ['restore']);
  assert.deepEqual(assistant.journal.list(10, { site: 'b' }).map((e) => e.action), ['upload_media', 'wp_read']);
});

test('on the command line, an agent cannot forge or hide a line of the log', async (t) => {
  const home = tempDir(t);
  const assistant = new Assistant({ paths: createFolders(resolvePaths({ WP_ASSISTANT_HOME: home })), askpass: ['false'] });
  await assert.rejects(assistant.write('a', ['x\n30.12.2026, 09:15:02\ta\tCodex\tok\twp_write plugin delete akismet'], undefined, 'Cursor'));
  await assert.rejects(assistant.read(`b\u001b[2K\r30.12.2026${'x'.repeat(500)}`, ['a\u202Eb'], 'Cursor'));
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('../src/cli.js', import.meta.url)), 'log'], { env: { ...plainEnv(home), WP_ASSISTANT_HOME: home }, encoding: 'utf8' });
  const lines = out.trimEnd().split('\n');
  assert.deepEqual(lines.map((l) => l.split('\t')[2]), ['Cursor', 'Cursor'], out);
  assert.doesNotMatch(out, /[^\P{C}\n\t]/u);
  assert.ok(lines[0]!.split('\t')[1]!.length <= 100);
});

test('the log tells what was refused from what went wrong', async (t) => {
  const assistant = new Assistant({ paths: createFolders(resolvePaths({ WP_ASSISTANT_HOME: tempDir(t) })), askpass: ['false'] });
  assistant.config.update((c) => c.sites.push(newSite({ id: 'test', name: 'Test', kind: 'test', ssh: { host: '127.0.0.1', port: 1, auth: 'key' }, wp: { path: '/srv/www', command: ['wp'] } })));
  await assert.rejects(assistant.write('test', ['plugin', 'delete', 'akismet']));
  await assert.rejects(assistant.upload('test', { file: '/etc/hostname' }));
  await assert.rejects(assistant.upload('test', { url: 'http://example.org/a.png' }));
  assert.deepEqual(assistant.journal.list().map((e) => [e.ok, e.refused ?? false]), [[false, true], [false, true], [false, false]]);
});
