import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { SshError } from '../src/ssh.js';
import { dockerSite, inContainer, instance, keyring, keySite, passwordSite, setup } from './setup.js';

const problem = (p: string) => (err: unknown) => err instanceof SshError && err.problem === p;
const T = { timeoutMs: 30_000 };

test('the keyring keeps a password with special characters', async () => {
  const id = `k-${crypto.randomBytes(3).toString('hex')}`;
  assert.equal(await keyring.get(id), null);
  for (const password of [instance.site.password, ' ä"\'\\$(x)`%s\t ']) {
    await keyring.set(id, password);
    assert.equal(await keyring.get(id), password);
  }
  await assert.rejects(keyring.set(id, 'a\nb'), /Zeilenumbruch/);
  await keyring.delete(id);
  assert.equal(await keyring.get(id), null);
});

test('an unknown server is refused until its fingerprint is confirmed', async (t) => {
  const { assistant, paths } = setup(t);
  const site = keySite('unknown');
  await assert.rejects(assistant.ssh.exec(site, ['true'], T), problem('host-unknown'));
  const key = await assistant.ssh.scanHostKey(site);
  assert.match(key.fingerprint, /^SHA256:/);
  await assert.rejects(assistant.ssh.exec(site, ['true'], T), problem('host-unknown'), 'looking alone does not confirm');
  await assistant.ssh.trust(key);
  assert.equal((await assistant.ssh.exec(site, ['id', '-un'], T)).stdout.toString().trim(), 'www-data');
  await assistant.ssh.close(site);
  // the same server with another key: like an attacker, or a server that was set up again
  const other = path.join(paths.data, 'other');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', other]);
  const [type, value] = fs.readFileSync(`${other}.pub`, 'utf8').split(' ');
  await assistant.ssh.trust({ fingerprint: '', type: 'ED25519', lines: `[${site.ssh.host}]:${site.ssh.port} ${type} ${value}` });
  await assert.rejects(assistant.ssh.exec(site, ['true'], T), problem('host-changed'));
  await assistant.ssh.trust(key);
  await assistant.ssh.exec(site, ['true'], T);
});

test('login with a password from the keyring, which never shows up elsewhere', async (t) => {
  const { assistant, add, home } = setup(t);
  const site = await add(passwordSite('pw'));
  await assert.rejects(assistant.ssh.exec(site, ['true'], T), /kein Passwort/);
  await keyring.set(site.id, instance.site.password);

  // Look at all command lines on this computer while logins happen.
  const seen: string[] = [];
  const watch = setInterval(() => {
    for (const pid of fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p))) {
      try {
        seen.push(fs.readFileSync(`/proc/${pid}/cmdline`, 'latin1'));
      } catch { /* ended */ }
    }
  }, 15);
  for (let i = 0; i < 3; i++) {
    assert.equal((await assistant.ssh.exec(site, ['id', '-un'], T)).stdout.toString().trim(), 'www-data');
    await assistant.ssh.close(site);
  }
  clearInterval(watch);
  assert.ok(seen.some((c) => c.includes('askpass')), 'the helper was seen running');
  const secret = Buffer.from(instance.site.password).toString('latin1');
  assert.ok(!seen.some((c) => c.includes(secret)), 'not in a command line');

  assert.equal((await assistant.read(site.id, ['option', 'get', 'blogname'])).exitCode, 0);
  const files = fs.readdirSync(home, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
  assert.ok(files.length >= 3, files.join());
  for (const f of files) assert.ok(!fs.readFileSync(f).includes(instance.site.password), f);
});

test('a wrong password is tried once and explained', async (t) => {
  const { assistant, add } = setup(t);
  const site = await add(passwordSite('wrong'));
  await keyring.set(site.id, 'falsch-falsch');
  const started = Date.now();
  await assert.rejects(assistant.ssh.exec(site, ['true'], T), (err: Error) => problem('login')(err) && /Passwort abgelehnt/.test(err.message) && !err.message.includes('falsch-falsch'));
  assert.ok(Date.now() - started < 20_000);
});

test('a server that words the password question itself gets the password, too', async (t) => {
  const { assistant, add } = setup(t);
  const site = passwordSite('kbd');
  site.ssh.port = instance.site.kbdPort;
  await add(site);
  await keyring.set(site.id, instance.site.password);
  assert.equal((await assistant.ssh.exec(site, ['id', '-un'], T)).stdout.toString().trim(), 'www-data');
});

test('one wrong password is one failed login at the server, a missing one is none', async (t) => {
  const { assistant, add } = setup(t);
  for (const port of [instance.site.port, instance.site.kbdPort]) {
    // a user of its own, because the other tests log in at the same time; for ssh it makes no difference that there is none
    const user = `u${crypto.randomBytes(4).toString('hex')}`;
    const site = passwordSite(user);
    Object.assign(site.ssh, { port, user });
    await add(site);
    const failed = () => Number(inContainer('sh', '-c', `cat /var/log/sshd-*.log | grep -c "^Failed .* ${user} " || true`));
    await assert.rejects(assistant.ssh.exec(site, ['true'], T), /kein Passwort/);
    assert.equal(failed(), 0, `port ${port}`);
    await keyring.set(site.id, 'falsch');
    await assert.rejects(assistant.ssh.exec(site, ['true'], T), /Passwort abgelehnt/);
    assert.equal(failed(), 1, `port ${port}`);
  }
});

test('unreachable servers are explained', async (t) => {
  const { assistant } = setup(t);
  const site = keySite('nobody');
  site.ssh.port = 1;
  await assert.rejects(assistant.ssh.scanHostKey(site), problem('unreachable'));
  await assert.rejects(assistant.ssh.exec(site, ['true'], T), problem('unreachable'));
});

test('commands of one site share a connection', async (t) => {
  const { assistant, add } = setup(t);
  const site = await add(keySite('shared'));
  const port = async () => (await assistant.ssh.exec(site, ['sh', '-c', 'echo $SSH_CLIENT'], T)).stdout.toString();
  assert.equal(await port(), await port());
});

test('a connection that ends without a word is no result of the command', async (t) => {
  const { assistant, add } = setup(t);
  const site = await add(keySite('dropped'));
  const drop = () => assistant.ssh.exec(site, ['sh', '-c', 'kill -9 $PPID; sleep 1'], T);
  await assert.rejects(drop(), problem('lost'), 'the first command, which opens the connection');
  assert.equal((await assistant.ssh.exec(site, ['true'], T)).code, 0);
  await assert.rejects(drop(), problem('lost'), 'a command that shares it');
  // PHP ends with the same code: when it fails, but also without a word
  const php = await assistant.ssh.exec(site, ['php', '-r', 'missing();'], T);
  assert.deepEqual([php.code, /undefined function/.test(php.stderr)], [255, true]);
  assert.equal((await assistant.ssh.exec(site, ['php', '-r', 'exit(255);'], T)).code, 255);
  const sink = new PassThrough();
  assert.equal((await assistant.ssh.exec(site, ['sh', '-c', 'echo Parse error; exit 255'], { ...T, sink })).code, 255);
  assert.equal(String(sink.read()), 'Parse error\n');
});

test('closing the connection of one site does not break off what runs on another one', async (t) => {
  const { assistant, add } = setup(t);
  // the same server and user, so both use one connection
  const [busy, other] = [await add(keySite('busy')), await add(keySite('other'))];
  const client = async () => (await assistant.ssh.exec(busy, ['sh', '-c', 'echo $SSH_CLIENT'], T)).stdout.toString();
  const before = await client();
  const running = assistant.ssh.exec(busy, ['sh', '-c', 'sleep 2; echo "$SSH_CLIENT"'], T);
  await new Promise((r) => setTimeout(r, 700));
  await assistant.ssh.close(other);
  assert.equal((await running).stdout.toString(), before);
  assert.notEqual(await client(), before, 'the next command logs in again');
});

test('the shell of the server passes special characters on (bash and fish)', async (t) => {
  const { assistant, add } = setup(t);
  await assistant.wordpress.checkShell(await add(keySite('bash')));
  const site = await add(dockerSite('fish'));
  assert.match((await assistant.ssh.exec(site, ['sh', '-c', 'echo $SHELL'], T)).stdout.toString(), /fish/);
  await assistant.wordpress.checkShell(site);
});

test('a command that takes too long is stopped', async (t) => {
  const { assistant, add } = setup(t);
  const site = await add(keySite('slow'));
  const started = Date.now();
  const r = await assistant.ssh.exec(site, ['sleep', '12'], { timeoutMs: 1500 });
  assert.deepEqual([r.code, r.timedOut], [null, true]);
  assert.ok(Date.now() - started < 8000);
});
