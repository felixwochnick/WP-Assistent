/** The whole program from outside: command line, and Claude's way through mcp-stdio. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { resolvePaths } from '../src/paths.js';
import { findService } from '../src/service.js';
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
  return { home, env, wpa, service };
}

const { site: direct, dockerHost: host } = instance;

test('connects a site with a password on the command line', async (t) => {
  const { wpa, home } = startProgram(t);
  const name = `Müllers Seite ${crypto.randomBytes(3).toString('hex')}`;
  const add = ['site', 'add', name, '--host', direct.host, '--port', String(direct.port), '--user', direct.user, '--password'];
  const no = await wpa(add, 'n\n');
  assert.equal(no.code, 1);
  assert.match(no.out, /SHA256:/);
  assert.match(no.err, /Nicht bestätigt/);
  const wrong = await wpa(add, 'j\nn\nfalsch\n');
  assert.match(wrong.err, /reine Testseite/);
  assert.match(wrong.err, /Passwort abgelehnt/);
  assert.match((await wpa([...add, '--port', 'abc'])).err, /^Nicht gültig: der Port\.$/m);
  assert.match((await wpa(['site', 'list'])).out, /Noch keine Seite/);
  const id = name.toLowerCase().replace('ü', 'ue').replaceAll(' ', '-');
  assert.equal(await keyring.get(id), null, 'a wrong password does not stay');

  const yes = await wpa([...add, '--live'], `j\n${direct.password}\n`);
  assert.equal(yes.code, 0, yes.err);
  assert.match(yes.out, /WordPress \d/);
  assert.match(yes.out, /nur lesen/);
  assert.ok(!(yes.out + yes.err).includes(direct.password));
  assert.match((await wpa(['site', 'list'])).out, new RegExp(`${id}\\t${name}\\tEcht\\tNur lesen`));
  assert.match((await wpa(['site', 'test', id])).out, /Updates:/);
  assert.equal((await wpa(['site', 'access', id, 'write'])).code, 0);
  assert.match((await wpa(['site', 'list'])).out, /Änderungen erlaubt/);
  assert.match((await wpa(['site', 'kind', id, 'test'])).out, /als Test eingeordnet. Claude darf Änderungen/);
  assert.match((await wpa(['site', 'kind', id, 'live'])).out, /als Echt eingeordnet. Claude darf nur lesen/);
  assert.equal((await wpa(['site', 'remove', id, '--yes'])).code, 0);
  assert.equal(await keyring.get(id), null, 'the password is gone with the site');
  assert.equal((await wpa(['folder', 'add', os.homedir()])).code, 1);
  assert.ok(!fs.readFileSync(path.join(home, 'config/sites.json'), 'utf8').includes(id));
});

test('Claude installs a plugin and uploads a picture', async (t) => {
  const { wpa, home, service } = startProgram(t);
  const add = await wpa(['site', 'add', 'test-2', '--host', host.host, '--port', String(host.port), '--user', host.user, '--key', host.keyFile, '--container', host.container, '--test'], 'j\n');
  assert.equal(add.code, 0, add.err);
  const pw = await wpa(['site', 'add', 'test-3', '--host', direct.host, '--port', String(direct.port), '--user', direct.user, '--password'], `j\nj\n${direct.password}\n`);
  assert.equal(pw.code, 0, pw.err);
  t.after(() => keyring.delete('test-3'));
  const folder = path.join(home, 'Bilder');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'Sommerfest.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  assert.equal((await wpa(['folder', 'add', folder])).code, 0);

  // Exactly what is in claude_desktop_config.json, with the few variables that Claude Desktop passes on (HOME, PATH, USER …;
  // the transport adds them): no address of the D-Bus and so of the keyring. XDG_RUNTIME_DIR is missing there as well, but
  // without it this test would end up in the session of the person who runs it.
  const entry = (JSON.parse((await wpa(['mcp-config'])).out) as { mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }> }).mcpServers['wp-assistant']!;
  assert.equal(entry.env.WP_ASSISTANT_HOME, home);
  assert.ok(process.env.DBUS_SESSION_BUS_ADDRESS && !entry.env.DBUS_SESSION_BUS_ADDRESS);
  assert.equal(await service(), null);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ ...entry, env: { ...entry.env, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR! }, stderr: 'inherit' }));
  t.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    assert.ok(!r.isError, r.content[0]?.text);
    return r.content[0]!.text;
  };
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
  assert.match((await wpa(['log'])).out, /upload_media .*Sommerfest\.png/);
});
