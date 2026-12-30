// Runs in the container, see run.sh. The folder has a space on purpose.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';

const WPA = '/opt/WP Assistent/wp-assistant';
const run = async (command, args) => {
  const r = await promisify(execFile)(command, args, { timeout: 90_000, env: { ...process.env, NO_COLOR: '1' } }).catch((err) => err);
  return `${r.stdout ?? ''}${r.stderr ?? ''}`.replaceAll(/\u001b\[[0-9;?]*[a-zA-Z]/g, '');
};

/** What the agent says about its MCP servers, and how it says that it reached ours (when it tries). */
const AGENTS = {
  'claude-code': { ask: ['claude', ['mcp', 'list']], reached: /wp-assistant: .*Connected/ },
  codex: { ask: ['codex', ['mcp', 'get', 'wp-assistant']], reached: /command: \/opt\/WP Assistent\/wp-assistant[^]*args: mcp-stdio/ },
  copilot: { ask: ['copilot', ['mcp', 'get', 'wp-assistant']], reached: /mcp-stdio/ },
  gemini: { ask: ['gemini', ['mcp', 'list']], reached: /wp-assistant: .*mcp-stdio \(stdio\) - Connected/ },
  opencode: { ask: ['opencode', ['mcp', 'list']], reached: /wp-assistant\s+connected/ },
  // has no list: it finds the entry when it takes it out
  cline: { ask: ['cline', ['mcp', 'remove', 'wp-assistant']], reached: /(uninstalled|removed)[^]*wp-assistant/i },
};

// Claude Code and Gemini CLI start servers only in folders that the person trusts.
fs.mkdirSync(`${process.env.HOME}/.gemini`, { recursive: true });
fs.writeFileSync(`${process.env.HOME}/.gemini/trustedFolders.json`, JSON.stringify({ [process.cwd()]: 'TRUST_FOLDER' }));
fs.writeFileSync(`${process.env.HOME}/.claude.json`, JSON.stringify({ projects: { [process.cwd()]: { hasTrustDialogAccepted: true } } }));

const results = await Promise.all(
  Object.entries(AGENTS).map(async ([id, { ask: [command, args], reached }]) => {
    const version = (await run(command, ['--version'])).trim().split('\n')[0];
    const before = await run(command, args);
    const connected = await run(WPA, ['agent', 'connect', id]);
    const during = await run(command, args);
    const disconnected = await run(WPA, ['agent', 'disconnect', id]);
    const after = await run(command, args);
    const ok = !reached.test(before) && reached.test(during) && !reached.test(after);
    return { ok, line: `${ok ? 'ok    ' : 'FAILED'} ${id} (${version})`, details: { before, connected, during, disconnected, after } };
  }),
);
for (const r of results) {
  console.log(r.line);
  if (!r.ok || process.env.DETAILS) for (const [k, v] of Object.entries(r.details)) console.log(`   ${k}: ${v.trim().replaceAll('\n', '\n      ')}`);
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
