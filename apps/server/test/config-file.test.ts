import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readEntry, writeEntry, type Format } from '../src/config-file.js';

const AT = ['mcpServers', 'wp-assistant'];
const ENTRY = { command: '/opt/WP Assistent/app', args: ['mcp-stdio'], env: { A: 'b' } };

/** Adds the entry, checks that everything around it is still there, and takes it out again. */
function there(text: string, format: Format, path = AT): string {
  const after = writeEntry(text, format, path, ENTRY);
  assert.deepEqual(readEntry(after, format, path), ENTRY, after);
  assert.equal(writeEntry(after, format, path, undefined), text, 'the file is as before after taking the entry out');
  return after;
}

test('JSON: only our entry is added, every other character stays', () => {
  const text = '{\n\t"a": 12345678901234567890,\n\t"mcpServers": {\n\t\t"notes": { "command": "npx",   "n": 1.0 }\n\t}\n}\n';
  assert.equal(
    there(text, 'json'),
    '{\n\t"a": 12345678901234567890,\n\t"mcpServers": {\n\t\t"notes": { "command": "npx",   "n": 1.0 },\n\t\t"wp-assistant": {\n\t\t\t"command": "/opt/WP Assistent/app",\n\t\t\t"args": [\n\t\t\t\t"mcp-stdio"\n\t\t\t],\n\t\t\t"env": {\n\t\t\t\t"A": "b"\n\t\t\t}\n\t\t}\n\t}\n}\n',
  );
});

test('JSON: comments, trailing commas, CRLF and files in one line', () => {
  const zed = '// my settings\n{\n  "theme": "One", // dark is worse\n  "mcpServers": {\n    /* first */ "a": { "command": "x" }, // keep\n    // the end\n  },\n}\n';
  assert.match(there(zed, 'jsonc'), /"a": \{ "command": "x" \}, \/\/ keep\n {4}\/\/ the end\n {4}"wp-assistant": \{\n {6}"command"/);
  assert.match(there('{\n  "mcpServers": {\n    "a": 1 // one\n  }\n}', 'jsonc'), /"a": 1, \/\/ one\n {4}"wp-assistant"/);
  const crlf = there('{\r\n  "mcpServers": {\r\n    "a": {}\r\n  }\r\n}\r\n', 'json');
  assert.ok(!/[^\r]\n/.test(crlf), JSON.stringify(crlf));
  assert.equal(there('{"mcpServers":{"a":{}}}', 'json').split('\n').length, 1);
  assert.throws(() => writeEntry(zed, 'json', AT, ENTRY));
});

test('JSON: missing parts are made', () => {
  const made = '{\n  "mcpServers": {\n    "wp-assistant": {\n      "command": "x"\n    }\n  }\n}\n';
  for (const text of ['', '\n', '{}', '{ }\n']) assert.equal(writeEntry(text, 'json', AT, { command: 'x' }).trim(), made.trim(), JSON.stringify(text));
  assert.equal(writeEntry('{\n  "mcpServers": {}\n}\n', 'json', AT, { command: 'x' }), made);
  assert.deepEqual(JSON.parse(writeEntry('{\n  "a": 1\n}', 'json', AT, { command: 'x' })), { a: 1, mcpServers: { 'wp-assistant': { command: 'x' } } });
  assert.match(writeEntry('// only a comment\n', 'jsonc', AT, { command: 'x' }), /^\/\/ only a comment\n\{/);
  assert.equal(writeEntry('{"a": 1}', 'json', AT, undefined), '{"a": 1}');
  assert.equal(readEntry('', 'json', AT), undefined);
});

test('JSON: our entry is replaced where it stands, and taken out from any place', () => {
  const text = '{\n  "mcpServers": {\n    "wp-assistant": { "command": "old" },\n    "b": {} // b\n  }\n}\n';
  assert.equal(writeEntry(text, 'jsonc', AT, { command: 'new' }), '{\n  "mcpServers": {\n    "wp-assistant": {\n      "command": "new"\n    },\n    "b": {} // b\n  }\n}\n');
  assert.equal(writeEntry(text, 'jsonc', AT, undefined), '{\n  "mcpServers": {\n    "b": {} // b\n  }\n}\n');
  assert.deepEqual(JSON.parse(writeEntry('{"mcpServers":{"wp-assistant":1}}', 'json', AT, undefined)), { mcpServers: {} });
  assert.deepEqual(JSON.parse(writeEntry('{"mcpServers":{"wp-assistant":1,"b":2}}', 'json', AT, undefined)), { mcpServers: { b: 2 } });
});

test('JSON: what is not understood completely is refused', () => {
  for (const text of ['[]', '{"mcpServers": []}', '{"mcpServers": null}', '{"mcpServers": {', '{"mcpServers": {}} x', '{"mcpServers": {"a": 1}, "mcpServers": {"b": 2}}']) {
    assert.throws(() => writeEntry(text, 'json', AT, ENTRY), text);
    assert.throws(() => writeEntry(text, 'jsonc', AT, ENTRY), text);
  }
});

const TOML = ['mcp_servers', 'wp-assistant'];

test('TOML: our tables are added at the end, everything else stays', () => {
  const text = 'model = "x" # best\n\n[mcp_servers.docs]\ncommand = "npx"\nargs = [\n  "a",\n]\n\n[mcp_servers.docs.env]\nKEY = "v"\n\n[tui]\nnotice = """\n[mcp_servers.wp-assistant]\n"""\n';
  assert.equal(there(text, 'toml', TOML), `${text}\n[mcp_servers.wp-assistant]\ncommand = "/opt/WP Assistent/app"\nargs = [ "mcp-stdio" ]\n\n[mcp_servers.wp-assistant.env]\nA = "b"\n`);
  there('a = 1\r\n[b]\r\nc = 2\r\n', 'toml', TOML);
  assert.deepEqual(readEntry(writeEntry('', 'toml', TOML, ENTRY), 'toml', TOML), ENTRY);
  assert.match(writeEntry('a = 1', 'toml', TOML, ENTRY), /^a = 1\n\n\[mcp_servers/);
});

test('TOML: our tables are replaced with their sub tables, comments of the next table stay', () => {
  const text = '[mcp_servers."wp-assistant"] # ours\ncommand = "old"\n\n[ mcp_servers . wp-assistant . env ]\nOLD = "1"\n\n# about b\n[mcp_servers.b]\ncommand = "b"\n\n[mcp_servers.wp-assistant.tools.wp_read]\napproval_mode = "approve"\n';
  const after = writeEntry(text, 'toml', TOML, ENTRY);
  assert.deepEqual(readEntry(after, 'toml', TOML), ENTRY);
  assert.match(after, /^\[mcp_servers\.wp-assistant\]\n[^]*A = "b"\n\n# about b\n\[mcp_servers\.b\]\ncommand = "b"\n/);
  assert.ok(!/OLD|approval_mode|ours/.test(after), after);
  assert.equal(writeEntry(text, 'toml', TOML, undefined), '# about b\n[mcp_servers.b]\ncommand = "b"\n');
});

test('TOML: what somebody has written below our table stays, also when it is only comments', () => {
  const ours = '[mcp_servers.wp-assistant]\ncommand = "old"\nargs = [\n  "a", # one\n]\n';
  const off = '# [mcp_servers.github]\n# command = "npx"\n';
  for (const [before, after] of [
    [`a = 1\n\n${ours}\n${off}`, `a = 1\n\n${off}`],
    [`a = 1\n\n${ours}${off}`, `a = 1\n\n${off}`],
    [`${ours}\n${off}\n# about tui\n[tui]\nb = 1\n`, `${off}\n# about tui\n[tui]\nb = 1\n`],
    [`a = 1\n\n${ours}\n\n[tui]\nb = 1\n`, 'a = 1\n\n\n[tui]\nb = 1\n'],
    [`a = 1\n\n${ours}`, 'a = 1\n'],
    [ours.trimEnd(), ''],
  ] as const) {
    assert.equal(writeEntry(before, 'toml', TOML, undefined), after);
    const renewed = writeEntry(before, 'toml', TOML, ENTRY);
    assert.deepEqual(readEntry(renewed, 'toml', TOML), ENTRY);
    assert.equal(writeEntry(renewed, 'toml', TOML, undefined), after);
  }
});

test('TOML: other ways to write it are refused instead of guessed', () => {
  for (const text of [
    'mcp_servers = { wp-assistant = { command = "x" } }\n',
    'mcp_servers = {}\n',
    '[mcp_servers]\nwp-assistant = { command = "x" }\n',
    'mcp_servers.wp-assistant.command = "x"\n',
    'mcp_servers = 5\n',
    'a = \n',
  ]) assert.throws(() => writeEntry(text, 'toml', TOML, ENTRY), text);
  assert.deepEqual(readEntry('mcp_servers.wp-assistant.command = "x"\n', 'toml', TOML), { command: 'x' });
});
