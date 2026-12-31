/** The two programs that start WP-Assistent: the desktop app and an agent. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import type { TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import type { ActionInput, ActionName, ActionOutput, Answer } from '../src/api.js';
import { removeDir } from '../test/helpers.js';
import { program } from './setup.js';

/** `wp-assistant --app` as the desktop app starts it, with an own configuration. */
export async function startApp(t: TestContext) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'a-'));
  const secret = crypto.randomBytes(24).toString('hex');
  const child = spawn(program[0]!, [...program.slice(1), '--app'], { env: { ...process.env, WP_ASSISTANT_HOME: home, WP_ASSISTANT_UI_SECRET: secret }, stdio: ['pipe', 'pipe', 'inherit'] });
  const exit = new Promise<number | null>((resolve) => child.once('exit', resolve));
  const quit = () => {
    child.stdin.end();
    return exit;
  };
  t.after(async () => {
    await quit();
    removeDir(home);
  });
  const line = await readline.createInterface(child.stdout)[Symbol.asyncIterator]().next();
  const { event, url } = JSON.parse(line.value as string) as { event: string; url: string };
  assert.equal(event, 'ready');
  let answers = '';
  const ask = async <K extends ActionName>(action: K, input: ActionInput<K>) => {
    const res = await fetch(`${url}/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wp-assistant-secret': secret }, body: JSON.stringify(input ?? {}) });
    const text = await res.text();
    answers += text;
    return JSON.parse(text) as Answer<ActionOutput<K>>;
  };
  const value = async <K extends ActionName>(action: K, input: ActionInput<K>): Promise<ActionOutput<K>> => {
    const r = await ask(action, input);
    if (!r.ok) throw new Error(`${action}: ${r.error}`);
    return r.value;
  };
  return { home, ask, value, quit, answers: () => answers };
}

/**
 * An agent, here Claude Desktop, with its entry from claude_desktop_config.json and the few variables that Claude Desktop passes on (HOME, PATH,
 * USER …; the transport adds them): on Linux no address of the D-Bus and so of the keyring. XDG_RUNTIME_DIR is missing there as well,
 * but without it the test would end up in the session of the person who runs it.
 */
export async function startAgent(t: TestContext, file: string) {
  const config = JSON.parse(file) as { mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }> };
  const entry = config.mcpServers['wp-assistant']!;
  if (process.platform === 'linux') assert.ok(process.env.DBUS_SESSION_BUS_ADDRESS && !entry.env.DBUS_SESSION_BUS_ADDRESS);
  const { XDG_RUNTIME_DIR } = process.env;
  const client = new Client({ name: 'claude-ai', version: '1' });
  await client.connect(new StdioClientTransport({ ...entry, env: { ...entry.env, ...(XDG_RUNTIME_DIR ? { XDG_RUNTIME_DIR } : {}) }, stderr: 'inherit' }));
  t.after(() => client.close());
  const ask = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    return { ok: !r.isError, text: r.content[0]!.text };
  };
  return {
    entry,
    client,
    ask,
    call: async (name: string, args: Record<string, unknown>) => {
      const r = await ask(name, args);
      assert.ok(r.ok, r.text);
      return r.text;
    },
  };
}
