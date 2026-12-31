import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { AGENTS } from '../src/agents.js';
import { Clients, cmdQuote } from '../src/clients.js';
import { readEntry } from '../src/config-file.js';
import { permissions, tempDir, WINDOWS, writeProgram } from './helpers.js';

const STDIO = ['/opt/WP Assistent/wp-assistant-app', 'mcp-stdio'];
/** Programs can only be started with the names of the system that the tests run on. */
const platform = WINDOWS ? 'win32' : 'linux';
const CLAUDE = WINDOWS ? 'AppData/Roaming/Claude' : '.config/Claude';

/** A home folder with Claude Desktop and a `claude` that writes down how it is called and changes its file. */
function computer(t: TestContext) {
  const home = tempDir(t);
  const desktop = path.join(home, CLAUDE, 'claude_desktop_config.json');
  fs.mkdirSync(path.dirname(desktop), { recursive: true });
  const bin = path.join(home, '.local/bin/claude');
  const started = writeProgram(
    bin,
    `const fs = require('fs'), file = process.env.HOME + '/.claude.json', args = process.argv.slice(2);
fs.appendFileSync(process.env.HOME + '/calls', JSON.stringify(args) + '\\n');
const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
data.mcpServers ??= {};
const name = args[4];
if (args[1] === 'remove') delete data.mcpServers[name];
else if (data.mcpServers[name]) { console.error('MCP server ' + name + ' already exists'); process.exit(1); }
else data.mcpServers[name] = { type: 'stdio', command: args[6], args: args.slice(7), env: {} };
fs.writeFileSync(file, JSON.stringify(data));
`,
  );
  const clients = new Clients({ stdio: STDIO, home, env: {}, platform, system: [] });
  const state = (id: string) => clients.status().find((c) => c.id === id)!;
  const calls = () => fs.readFileSync(path.join(home, 'calls'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]);
  return { home, desktop, bin, started, clients, state, calls };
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
  assert.equal(permissions(desktop, 0o640), 0o640);
  assert.equal(fs.readFileSync(`${desktop}.wp-assistant.bak`, 'utf8'), before);
  assert.equal(state('claude-desktop').state, 'connected');
  await clients.disconnect('claude-desktop');
  assert.equal(fs.readFileSync(desktop, 'utf8'), before);
  await clients.disconnect('claude-desktop'); // nothing to do
});

test('Claude Desktop: started for the first time, no file yet', async (t) => {
  const { desktop, clients, state } = computer(t);
  await clients.connect('claude-desktop');
  assert.equal(state('claude-desktop').state, 'connected');
  assert.equal(permissions(desktop), 0o600);
});

test('Claude Desktop: gets the variables that say where the files are', async (t) => {
  const { home, desktop } = computer(t);
  const config = path.join(home, '.config');
  const variable = WINDOWS ? 'WP_ASSISTANT_HOME' : 'XDG_CONFIG_HOME';
  fs.writeFileSync(desktop, '{"mcpServers":{"wp-assistant":{"command":"/old","args":["mcp-stdio"],"env":{"A":"b"}}}}');
  await new Clients({ stdio: STDIO, home, env: { [variable]: config }, platform, system: [] }).connect('claude-desktop');
  assert.deepEqual(JSON.parse(fs.readFileSync(desktop, 'utf8')).mcpServers['wp-assistant'], { command: STDIO[0], args: ['mcp-stdio'], env: { A: 'b', [variable]: config } });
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

test('Claude Desktop: a link that leads nowhere is not replaced by a file', async (t) => {
  const { home, desktop, clients } = computer(t);
  fs.symlinkSync(path.join(home, 'not-mounted/config.json'), desktop);
  await assert.rejects(clients.connect('claude-desktop'), /Verknüpfung, ihr Ziel fehlt: .*not-mounted/);
  assert.ok(fs.lstatSync(desktop).isSymbolicLink());
});

test('a backup copy that somebody made is not touched', async (t) => {
  const { desktop, clients } = computer(t);
  fs.writeFileSync(desktop, '{}');
  fs.writeFileSync(`${desktop}.bak`, 'from last year');
  await clients.connect('claude-desktop');
  assert.equal(fs.readFileSync(`${desktop}.bak`, 'utf8'), 'from last year');
});

test('permissions, byte order mark and encoding of the file stay as they are', async (t) => {
  const { desktop, clients, state } = computer(t);
  fs.writeFileSync(desktop, '\uFEFF{"a": "ü"}');
  for (const mode of [0o664, 0o444]) {
    fs.chmodSync(desktop, mode);
    await clients.connect('claude-desktop');
    await clients.disconnect('claude-desktop'); // the second change, when there is a copy already
    assert.equal(permissions(desktop, mode), mode);
  }
  assert.match(fs.readFileSync(desktop, 'utf8'), /^\uFEFF\{"a": "ü"/);
  const latin1 = Buffer.from('{"a": "ü"}', 'latin1');
  fs.chmodSync(desktop, 0o644);
  fs.writeFileSync(desktop, latin1);
  assert.equal(state('claude-desktop').state, 'error');
  await assert.rejects(clients.connect('claude-desktop'), /nicht verändert/);
  assert.deepEqual(fs.readFileSync(desktop), latin1);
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
  await clients.disconnect('claude-desktop');
  assert.deepEqual(JSON.parse(fs.readFileSync(desktop, 'utf8')).mcpServers, {}, 'it can be taken out all the same');
  write({ command: STDIO[0], args: ['mcp-stdio'], disabled: true });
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
  const code = WINDOWS ? `${bin}.js` : bin;
  const file = path.join(home, '.claude.json');
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { 'wp-assistant': { command: '/alt', args: ['mcp-stdio'] } } }));
  fs.writeFileSync(code, fs.readFileSync(code, 'utf8').replace("if (args[1] === 'remove')", "if (args[1] === 'add') { console.error('kaputt'); process.exit(1); }\nif (args[1] === 'remove')"));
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
  zed: { file: WINDOWS ? 'AppData/Roaming/Zed/settings.json' : '.config/zed/settings.json', before: `${HEAD}  "context_servers": {\n    "docs": {}\n  }\n}\n`, entry: { command: STDIO[0], args: ['mcp-stdio'], timeout: 600 } },
  opencode: { file: '.config/opencode/opencode.jsonc', before: `${HEAD}  "mcp": {\n    "docs": {}\n  }\n}\n`, entry: { type: 'local', command: STDIO, timeout: 3_000_000 } },
  cline: { file: '.cline/data/settings/cline_mcp_settings.json', before: '{\n  "mcpServers": {\n    "docs": {}\n  }\n}\n', entry: { type: 'stdio', command: STDIO[0], args: ['mcp-stdio'], timeout: 3000 } },
  devin: { file: WINDOWS ? 'AppData/Roaming/devin/mcp_config.json' : '.config/devin/mcp_config.json', before: '{\n  "mcpServers": {\n    "docs": {}\n  }\n}\n', entry: { command: STDIO[0], args: ['mcp-stdio'] } },
};

test('every other agent: only our entry comes and goes, and it looks as the agent wants it', async (t) => {
  assert.deepEqual(AGENTS.map((a) => a.id).sort(), ['claude-code', 'claude-desktop', ...Object.keys(OTHERS)].sort());
  for (const [id, { file: name, before, entry }] of Object.entries(OTHERS)) {
    const { home, clients, state } = computer(t);
    const { format, servers } = AGENTS.find((a) => a.id === id)!;
    const file = path.join(home, name);
    const written = () => readEntry(fs.readFileSync(file, 'utf8'), format, [...servers, 'wp-assistant']);
    assert.deepEqual([state(id).installed, state(id).state], [false, 'off'], id);
    if (id === 'gemini') writeProgram(path.join(home, '.local/bin/gemini'), '');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    assert.equal(state(id).installed, true, id);

    await clients.connect(id); // there is no file yet
    assert.deepEqual([written(), state(id).state, permissions(file)], [entry, 'connected', 0o600], id);

    fs.writeFileSync(file, before);
    await clients.connect(id);
    assert.deepEqual([written(), state(id).state], [entry, 'connected'], id);
    assert.equal(fs.readFileSync(`${file}.wp-assistant.bak`, 'utf8'), before, id);
    assert.deepEqual([(await new Clients({ stdio: ['/new', 'mcp-stdio'], home, env: {}, platform, system: [] }).connect(id)).state, state(id).state, state(id).detail], ['connected', 'outdated', '/new'], id);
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

test('opencode reads two files: the one with our entry is changed', async (t) => {
  const { home, clients, state } = computer(t);
  const file = (name: string) => path.join(home, '.config/opencode', name);
  fs.mkdirSync(path.dirname(file('x')));
  fs.writeFileSync(file('opencode.json'), JSON.stringify({ mcp: { 'wp-assistant': { type: 'local', command: STDIO } } }));
  fs.writeFileSync(file('opencode.jsonc'), '{ "theme": "x" } // mine\n');
  assert.equal(state('opencode').state, 'connected');
  await clients.disconnect('opencode');
  assert.deepEqual(JSON.parse(fs.readFileSync(file('opencode.json'), 'utf8')), { mcp: {} });
  await clients.connect('opencode');
  assert.match(fs.readFileSync(file('opencode.jsonc'), 'utf8'), /"wp-assistant"[^]*\/\/ mine\n$/);
});

test('an entry to copy by hand, for every agent', (t) => {
  const { clients } = computer(t);
  assert.match(clients.example('codex'), /^\[mcp_servers\.wp-assistant\]\ncommand = "\/opt\/WP Assistent\/wp-assistant-app"\n/);
  assert.deepEqual(JSON.parse(clients.example('claude-desktop')), { mcpServers: { 'wp-assistant': { command: STDIO[0], args: ['mcp-stdio'] } } });
  const elsewhere = new Clients({ stdio: STDIO, home: '/x', env: { XDG_DATA_HOME: '/data' }, platform: 'linux', system: [] });
  assert.deepEqual(JSON.parse(elsewhere.entry()), { mcpServers: { 'wp-assistant': { command: STDIO[0], args: ['mcp-stdio'], env: { XDG_DATA_HOME: '/data' } } } }, 'for any other agent');
  assert.throws(() => clients.example('nobody'), /Möglich sind: claude-desktop, /);
});

test('programs that are not there or fail are explained', async (t) => {
  const { home, bin, started, clients, state } = computer(t);
  writeProgram(bin, 'console.error("kaputt"); process.exit(1);');
  await assert.rejects(clients.connect('claude-code'), /kaputt/);
  fs.rmSync(started);
  fs.rmSync(path.join(home, CLAUDE), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { 'wp-assistant': { command: '/alt', args: ['mcp-stdio'] } } }));
  assert.deepEqual([state('claude-code').installed, state('claude-desktop').installed], [false, false]);
  assert.equal(state('claude-code').state, 'off', 'only Claude Code itself could take it out');
  await assert.rejects(clients.connect('claude-code'), /nicht gefunden/);
  await assert.rejects(clients.connect('claude-desktop'), /nicht gefunden/);
});

test('Claude Code gets a path with special characters unchanged', async (t) => {
  const { home, state, calls } = computer(t);
  const command = path.join(home, "100% & (Büro) ^%PATH%; Eva's", 'wp-assistant.exe');
  const clients = new Clients({ stdio: [command, 'mcp-stdio'], home, env: process.env, platform, system: [] });
  // Before PATH: a claude that is installed here must not be found.
  const only = new Clients({ stdio: clients.command, home, env: { PATH: '', ...(WINDOWS ? { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec } : {}) }, platform, system: [] });
  await only.connect('claude-code');
  assert.equal(calls()[0]!.at(-2), command);
  assert.equal(state('claude-code').state, 'outdated', 'for the program in another place');
});

test('Windows: arguments for the scripts of npm', () => {
  assert.equal(cmdQuote('mcp'), '^"mcp^"');
  assert.equal(cmdQuote('C:\\A & B\\100%\\'), '^"C:\\A^ ^&^ B\\100^%\\\\^"');
  assert.throws(() => cmdQuote('a"b'), /nicht als Argument/);
});

test('Windows: Claude Desktop is connected where it reads, and never gets a folder that it did not make', async (t) => {
  const home = tempDir(t);
  const at = (...parts: string[]) => path.join(home, 'AppData', ...parts);
  const clients = new Clients({ stdio: STDIO, home, env: {}, platform: 'win32', system: [] });
  const status = () => clients.status().find((c) => c.id === 'claude-desktop')!;
  const make = (dir: string) => fs.mkdirSync(dir, { recursive: true });
  const [own, packaged, old] = [at('Local/Claude-Data/claude_pzs8sxrjxfjjc'), at('Local/Packages/Claude_pzs8sxrjxfjjc/LocalCache/Roaming/Claude'), at('Roaming/Claude')];

  make(at('Local/Packages/Claude_pzs8sxrjxfjjc')); // installed, but never started
  assert.equal(status().installed, false);
  await assert.rejects(clients.connect('claude-desktop'), /nicht gefunden/);
  assert.ok(![own, packaged, old].some((d) => fs.existsSync(d)));

  for (const dir of [old, packaged, own]) {
    make(dir);
    assert.deepEqual([status().installed, path.dirname(status().file)], [true, dir]);
  }
  fs.writeFileSync(path.join(packaged, '.user-data-left-1'), '');
  assert.equal(path.dirname(status().file), own);
  fs.writeFileSync(path.join(packaged, '.user-data-back.claude_pzs8sxrjxfjjc'), '');
  fs.rmSync(path.join(packaged, '.user-data-left-1'));
  assert.equal(path.dirname(status().file), packaged);
  await clients.connect('claude-desktop');
  assert.deepEqual(fs.readdirSync(packaged).sort(), ['.user-data-back.claude_pzs8sxrjxfjjc', 'claude_desktop_config.json']);
});
