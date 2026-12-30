import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Clients } from '../src/clients.js';
import { tempDir } from './helpers.js';

const STDIO = ['/opt/WP Assistent/wp-assistant-app', 'mcp-stdio'];

/** A home folder with Claude Desktop and a `claude` that writes down how it is called and changes its file. */
function computer(t: TestContext) {
  const home = tempDir(t);
  const desktop = path.join(home, '.config/Claude/claude_desktop_config.json');
  fs.mkdirSync(path.dirname(desktop), { recursive: true });
  const bin = path.join(home, '.local/bin/claude');
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.writeFileSync(
    bin,
    `#!${process.execPath}
const fs = require('fs'), file = process.env.HOME + '/.claude.json', args = process.argv.slice(2);
fs.appendFileSync(process.env.HOME + '/calls', JSON.stringify(args) + '\\n');
const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
data.mcpServers ??= {};
const name = args[4];
if (args[1] === 'remove') delete data.mcpServers[name];
else if (data.mcpServers[name]) { console.error('MCP server ' + name + ' already exists'); process.exit(1); }
else data.mcpServers[name] = { type: 'stdio', command: args[6], args: args.slice(7), env: {} };
fs.writeFileSync(file, JSON.stringify(data));
`,
    { mode: 0o755 },
  );
  const clients = new Clients({ stdio: STDIO, home, env: { PATH: '/usr/bin' }, platform: 'linux' });
  const state = (id: string) => clients.status().find((c) => c.id === id)!;
  const calls = () => fs.readFileSync(path.join(home, 'calls'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]);
  return { home, desktop, bin, clients, state, calls };
}

test('Claude Desktop: only our entry changes, and the previous file is kept', async (t) => {
  const { desktop, clients, state } = computer(t);
  const before = '{\n\t"globalShortcut": "Alt+C",\n\t"mcpServers": {\n\t\t"notes": { "command": "npx", "args": ["notes"], "env": { "KEY": "x" } }\n\t}\n}\n';
  fs.writeFileSync(desktop, before, { mode: 0o640 });
  assert.equal(state('claude-desktop').state, 'off');
  await clients.connect('claude-desktop');
  const after = fs.readFileSync(desktop, 'utf8');
  assert.deepEqual(JSON.parse(after), { globalShortcut: 'Alt+C', mcpServers: { notes: { command: 'npx', args: ['notes'], env: { KEY: 'x' } }, 'wp-assistant': { command: STDIO[0], args: ['mcp-stdio'] } } });
  assert.match(after, /^\{\n\t"globalShortcut"/, 'indented as before');
  assert.equal(fs.statSync(desktop).mode & 0o777, 0o640);
  assert.equal(fs.readFileSync(`${desktop}.bak`, 'utf8'), before);
  assert.equal(state('claude-desktop').state, 'connected');
  await clients.disconnect('claude-desktop');
  assert.deepEqual(JSON.parse(fs.readFileSync(desktop, 'utf8')), JSON.parse(before));
  await clients.disconnect('claude-desktop'); // nothing to do
});

test('Claude Desktop: numbers of other entries stay as they are written', async (t) => {
  const { desktop, clients } = computer(t);
  fs.writeFileSync(desktop, '{"mcpServers": {"notes": {"command": "npx", "env": {"ID": 12345678901234567890}, "timeout": 1.0}}, "scale": 1e3, "list": [0.10, 5]}');
  await clients.connect('claude-desktop');
  const text = fs.readFileSync(desktop, 'utf8');
  for (const number of ['12345678901234567890', '1.0', '1e3', '0.10', '5']) assert.match(text, new RegExp(`[ \\[]${number}[,\\n]`), text);
});

test('Claude Desktop: started for the first time, no file yet', async (t) => {
  const { desktop, clients, state } = computer(t);
  await clients.connect('claude-desktop');
  assert.equal(state('claude-desktop').state, 'connected');
  assert.equal(fs.statSync(desktop).mode & 0o777, 0o600);
});

test('Claude Desktop: gets the variables that say where the files are', async (t) => {
  const { home, desktop } = computer(t);
  const config = path.join(home, '.config');
  fs.writeFileSync(desktop, '{"mcpServers":{"wp-assistant":{"command":"/old","args":["mcp-stdio"],"env":{"A":"b"}}}}');
  await new Clients({ stdio: STDIO, home, env: { PATH: '/usr/bin', XDG_CONFIG_HOME: config }, platform: 'linux' }).connect('claude-desktop');
  assert.deepEqual(JSON.parse(fs.readFileSync(desktop, 'utf8')).mcpServers['wp-assistant'], { command: STDIO[0], args: ['mcp-stdio'], env: { A: 'b', XDG_CONFIG_HOME: config } });
});

test('Claude Desktop: a file that is not understood is never written', async (t) => {
  const { desktop, clients, state } = computer(t);
  for (const text of ['{ // mein Kommentar\n "mcpServers": {} }', '{"mcpServers": []}', '[]', '{"mcpServers": {']) {
    fs.writeFileSync(desktop, text);
    assert.equal(state('claude-desktop').state, 'error', text);
    await assert.rejects(clients.connect('claude-desktop'), /nicht verändert/);
    await assert.rejects(clients.disconnect('claude-desktop'), /nicht verändert/);
    assert.equal(fs.readFileSync(desktop, 'utf8'), text);
  }
  assert.deepEqual(fs.readdirSync(path.dirname(desktop)), ['claude_desktop_config.json'], 'nothing left over');
});

test('Claude Desktop: a link to the file stays a link', async (t) => {
  const { home, desktop, clients } = computer(t);
  const real = path.join(home, 'dotfiles.json');
  fs.writeFileSync(real, '{}');
  fs.symlinkSync(real, desktop);
  await clients.connect('claude-desktop');
  assert.ok(fs.lstatSync(desktop).isSymbolicLink());
  assert.ok(JSON.parse(fs.readFileSync(real, 'utf8')).mcpServers['wp-assistant']);
});

test('entries of another place are renewed, entries of other programs replaced only on request', async (t) => {
  const { desktop, clients, state } = computer(t);
  const write = (entry: unknown) => fs.writeFileSync(desktop, JSON.stringify({ mcpServers: { 'wp-assistant': entry } }));
  write({ command: '/tmp/alt/wp-assistant', args: ['mcp-stdio'], env: { WP_ASSISTANT_HOME: '/x' } });
  assert.deepEqual([state('claude-desktop').state, state('claude-desktop').detail], ['outdated', '/tmp/alt/wp-assistant']);
  await clients.connect('claude-desktop');
  assert.deepEqual(JSON.parse(fs.readFileSync(desktop, 'utf8')).mcpServers['wp-assistant'], { env: { WP_ASSISTANT_HOME: '/x' }, command: STDIO[0], args: ['mcp-stdio'] });
  write({ type: 'http', url: 'https://example.org/mcp' });
  assert.deepEqual([state('claude-desktop').state, state('claude-desktop').detail], ['other', 'https://example.org/mcp']);
  await assert.rejects(clients.disconnect('claude-desktop'), /anderen Programm/);
  await clients.connect('claude-desktop');
  assert.deepEqual(JSON.parse(fs.readFileSync(desktop, 'utf8')).mcpServers['wp-assistant'], { command: STDIO[0], args: ['mcp-stdio'] });
});

test('Claude Code: registered through its command line', async (t) => {
  const { home, clients, state, calls } = computer(t);
  assert.deepEqual([state('claude-code').installed, state('claude-code').state], [true, 'off']);
  await clients.connect('claude-code');
  assert.deepEqual(calls(), [['mcp', 'add', '--scope', 'user', 'wp-assistant', '--', ...STDIO]]);
  assert.equal(state('claude-code').state, 'connected');
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { 'wp-assistant': { command: '/alt', args: ['mcp-stdio'] } } }));
  assert.equal(state('claude-code').state, 'outdated');
  await clients.connect('claude-code');
  assert.equal(state('claude-code').state, 'connected');
  await clients.disconnect('claude-code');
  assert.equal(state('claude-code').state, 'off');
});

test('Claude Code: when the new entry is refused, it says that the old one is gone', async (t) => {
  const { home, bin, clients, state } = computer(t);
  const file = path.join(home, '.claude.json');
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { 'wp-assistant': { command: '/alt', args: ['mcp-stdio'] } } }));
  fs.writeFileSync(bin, fs.readFileSync(bin, 'utf8').replace("if (args[1] === 'remove')", "if (args[1] === 'add') { console.error('kaputt'); process.exit(1); }\nif (args[1] === 'remove')"));
  await assert.rejects(clients.connect('claude-code'), /kaputt.*bisherige Eintrag ist schon entfernt/);
  assert.equal(state('claude-code').state, 'off');
  await assert.rejects(clients.connect('claude-code'), (err: Error) => /kaputt/.test(err.message) && !/entfernt/.test(err.message));
});

test('programs that are not there or fail are explained', async (t) => {
  const { home, bin, clients, state } = computer(t);
  fs.writeFileSync(bin, '#!/bin/sh\necho "kaputt" >&2\nexit 1\n');
  await assert.rejects(clients.connect('claude-code'), /kaputt/);
  fs.rmSync(bin);
  fs.rmSync(path.join(home, '.config/Claude'), { recursive: true });
  assert.deepEqual([state('claude-code').installed, state('claude-desktop').installed], [false, false]);
  await assert.rejects(clients.connect('claude-code'), /nicht gefunden/);
  await assert.rejects(clients.connect('claude-desktop'), /nicht gefunden/);
});
