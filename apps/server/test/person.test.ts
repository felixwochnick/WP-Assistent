import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test, type TestContext } from 'node:test';
import { ConfigStore, newSite } from '../src/config.js';
import { tempDir } from './helpers.js';

const cli = new URL('../src/cli.js', import.meta.url).pathname;

/** A live site and the command line, once through a pipe and once in a terminal (`script` makes one). */
function computer(t: TestContext) {
  const home = tempDir(t);
  const store = new ConfigStore(`${home}/config/sites.json`);
  store.update((c) => c.sites.push(newSite({ id: 'laden', name: 'Laden', kind: 'live', ssh: { host: 'ssh.invalid', auth: 'key' }, wp: { path: '/srv/www', command: ['wp'] } })));
  const start = (command: string, args: string[], input: string, more: Record<string, string>) =>
    new Promise<{ code: number | null; out: string }>((resolve) => {
      const child = spawn(command, args, { env: { PATH: process.env.PATH!, HOME: home, WP_ASSISTANT_HOME: home, SHELL: '/bin/sh', ...more } });
      let out = '';
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => {
        out += d;
        if (/\[j\/N\] $/.test(out)) child.stdin.end(input); // an answer that comes before the question would end the terminal too early
      });
      if (command !== 'script') child.stdin.end(input);
      child.on('close', (code) => resolve({ code, out }));
    });
  return {
    config: () => store.read(),
    site: () => store.site('laden'),
    pipe: (args: string[], input = 'j\n', env = {}) => start(process.execPath, [cli, ...args], input, env),
    terminal: (args: string[], input = 'j\n', env = {}) => start('script', ['-qec', [process.execPath, cli, ...args].map((a) => `'${a}'`).join(' '), '/dev/null'], input, env),
  };
}

const RELEASES = [
  ['site', 'access', 'laden', 'write'], ['site', 'kind', 'laden', 'test'], ['site', 'remove', 'laden', '--backups'], ['backup', 'restore', 'laden', '20260101-000000-000'], ['folder', 'add', '/usr/share'],
];
/** These would ask the server first, which is not there. */
const CONNECTING = [
  ['site', 'trust', 'laden', '--fingerprint', 'SHA256:x'],
  // The same site once more, as one that agents may change without a backup
  ['site', 'add', 'Laden 2', '--host', 'ssh.invalid', '--path', '/srv/www', '--test', '--fingerprint', 'SHA256:x'], ['site', 'add', 'Laden 2', '--host', 'ssh.invalid', '--path', '/srv/www'],
];

test('nothing that protects a live site can be switched off without a person', async (t) => {
  const { config, pipe, terminal } = computer(t);
  const before = config();
  await Promise.all([...RELEASES, ...CONNECTING].flatMap((args) => [
    pipe(args).then((r) => assert.match(`${r.code} ${r.out}`, /^1 Das muss jemand in einem Terminal bestätigen/)),
    pipe([...args, '--yes']).then((r) => assert.match(`${r.code} ${r.out}`, /^1 Das muss jemand/)),
    terminal([...args, '--yes'], 'j\n', { CLAUDECODE: '1' }).then((r) => assert.match(`${r.code} ${r.out}`, /^1 Das entscheidet ein Mensch, nicht ein Agent \(Claude Code\)/)),
  ]));
  await Promise.all(RELEASES.map((args) => terminal(args, 'n\n').then((r) => assert.match(`${r.code} ${r.out}`, /^1 .*\[j\/N\]/))));
  assert.deepEqual(config(), before);
  assert.match((await pipe(CONNECTING.at(-1)!)).out, /Mit --live geht es auch so/);
});

test('a person in a terminal can, and what makes a site safer needs no question', async (t) => {
  const { site, pipe, terminal } = computer(t);
  const yes = await terminal(['site', 'access', 'laden', 'write']);
  assert.match(`${yes.code} ${yes.out}`, /^0 „Laden“ ist live\. Dürfen Agenten sie ändern\?[^]*jetzt ändern/);
  assert.equal(site().access, 'write');
  assert.equal((await pipe(['site', 'access', 'laden', 'read'])).code, 0);
  assert.equal(site().access, 'read');
  assert.match((await terminal(['site', 'kind', 'laden', 'test'])).out, /als Test eingeordnet/);
  assert.equal((await pipe(['site', 'access', 'laden', 'write'])).code, 0, 'a test site');
  assert.match((await pipe(['site', 'kind', 'laden', 'live'])).out, /als Live eingeordnet\. Agenten dürfen nur lesen/);
});
