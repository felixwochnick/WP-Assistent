/** The way through the window: `wp-assistant --app` as the desktop app starts it. Puts the database back ("alone-"). */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { test, type TestContext } from 'node:test';
import type { ActionInput, ActionName, ActionOutput, Answer } from '../src/api.js';
import { instance, keyring, program } from './setup.js';

async function startApp(t: TestContext) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'a-'));
  const secret = crypto.randomBytes(24).toString('hex');
  const child = spawn(program[0]!, [...program.slice(1), '--app'], { env: { ...process.env, WP_ASSISTANT_HOME: home, WP_ASSISTANT_UI_SECRET: secret }, stdio: ['pipe', 'pipe', 'inherit'] });
  const exit = new Promise<number | null>((resolve) => child.once('exit', resolve));
  const quit = () => {
    child.stdin.end();
    return exit;
  };
  t.after(async () => {
    await quit();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const line = await readline.createInterface(child.stdout)[Symbol.asyncIterator]().next();
  const { event, url } = JSON.parse(line.value as string) as { event: string; url: string };
  assert.equal(event, 'ready');
  let answers = '';
  const ask = async <K extends ActionName>(action: K, input: ActionInput<K>) => {
    const res = await fetch(`${url}/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wp-assistant-secret': secret }, body: JSON.stringify(input ?? {}) });
    const text = await res.text();
    answers += text;
    return JSON.parse(text) as Answer<ActionOutput<K>>;
  };
  const value = async <K extends ActionName>(action: K, input: ActionInput<K>): Promise<ActionOutput<K>> => {
    const r = await ask(action, input);
    if (!r.ok) throw new Error(`${action}: ${r.error}`);
    return r.value;
  };
  return { home, ask, value, quit, answers: () => answers };
}

const { site: direct, dockerHost: host } = instance;

test('connects a live site with a password, changes it and puts it back', async (t) => {
  const { home, ask, value, quit, answers } = await startApp(t);
  const ssh = { host: direct.host, port: direct.port, user: direct.user, auth: 'password' };
  const scan = await value('connect-scan', { name: `Kundenseite ${crypto.randomBytes(3).toString('hex')}`, ssh });
  assert.match(scan.fingerprint, /^SHA256:/);
  const { id, fingerprint } = scan;

  const wrong = await ask('connect-login', { id, fingerprint, password: 'falsch' });
  assert.ok(!wrong.ok && wrong.problem === 'login', JSON.stringify(wrong));
  assert.equal(await keyring.get(id), null);
  const found = await value('connect-login', { id, fingerprint, password: direct.password });
  assert.deepEqual(found.installations.map((i) => i.path), [instance.wpPath]);
  const { site, check } = await value('connect-finish', { id, kind: 'live', path: `${instance.wpPath}/`, command: found.wp[0]! });
  assert.deepEqual([site.access, site.wp.path, check.url], ['read', instance.wpPath, instance.url]);
  await value('connect-abort', { id }); // too late: the site is connected
  assert.equal(await keyring.get(id), direct.password);

  const { plugins, themes } = await value('site-extensions', { site: id });
  assert.ok(plugins.length && themes.some((x) => x.status === 'active'));
  assert.ok(plugins.every((p) => p.title && p.version !== undefined));

  // A change by the command line next to the open window, as Claude's would be
  await value('site-access', { site: id, access: 'write' });
  const { Assistant } = await import('../src/assistant.js');
  const { resolvePaths } = await import('../src/paths.js');
  const other = new Assistant({ paths: resolvePaths({ WP_ASSISTANT_HOME: home }), askpass: [...program, 'askpass'] });
  const option = `wpa_${crypto.randomBytes(4).toString('hex')}`;
  const { backup } = await other.write(id, ['option', 'update', option, '1']);
  assert.deepEqual((await value('backups', { site: id })).map((b) => b.id), [backup]);
  const before = await value('backup-restore', { site: id, backup: backup! });
  assert.notEqual((await other.read(id, ['option', 'get', option])).exitCode, 0, 'the change is undone');
  assert.deepEqual((await value('backups', { site: id })).map((b) => b.id), [before.id, backup]);
  assert.deepEqual((await value('journal', { limit: 10 })).map((e) => [e.action, e.ok]), [['wp_read', false], ['restore', true], ['wp_write', true]]);

  await value('site-remove', { site: id, backups: true });
  assert.equal(await keyring.get(id), null);
  assert.equal(await quit(), 0);
  assert.ok(!answers().includes(direct.password), 'the password is in no answer');
  for (const file of fs.readdirSync(home, { recursive: true, withFileTypes: true })) {
    if (file.isFile()) assert.ok(!fs.readFileSync(path.join(file.parentPath, file.name)).includes(direct.password), file.name);
  }
});

test('connects a site in a container with a key; stopping in between leaves nothing behind', async (t) => {
  const { value, quit } = await startApp(t);
  const ssh = { host: host.host, port: host.port, user: host.user, auth: 'key', identityFile: host.keyFile };
  const { id, fingerprint } = await value('connect-scan', { name: 'Test im Container', ssh });
  const found = await value('connect-login', { id, fingerprint });
  assert.deepEqual(found.installations, []);
  assert.ok(found.containers.some((c) => c.name === host.container));
  const docker = { command: found.docker[0]!, container: host.container };
  const inside = await value('connect-look', { id, docker });
  const { site } = await value('connect-finish', { id, kind: 'test', path: inside.installations[0]!.path, command: inside.wp[0]!, docker });
  assert.deepEqual([site.access, site.docker], ['write', { ...docker, user: 'www-data' }]);
  assert.equal((await value('site-check', { site: site.id })).url, instance.url);
  const key = await value('key-scan', { site: site.id });
  await value('key-trust', { site: site.id, fingerprint: key.fingerprint });
  await value('site-check', { site: site.id });

  const second = await value('connect-scan', { name: 'Abgebrochen', ssh: { host: direct.host, port: direct.port, user: direct.user, auth: 'password' } });
  await value('connect-login', { id: second.id, fingerprint: second.fingerprint, password: direct.password });
  assert.equal(await keyring.get(second.id), direct.password);
  await quit(); // the window is closed in the middle of it
  assert.equal(await keyring.get(second.id), null);
});
