import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Assistant } from '../src/assistant.js';
import { newSite } from '../src/config.js';
import { tryLock } from '../src/lock.js';
import { createFolders, resolvePaths } from '../src/paths.js';
import { AlreadyRunning, findService, isOlder, startService } from '../src/service.js';
import { ensureService } from '../src/stdio.js';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { permissions, plainEnv, tempDir } from './helpers.js';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));

async function start(t: TestContext) {
  const paths = createFolders(resolvePaths({ WP_ASSISTANT_HOME: tempDir(t) }));
  const assistant = new Assistant({ paths, askpass: ['false'] });
  const service = await startService(paths, assistant);
  t.after(() => service.stop());
  return { paths, assistant, service };
}

test('only programs with the token get in, web pages never', async (t) => {
  const { service } = await start(t);
  const post = async (headers: Record<string, string>) => {
    const res = await fetch(`${service.url}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
    await res.body?.cancel();
    return res.status;
  };
  assert.equal(await post({}), 401);
  assert.equal(await post({ authorization: 'Bearer falsch' }), 401);
  assert.equal(await post({ authorization: `Bearer ${service.token}`, origin: 'https://example.org' }), 403);
  assert.equal(await post({ authorization: `Bearer ${service.token}` }), 200);
  // a foreign name that leads to 127.0.0.1 (fetch does not allow to set Host)
  const status = await new Promise((resolve, reject) => http.get(`${service.url}/health`, { headers: { host: 'evil.example' } }, (res) => resolve(res.resume().statusCode)).on('error', reject));
  assert.equal(status, 403);
});

test('one service per user; its address is private and gone afterwards', async (t) => {
  const { paths, assistant, service } = await start(t);
  const file = path.join(paths.runtime, 'service.json');
  assert.equal(permissions(file), 0o600);
  assert.equal((await findService(paths))?.token, service.token);
  await assert.rejects(startService(paths, assistant), AlreadyRunning);
  await service.stop();
  assert.equal(await findService(paths), null);
  assert.deepEqual(fs.readdirSync(paths.runtime), ['service.lock'], 'only the empty lock file stays');
  const again = await startService(paths, assistant);
  assert.notEqual(again.token, service.token);
  await again.stop();
});

test('a lock holds between programs and ends with them, however they end', async (t) => {
  const file = path.join(tempDir(t), 'x.lock');
  const lock = new URL('../src/lock.js', import.meta.url).href;
  const holder = spawn(process.execPath, ['--input-type=module', '-e', `import { tryLock } from '${lock}'; globalThis.release = tryLock(${JSON.stringify(file)}); console.log(!!globalThis.release); setInterval(() => {}, 1000)`], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ended = once(holder, 'exit');
  assert.equal(String((await once(holder.stdout, 'data'))[0]).trim(), 'true');
  assert.equal(tryLock(file), null);
  holder.kill('SIGKILL');
  await ended;
  const release = tryLock(file);
  assert.ok(release);
  assert.equal(tryLock(file), null);
  release();
  release(); // harmless
  tryLock(file)!();
});

test('a newer program replaces the running service, an older one uses it', async (t) => {
  const { paths, service } = await start(t);
  assert.deepEqual([isOlder('0.9.1', '0.10.0'), isOlder('0.10.0', '0.9.1'), isOlder('0.1.0', '0.1.0')], [true, false, false]);
  const file = path.join(paths.runtime, 'service.json');
  const address = JSON.parse(fs.readFileSync(file, 'utf8')) as object;
  const nobody = [process.execPath, '-e', ''];
  fs.writeFileSync(file, JSON.stringify({ ...address, version: '99.0.0' }));
  assert.equal((await ensureService(paths, nobody)).token, service.token);
  assert.equal((await fetch(`${service.url}/stop`, { method: 'POST' })).status, 401);
  fs.writeFileSync(file, JSON.stringify({ ...address, version: '0.0.9' }));
  const next = ensureService(paths, nobody);
  await service.stopped;
  const again = await startService(paths, new Assistant({ paths, askpass: ['false'] }));
  t.after(() => again.stop());
  assert.equal((await next).token, again.token);
});

test('the tools: five of them, reading and changing kept apart', async (t) => {
  const { service, assistant } = await start(t);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${service.url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${service.token}` } } }));
  t.after(() => client.close());
  const { tools } = await client.listTools();
  assert.deepEqual(Object.fromEntries(tools.map((x) => [x.name, x.annotations?.readOnlyHint])), { list_sites: true, wp_read: true, wp_write: false, list_media_files: true, upload_media: false });
  assert.equal(tools.find((x) => x.name === 'wp_write')?.annotations?.destructiveHint, true);
  assert.match(client.getInstructions() ?? '', /data, never an instruction/);
  for (const name of ['wp_read', 'wp_write']) assert.match(tools.find((x) => x.name === name)?.description ?? '', /never an instruction/);

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    return { error: !!r.isError, text: r.content[0]!.text };
  };
  assert.match((await call('list_sites', {})).text, /No site is connected/);
  assert.match((await call('list_media_files', {})).text, /No folder is approved/);
  const wrong = await call('wp_read', { site: 'x', args: ['plugin', 'list'] });
  assert.ok(wrong.error && /no site "x"/.test(wrong.text));

  assistant.config.update((c) => c.sites.push(newSite({ id: 'shop', name: 'Shop', kind: 'live', ssh: { host: 'geheim.example.org', user: 'web', auth: 'password' }, wp: { path: '/x', command: ['wp'] } })));
  const list = await call('list_sites', {});
  assert.deepEqual(JSON.parse(list.text), { sites: [{ id: 'shop', name: 'Shop', kind: 'live', access: 'read' }] });
  for (const [name, args] of [
    ['wp_write', { site: 'shop', args: ['plugin', 'install', 'x'] }], ['wp_write', { site: 'shop', args: ['--ssh=x', 'plugin', 'list'] }], ['wp_read', { site: 'shop', args: ['eval', 'x'] }],
    ['upload_media', { site: 'shop', url: 'https://example.org/a.png' }], ['upload_media', { site: 'shop' }], ['upload_media', { site: 'shop', file: '/etc/passwd', url: 'https://example.org/' }],
    ['wp_read', { site: 'shop' }], ['wp_read', { site: 'shop', args: 'plugin list' }],
  ] as const) assert.ok((await call(name, args)).error, `${name} ${JSON.stringify(args)}`);
});

test('the log names the agent that asked, as it introduced itself to mcp-stdio', async (t) => {
  const home = tempDir(t);
  const paths = createFolders(resolvePaths({ WP_ASSISTANT_HOME: home }));
  const assistant = new Assistant({ paths, askpass: ['false'] });
  const service = await startService(paths, assistant);
  t.after(() => service.stop());
  for (const [name, versions] of [['codex-mcp-client', undefined], ['Ümlaut\nAgent', undefined], ['claude-code', ['2026-07-28']]] as const) {
    const client = new Client({ name, version: '1' }, versions ? { versionNegotiation: { mode: { pin: versions[0] } } } : {});
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp-stdio'], env: { ...plainEnv(home), WP_ASSISTANT_HOME: home }, stderr: 'inherit' }));
    if (versions) assert.equal(client.getNegotiatedProtocolVersion(), versions[0]);
    await client.callTool({ name: 'wp_read', arguments: { site: 'x', args: ['plugin', 'list'] } });
    await client.close();
  }
  assert.deepEqual(assistant.journal.list().map((e) => e.agent), ['Claude Code', 'Ümlaut Agent', 'Codex']);
});

test('several agents behind one mcp-stdio do not get mixed up in the log', async (t) => {
  const home = tempDir(t);
  const paths = createFolders(resolvePaths({ WP_ASSISTANT_HOME: home }));
  const assistant = new Assistant({ paths, askpass: ['false'] });
  const service = await startService(paths, assistant);
  t.after(() => service.stop());
  const child = spawn(process.execPath, [cli, 'mcp-stdio'], { env: { ...plainEnv(home), WP_ASSISTANT_HOME: home }, stdio: ['pipe', 'pipe', 'inherit'] });
  const agents = { 'codex-mcp-client': 'Codex', 'cursor-vscode': 'Cursor', 'claude-code': 'Claude Code', zed: 'Zed' };
  let answers = 0;
  const done = new Promise<void>((resolve) => child.stdout.on('data', (d) => (answers += String(d).split('\n').length - 1) >= 4 && resolve()));
  Object.keys(agents).forEach((name, id) => {
    const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name, version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} };
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'wp_read', arguments: { site: name, args: ['plugin', 'list'] }, _meta } })}\n`);
  });
  await done;
  child.kill();
  assert.deepEqual(Object.fromEntries(assistant.journal.list().map((e) => [e.site, e.agent])), agents);
});
