import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Assistant } from '../src/assistant.js';
import { newSite } from '../src/config.js';
import { tryLock } from '../src/lock.js';
import { createFolders, resolvePaths } from '../src/paths.js';
import { AlreadyRunning, findService, startService } from '../src/service.js';
import { tempDir } from './helpers.js';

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
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal((await findService(paths))?.token, service.token);
  await assert.rejects(startService(paths, assistant), AlreadyRunning);
  await service.stop();
  assert.equal(await findService(paths), null);
  assert.deepEqual(fs.readdirSync(paths.runtime), []);
  const again = await startService(paths, assistant);
  assert.notEqual(again.token, service.token);
  await again.stop();
});

test('a lock that a crashed program left behind does not block', (t) => {
  const file = path.join(tempDir(t), 'x.lock');
  const dead = spawnSync('true').pid;
  fs.writeFileSync(file, String(dead));
  const release = tryLock(file);
  assert.ok(release);
  assert.equal(tryLock(file), null);
  release();
  assert.ok(tryLock(file));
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
