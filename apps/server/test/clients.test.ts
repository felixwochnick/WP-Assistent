import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { AGENTS } from '../src/agents.js';
import { Clients } from '../src/clients.js';
import { readEntry } from '../src/config-file.js';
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
  assert.ok(after.startsWith(before.slice(0, before.indexOf('\n\t}\n}'))), 'what was there stands there as before');
  assert.equal(fs.statSync(desktop).mode & 0o777, 0o640);
  assert.equal(fs.readFileSync(`${desktop}.bak`, 'utf8'), before);
  assert.equal(state('claude-desktop').state, 'connected');
  await clients.disconnect('claude-desktop');
  assert.equal(fs.readFileSync(desktop, 'utf8'), before);
  await clients.disconnect('claude-desktop'); // nothing to do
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
  write({ command: STDIO[0], args: ['mcp-stdio'], disabled: true });
  assert.equal(state('claude-desktop').state, 'off', 'switched off there');
  await clients.connect('claude-desktop');
  assert.equal(state('claude-desktop').state, 'connected');
  write({ type: 'http', url: 'https://example.org/mcp', env: { SECRET: 'of another program' } });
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

const HEAD = '// my settings\n{\n  "theme": "x", // nice\n';
const OTHERS: Record<string, { file: string; before: string; entry: unknown }> = {
  codex: {
    file: '.codex/config.toml',
    before: 'model = "x"\n\n[mcp_servers.docs]\ncommand = "npx" # docs\n',
    entry: { command: STDIO[0], args: ['mcp-stdio'], startup_timeout_sec: 30, tool_timeout_sec: 3000 },
  },
  cursor: { file: '.cursor/mcp.json', before: `${HEAD}  "mcpServers": {\n    "docs": { "url": "https://example.org" },\n  },\n}\n`, entry: { type: 'stdio', command: STDIO[0], args: ['mcp-stdio'] } },
  copilot: { file: '.copilot/mcp-config.json', before: '{\n  "mcpServers": {\n    "docs": {}\n  }\n}', entry: { type: 'local', command: STDIO[0], args: ['mcp-stdio'], tools: ['*'], timeout: 3_000_000 } },
  antigravity: { file: '.gemini/config/mcp_config.json', before: '{"mcpServers":{"docs":{}}}', entry: { command: STDIO[0], args: ['mcp-stdio'], timeoutSeconds: 3000 } },
  gemini: { file: '.gemini/settings.json', before: `${HEAD}  "mcpServers": { "docs": {} }\n}\n`, entry: { command: STDIO[0], args: ['mcp-stdio'], timeout: 3_000_000 } },
  zed: { file: '.config/zed/settings.json', before: `${HEAD}  "context_servers": {\n    "docs": {}\n  }\n}\n`, entry: { command: STDIO[0], args: ['mcp-stdio'], timeout: 600 } },
  opencode: { file: '.config/opencode/opencode.jsonc', before: `${HEAD}  "mcp": {\n    "docs": {}\n  }\n}\n`, entry: { type: 'local', command: STDIO, timeout: 3_000_000 } },
  cline: { file: '.cline/data/settings/cline_mcp_settings.json', before: '{\n  "mcpServers": {\n    "docs": {}\n  }\n}\n', entry: { type: 'stdio', command: STDIO[0], args: ['mcp-stdio'], timeout: 3000 } },
  devin: { file: '.config/devin/mcp_config.json', before: '{\n  "mcpServers": {\n    "docs": {}\n  }\n}\n', entry: { command: STDIO[0], args: ['mcp-stdio'] } },
};

test('every other agent: only our entry comes and goes, and it looks as the agent wants it', async (t) => {
  assert.deepEqual(AGENTS.map((a) => a.id).sort(), ['claude-code', 'claude-desktop', ...Object.keys(OTHERS)].sort());
  for (const [id, { file: name, before, entry }] of Object.entries(OTHERS)) {
    const { home, clients, state } = computer(t);
    const { format, servers } = AGENTS.find((a) => a.id === id)!;
    const file = path.join(home, name);
    const written = () => readEntry(fs.readFileSync(file, 'utf8'), format, [...servers, 'wp-assistant']);
    assert.deepEqual([state(id).installed, state(id).state], [false, 'off'], id);
    if (id === 'gemini') fs.copyFileSync(path.join(home, '.local/bin/claude'), path.join(home, '.local/bin/gemini'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    assert.equal(state(id).installed, true, id);

    await clients.connect(id); // there is no file yet
    assert.deepEqual([written(), state(id).state, fs.statSync(file).mode & 0o777], [entry, 'connected', 0o600], id);

    fs.writeFileSync(file, before);
    await clients.connect(id);
    assert.deepEqual([written(), state(id).state], [entry, 'connected'], id);
    assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), before, id);
    assert.deepEqual([(await new Clients({ stdio: ['/new', 'mcp-stdio'], home, env: {}, platform: 'linux' }).connect(id)).state, state(id).state, state(id).detail], ['connected', 'outdated', '/new'], id);
    await clients.disconnect(id);
    assert.equal(fs.readFileSync(file, 'utf8'), before, id);

    fs.writeFileSync(file, '{ [broken');
    assert.equal(state(id).state, 'error', id);
    await assert.rejects(clients.connect(id), /nicht verändert/);
    assert.equal(fs.readFileSync(file, 'utf8'), '{ [broken', id);
  }
});

test('what the person has set in our entry stays when it is renewed', async (t) => {
  const { home, clients } = computer(t);
  const file = path.join(home, '.codex/config.toml');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, '[mcp_servers.wp-assistant]\ncommand = "/old"\nargs = ["mcp-stdio"]\nenabled = false\ntool_timeout_sec = 99\n\n[mcp_servers.wp-assistant.tools.wp_read]\napproval_mode = "approve"\n');
  await clients.connect('codex');
  assert.deepEqual(readEntry(fs.readFileSync(file, 'utf8'), 'toml', ['mcp_servers', 'wp-assistant']), {
    command: STDIO[0], args: ['mcp-stdio'], startup_timeout_sec: 30, tool_timeout_sec: 99, tools: { wp_read: { approval_mode: 'approve' } },
  });
  const opencode = path.join(home, '.config/opencode/opencode.json');
  fs.mkdirSync(path.dirname(opencode));
  fs.writeFileSync(opencode, '{"mcp":{"wp-assistant":{"type":"local","command":["/old","mcp-stdio"],"environment":{"A":"b"}}}}');
  await clients.connect('opencode');
  assert.deepEqual(JSON.parse(fs.readFileSync(opencode, 'utf8')).mcp['wp-assistant'], { type: 'local', command: STDIO, timeout: 3_000_000, environment: { A: 'b' } });
});

test('an entry to copy by hand, for every agent', (t) => {
  const { clients } = computer(t);
  assert.match(clients.example('codex'), /^\[mcp_servers\.wp-assistant\]\ncommand = "\/opt\/WP Assistent\/wp-assistant-app"\n/);
  assert.deepEqual(JSON.parse(clients.example('claude-desktop')), { mcpServers: { 'wp-assistant': { command: STDIO[0], args: ['mcp-stdio'] } } });
  assert.throws(() => clients.example('nobody'), /Möglich sind: claude-desktop, /);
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
