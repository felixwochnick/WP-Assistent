import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { Answer } from '../src/api.js';
import { runApp, takeSecret, type AppEvent } from '../src/app-mode.js';
import { Assistant } from '../src/assistant.js';
import { newSite } from '../src/config.js';
import type { Keyring } from '../src/keyring.js';
import { createFolders, resolvePaths } from '../src/paths.js';
import { findService, startService } from '../src/service.js';
import { tempDir, WINDOWS } from './helpers.js';

const SECRET = 'x'.repeat(48);
const shop = newSite({ id: 'shop', name: 'Shop', kind: 'test', ssh: { host: 'shop.invalid', auth: 'password' }, wp: { path: '/x', command: ['wp'] } });

async function startApp(t: TestContext, home = tempDir(t)) {
  const paths = createFolders(resolvePaths({ WP_ASSISTANT_HOME: home }));
  const assistant = new Assistant({ paths, askpass: ['false'] });
  const passwords = new Map<string, string>();
  const keyring: Keyring = { get: async (s) => passwords.get(s) ?? null, set: async (s, p) => void passwords.set(s, p), delete: async (s) => void passwords.delete(s) };
  const input = new PassThrough();
  let ended = false;
  const ready = Promise.withResolvers<Extract<AppEvent, { event: 'ready' }>>();
  const running = runApp({ paths, assistant, keyring, secret: SECRET, input, emit: (e) => (e.event === 'ready' ? ready.resolve(e) : ready.reject(new Error(e.message))) }).then(() => (ended = true));
  const { url } = await ready.promise;
  const quit = async () => {
    input.end();
    await running;
  };
  t.after(quit);
  const post = (action: string, body: unknown = {}, headers: Record<string, string> = {}) =>
    fetch(`${url}/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wp-assistant-secret': SECRET, ...headers }, body: JSON.stringify(body) });
  const ask = async (action: string, body: unknown = {}) => (await (await post(action, body)).json()) as Answer<any>;
  const value = async (action: string, body: unknown = {}) => {
    const r = await ask(action, body);
    assert.ok(r.ok, r.ok ? '' : r.error);
    return r.value;
  };
  return { paths, assistant, passwords, input, quit, post, ask, value, ended: () => ended };
}

test('only the window gets in: not web pages, not the token for Claude', async (t) => {
  const { post, paths } = await startApp(t);
  const service = (await findService(paths))!;
  assert.equal((await post('state')).status, 200);
  assert.equal((await post('state', {}, { 'x-wp-assistant-secret': service.token })).status, 401);
  assert.equal((await post('state', {}, { 'x-wp-assistant-secret': '', authorization: `Bearer ${service.token}` })).status, 401);
  assert.equal((await post('state', {}, { origin: 'https://example.org' })).status, 403);
  assert.equal((await fetch(`${service.url}/api/state`, { method: 'POST', headers: { authorization: `Bearer ${service.token}`, 'x-wp-assistant-secret': SECRET } })).status, 404);
});

test('the secret does not reach other programs', () => {
  const env = { WP_ASSISTANT_UI_SECRET: SECRET, PATH: '/bin' };
  assert.equal(takeSecret(env), SECRET);
  assert.deepEqual(env, { PATH: '/bin' });
  assert.throws(() => takeSecret(env), /desktop app/);
});

test('Claude was started first: the window works, and takes the service over afterwards', async (t) => {
  const home = tempDir(t);
  const paths = createFolders(resolvePaths({ WP_ASSISTANT_HOME: home }));
  const background = await startService(paths, new Assistant({ paths, askpass: ['false'] }));
  t.after(() => background.stop());
  const { value } = await startApp(t, home);
  assert.deepEqual((await value('state')).service, { running: true, background: true });
  await background.stop();
  for (let i = 0; i < 60 && (await value('state')).service.background; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual((await value('state')).service, { running: true, background: false });
  assert.notEqual((await findService(paths))!.token, background.token);
});

test('a background service of an older version makes room at once', async (t) => {
  const home = tempDir(t);
  const paths = createFolders(resolvePaths({ WP_ASSISTANT_HOME: home }));
  const old = await startService(paths, new Assistant({ paths, askpass: ['false'] }));
  const file = path.join(paths.runtime, 'service.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), version: '0.0.9' }));
  const { value } = await startApp(t, home);
  await old.stopped;
  for (let i = 0; i < 60 && !(await findService(paths)); i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual((await value('state')).service, { running: true, background: false });
});

test('a background service that nobody uses ends, also while the window looks after it', async (t) => {
  const paths = createFolders(resolvePaths({ WP_ASSISTANT_HOME: tempDir(t) }));
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
  const service = await startService(paths, new Assistant({ paths, askpass: ['false'] }), { idleMinutes: 10 });
  t.after(() => service.stop());
  for (let minute = 0; minute < 11; minute++) {
    assert.ok(await findService(paths), `minute ${minute}`);
    t.mock.timers.tick(60_000);
  }
  await service.stopped;
});

test('an autostart entry that cannot be read does not keep the app from starting', { skip: process.platform !== 'linux' && 'its place comes from XDG_CONFIG_HOME' }, async (t) => {
  const config = tempDir(t);
  fs.mkdirSync(path.join(config, 'autostart/wp-assistant.desktop'), { recursive: true });
  const before = { ...process.env };
  Object.assign(process.env, { XDG_CONFIG_HOME: config, WP_ASSISTANT_APP: '/opt/app' });
  t.after(() => {
    for (const name of ['XDG_CONFIG_HOME', 'WP_ASSISTANT_APP']) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  });
  const { value } = await startApp(t);
  assert.equal((await value('state')).autostart, false);
});

test('quitting waits for a change that is running, and Claude gets its answer', async (t) => {
  const { assistant, paths, quit, ended } = await startApp(t);
  assistant.config.update((c) => c.sites.push(shop));
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  assistant.wordpress.wp = async () => {
    started.resolve();
    await gate.promise;
    return { code: 0, stdout: Buffer.from('fertig'), stderr: '', timedOut: false, truncated: false };
  };
  const service = (await findService(paths))!;
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${service.url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${service.token}` } } }));
  const call = client.callTool({ name: 'wp_write', arguments: { site: 'shop', args: ['plugin', 'install', 'x'] } });
  await started.promise;
  const done = quit();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(ended(), false);
  gate.resolve();
  assert.match(JSON.stringify(await call), /fertig/);
  await done;
  assert.equal(await findService(paths), null);
});

test('a change goes on even when the one who asked for it is gone', async (t) => {
  const { assistant, quit, ended } = await startApp(t);
  assistant.config.update((c) => c.sites.push(shop));
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  assistant.wordpress.wp = async () => {
    started.resolve();
    await gate.promise;
    return { code: 0, stdout: Buffer.alloc(0), stderr: '', timedOut: false, truncated: false };
  };
  const change = assistant.write('shop', ['plugin', 'install', 'x']);
  await started.promise;
  const done = quit();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(ended(), false);
  gate.resolve();
  await Promise.all([change, done]);
});

test('sites, folders and settings through the window', async (t) => {
  const { assistant, ask, value, passwords } = await startApp(t);
  assistant.config.update((c) => c.sites.push({ ...shop, kind: 'live', access: 'read' }));
  await value('site-access', { site: 'shop', access: 'write' });
  assert.equal((await value('state')).sites[0].access, 'write');
  assert.equal((await value('site-kind', { site: 'shop', kind: 'test' })).access, 'write');
  assert.equal((await value('site-kind', { site: 'shop', kind: 'live' })).access, 'read');
  await value('site-password', { site: 'shop', password: 'geheim' });
  assert.equal(passwords.get('shop'), 'geheim');
  assert.ok(!JSON.stringify(await value('state')).includes('geheim'));

  const homeFolder = WINDOWS ? 'USERPROFILE' : 'HOME';
  const before = process.env[homeFolder];
  process.env[homeFolder] = tempDir(t);
  t.after(() => (process.env[homeFolder] = before));
  const folder = path.join(os.homedir(), '.cache');
  fs.mkdirSync(folder);
  assert.match((await ask('folder-add', { folder: os.homedir() }) as { error: string }).error, /einzelnen Ordner/);
  assert.match((await ask('folder-add', { folder }) as { error: string }).error, /Versteckte Ordner/);
  const media = tempDir(t);
  fs.writeFileSync(path.join(media, 'a.png'), 'x');
  await value('folder-add', { folder: media });
  await value('folder-add', { folder: media });
  assert.deepEqual(await value('folders'), [{ folder: media, exists: true, problem: null, files: 1, more: false, newest: ['a.png'] }]);
  fs.rmSync(media, { recursive: true });
  assert.deepEqual(await value('folders'), [{ folder: media, exists: false, problem: null, files: 0, more: false, newest: [] }]);
  await value('folder-remove', { folder: media });
  assert.deepEqual(await value('folders'), []);

  await value('keep-backups', { count: 25 });
  assert.equal((await value('state')).keepBackups, 25);
  assert.equal((await ask('keep-backups', { count: 0 })).ok, false);
  await value('site-remove', { site: 'shop', backups: false });
  assert.deepEqual((await value('state')).sites, []);
  assert.equal(passwords.size, 0);
});

test('problems are explained in German, with a way out', async (t) => {
  const { assistant, ask } = await startApp(t);
  const error = async (action: string, input: unknown) => (await ask(action, input)) as { ok: boolean; error: string; problem?: string };
  assert.match((await error('backups', { site: 'weg' })).error, /gibt es nicht/);
  assert.match((await error('gibtsnicht', {})).error, /Unbekannte Anfrage/);
  assert.match((await error('constructor', {})).error, /Unbekannte Anfrage/);
  assert.match((await error('site-access', { site: 'x', access: 'root' })).error, /Ungültige Anfrage/);
  assert.match((await error('connect-scan', { name: ' ', ssh: { host: 'a', auth: 'key' } })).error, /Nicht gültig: der Name\./);
  assert.match((await error('connect-scan', { name: 'x', ssh: { host: '-oProxyCommand=x', port: 0, auth: 'key' } })).error, /Nicht gültig: der Server .*, der Port\./);
  assert.match((await error('connect-scan', { name: 'x', ssh: { host: 'a', auth: 'key', identityFile: '~/gibt/es/nicht' } })).error, /Schlüsseldatei gibt es nicht/);
  assert.match((await error('connect-login', { id: 'x', fingerprint: 'y' })).error, /noch einmal/);
  assistant.config.update((c) => c.sites.push({ ...shop, ssh: { host: '127.0.0.1', port: 1, auth: 'key' } }));
  const down = await error('site-check', { site: 'shop' });
  assert.equal(down.ok, false);
  assert.ok(down.problem);
});
