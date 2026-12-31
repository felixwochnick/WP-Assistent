import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ConfigStore, newSite } from '../src/config.js';
import { inTerminal, noTerminal, plainEnv, tempDir } from './helpers.js';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));

/** A live site and the command line, once through a pipe and once in a terminal. */
function computer(t: TestContext) {
  const home = tempDir(t);
  const store = new ConfigStore(`${home}/config/sites.json`);
  store.update((c) => c.sites.push(newSite({ id: 'laden', name: 'Laden', kind: 'live', ssh: { host: 'ssh.invalid', auth: 'key' }, wp: { path: '/srv/www', command: ['wp'] } })));
  const env = { ...plainEnv(home), WP_ASSISTANT_HOME: home };
  return {
    config: () => store.read(),
    site: () => store.site('laden'),
    pipe: (args: string[], input = 'j\n') =>
      new Promise<{ code: number | null; out: string }>((resolve) => {
        const child = spawn(process.execPath, [cli, ...args], { env });
        let out = '';
        for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (out += d));
        child.stdin.end(input);
        child.on('close', (code) => resolve({ code, out }));
      }),
    terminal: (args: string[], input = 'j', more = {}) => inTerminal([process.execPath, cli, ...args], { ...env, ...more }, (text) => (/\[j\/N\] ?$/.test(text) ? input : undefined)),
  };
}

const RELEASES = [
  ['site', 'access', 'laden', 'write'], ['site', 'kind', 'laden', 'test'], ['site', 'remove', 'laden', '--backups'], ['backup', 'restore', 'laden', '20260101-000000-000'], ['folder', 'add', path.dirname(process.execPath)],
];
/** These would ask the server first, which is not there. */
const CONNECTING = [
  ['site', 'trust', 'laden', '--fingerprint', 'SHA256:x'],
  // The same site once more, as one that agents may change without a backup
  ['site', 'add', 'Laden 2', '--host', 'ssh.invalid', '--path', '/srv/www', '--test', '--fingerprint', 'SHA256:x'], ['site', 'add', 'Laden 2', '--host', 'ssh.invalid', '--path', '/srv/www'],
];

test('nothing that protects a live site can be switched off without a person', async (t) => {
  const { config, pipe } = computer(t);
  const before = config();
  await Promise.all([...RELEASES, ...CONNECTING].flatMap((args) => [
    pipe(args).then((r) => assert.match(`${r.code} ${r.out}`, /^1 Das muss jemand in einem Terminal bestätigen/)),
    pipe([...args, '--yes']).then((r) => assert.match(`${r.code} ${r.out}`, /^1 Das muss jemand/)),
  ]));
  assert.deepEqual(config(), before);
  assert.match((await pipe(CONNECTING.at(-1)!)).out, /Mit --live geht es auch so/);
});

test('nor in the terminal of an agent, nor when the person says no', { skip: noTerminal }, async (t) => {
  const { config, terminal } = computer(t);
  const before = config();
  await Promise.all([
    ...[...RELEASES, ...CONNECTING].map((args) => terminal([...args, '--yes'], 'j', { CLAUDECODE: '1' }).then((r) => assert.match(`${r.code} ${r.out}`, /^1 \s*Das entscheidet ein Mensch, nicht ein Agent \(Claude Code\)/))),
    ...RELEASES.map((args) => terminal(args, 'n').then((r) => assert.match(`${r.code} ${r.out}`, /^1 \s*.*\[j\/N\]/))),
  ]);
  assert.deepEqual(config(), before);
});

test('a person in a terminal can, and what makes a site safer needs no question', { skip: noTerminal }, async (t) => {
  const { site, pipe, terminal } = computer(t);
  const yes = await terminal(['site', 'access', 'laden', 'write']);
  assert.match(`${yes.code} ${yes.out}`, /^0 \s*„Laden“ ist live\. Dürfen Agenten sie ändern\?[^]*jetzt ändern/);
  assert.equal(site().access, 'write');
  assert.equal((await pipe(['site', 'access', 'laden', 'read'])).code, 0);
  assert.equal(site().access, 'read');
  assert.match((await terminal(['site', 'kind', 'laden', 'test'])).out, /als Test eingeordnet/);
  assert.equal((await pipe(['site', 'access', 'laden', 'write'])).code, 0, 'a test site');
  assert.match((await pipe(['site', 'kind', 'laden', 'live'])).out, /als Live eingeordnet\. Agenten dürfen nur lesen/);
});
