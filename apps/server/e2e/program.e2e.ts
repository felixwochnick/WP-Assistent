/** The whole program from outside: command line, and the way of an agent through mcp-stdio. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { resolvePaths } from '../src/paths.js';
import { findService } from '../src/service.js';
import { startAgent } from './app.js';
import { activating, instance, keyring, program } from './setup.js';

function startProgram(t: TestContext) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'p-'));
  const env = { ...process.env, WP_ASSISTANT_HOME: home } as Record<string, string>;
  const service = () => findService(resolvePaths(env));
  t.after(async () => {
    const s = await service();
    if (s) process.kill(s.pid);
    for (let i = 0; i < 50 && (await service()); i++) await new Promise((r) => setTimeout(r, 100));
    fs.rmSync(home, { recursive: true, force: true });
  });
  const wpa = (args: string[], input = '') =>
    new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
      const child = spawn(program[0]!, [...program.slice(1), ...args], { env });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('close', (code) => resolve({ code, out, err }));
      child.stdin.end(input);
    });
  /** A person in a terminal, who answers every question with yes and knows the password. */
  const person = (args: string[], password = '') =>
    new Promise<{ code: number | null; out: string }>((resolve) => {
      const child = spawn('script', ['-qec', [...program, ...args].map((a) => `'${a}'`).join(' '), '/dev/null'], { env: { ...env, SHELL: '/bin/sh' } });
      let out = '';
      let answered = 0;
      child.stdout.on('data', (d) => {
        out += d;
        const question = /(\[j\/N\]|Passwort:) $/.exec(out.slice(answered));
        if (!question) return;
        answered = out.length;
        child.stdin.write(question[1] === 'Passwort:' ? `${password}\n` : 'j\n');
      });
      child.on('close', (code) => resolve({ code, out }));
    });
  return { home, env, wpa, person, service };
}

const { site: direct, dockerHost: host } = instance;

test('connects a site with a password on the command line', async (t) => {
  const { wpa, person, home } = startProgram(t);
  const name = `Müllers Seite ${crypto.randomBytes(3).toString('hex')}`;
  const add = ['site', 'add', name, '--host', direct.host, '--port', String(direct.port), '--user', direct.user, '--password'];
  assert.match((await wpa(add, 'j\nj\n')).err, /Mit --live geht es auch so/);
  const no = await wpa([...add, '--live'], 'n\n');
  assert.equal(no.code, 1);
  assert.match(no.out, /SHA256:/);
  assert.match(no.err, /Nicht bestätigt/);
  const wrong = await wpa([...add, '--live'], 'j\nfalsch\n');
  assert.match(wrong.err, /Passwort abgelehnt/);
  assert.match((await wpa([...add, '--live', '--port', 'abc'])).err, /^Nicht gültig: der Port\.$/m);
  assert.match((await wpa(['site', 'list'])).out, /Noch keine Seite/);
  const id = name.toLowerCase().replace('ü', 'ue').replaceAll(' ', '-');
  assert.equal(await keyring.get(id), null, 'a wrong password does not stay');

  const yes = await wpa([...add, '--live'], `j\n${direct.password}\n`);
  assert.equal(yes.code, 0, yes.err);
  assert.match(yes.out, /WordPress \d/);
  assert.match(yes.out, /nur lesen/);
  assert.ok(!(yes.out + yes.err).includes(direct.password));
  assert.match((await wpa(['site', 'list'])).out, new RegExp(`${id}\\t${name}\\tLive\\tNur lesen`));
  assert.match((await wpa(['site', 'test', id])).out, /Updates:/);
  const refused = await wpa(['site', 'access', id, 'write'], 'j\n');
  assert.equal(refused.code, 1, 'on a live site only a person in a terminal');
  assert.match(refused.err, /in einem Terminal bestätigen/);
  const allowed = await person(['site', 'access', id, 'write']);
  assert.equal(allowed.code, 0, allowed.out);
  assert.match((await wpa(['site', 'list'])).out, /Änderungen erlaubt/);
  assert.match((await person(['site', 'kind', id, 'test'])).out, /als Test eingeordnet\. Agenten dürfen Änderungen/);
  assert.match((await wpa(['site', 'kind', id, 'live'])).out, /als Live eingeordnet\. Agenten dürfen nur lesen/);
  assert.equal((await wpa(['site', 'remove', id, '--yes'])).code, 0);
  assert.equal(await keyring.get(id), null, 'the password is gone with the site');
  assert.equal((await wpa(['folder', 'add', os.homedir()])).code, 1);
  assert.ok(!fs.readFileSync(path.join(home, 'config/sites.json'), 'utf8').includes(id));
});

test('an agent installs a plugin and uploads a picture', async (t) => {
  const { wpa, person, home, service } = startProgram(t);
  const add = await person(['site', 'add', 'test-2', '--host', host.host, '--port', String(host.port), '--user', host.user, '--key', host.keyFile, '--container', host.container, '--test']);
  assert.equal(add.code, 0, add.out);
  const pw = await person(['site', 'add', 'test-3', '--host', direct.host, '--port', String(direct.port), '--user', direct.user, '--password'], direct.password);
  assert.equal(pw.code, 0, pw.out);
  assert.match(pw.out, /Ist das eine Testseite.*Agenten dürfen Änderungen machen/s);
  assert.ok(!pw.out.includes(direct.password));
  t.after(() => keyring.delete('test-3'));
  const folder = path.join(home, 'Bilder');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'Sommerfest.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  assert.equal((await person(['folder', 'add', folder])).code, 0);

  assert.equal(await service(), null);
  const { entry, client, call } = await startAgent(t, (await wpa(['mcp-config'])).out);
  assert.equal(entry.env.WP_ASSISTANT_HOME, home);
  assert.equal((await client.listTools()).tools.length, 5);
  assert.match(await call('list_sites', {}), /"test-2"/);
  assert.match(await call('wp_read', { site: 'test-3', args: ['option', 'get', 'blogname'] }), /Exit code: 0/);
  assert.match(await activating(() => call('wp_write', { site: 'test-2', args: ['plugin', 'install', 'contact-form-7', '--activate'] })), /Exit code: 0/);
  assert.match(await call('wp_read', { site: 'test-2', args: ['plugin', 'get', 'contact-form-7', '--field=status'] }), /active/);

  // the service was restarted in between: the next call finds the new one
  const first = await service();
  process.kill(first!.pid);
  while (await service()) await new Promise((r) => setTimeout(r, 50));
  const files = JSON.parse(await call('list_media_files', { query: 'sommer' })) as { files: { file: string }[] };
  const up = JSON.parse(await call('upload_media', { site: 'test-2', file: files.files[0]!.file, alt: 'Ein Test' })) as { url: string; name: string };
  assert.equal(up.name, 'sommerfest.png');
  assert.equal((await fetch(up.url)).status, 200);
  assert.notEqual((await service())?.pid, first?.pid);
  assert.match((await wpa(['log'])).out, /Claude Desktop.*upload_media .*Sommerfest\.png/);
});
