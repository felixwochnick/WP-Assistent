import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentName, agentShell } from '../src/agents.js';

test('agents are called by the name people know', () => {
  const names: Record<string, string> = {
    'claude-ai': 'Claude Desktop', 'claude-code': 'Claude Code', 'local-agent-mode-wp-assistant': 'Claude Desktop', 'codex-mcp-client': 'Codex', 'cursor-vscode': 'Cursor',
    'Visual Studio Code': 'GitHub Copilot', 'github-copilot-developer': 'GitHub Copilot', 'gemini-cli-mcp-client': 'Gemini CLI', 'antigravity-client': 'Antigravity',
    Zed: 'Zed', opencode: 'opencode', Cline: 'Cline', 'windsurf-client': 'Devin', 'openai-chatgpt': 'ChatGPT', 'mein Agent': 'mein Agent',
  };
  for (const [raw, name] of Object.entries(names)) assert.equal(agentName(raw), name, raw);
});

test('a strange name does no harm', () => {
  assert.equal(agentName('a\n2026\tb\u001b[31m\u202Ec\u0000'), 'a 2026 b [31m c');
  assert.equal(agentName('ü'.repeat(500))?.length, 40);
  assert.equal(agentName('👩‍💻'.repeat(40))?.isWellFormed(), true);
  for (const nothing of [undefined, null, 5, '', '  \n']) assert.equal(agentName(nothing), undefined);
});

test('notices the shell of an agent', () => {
  assert.equal(agentShell({ CLAUDECODE: '1' }), 'Claude Code');
  assert.equal(agentShell({ CODEX_SANDBOX: 'seatbelt' }), 'Codex');
  assert.equal(agentShell({ CURSOR_AGENT: '1' }), 'Cursor');
  assert.equal(agentShell({ CLINE_ACTIVE: 'true' }), 'Cline');
  assert.match(agentShell({ AGENT: 'x' })!, /Variable AGENT$/, 'tells the person what to look for');
  assert.equal(agentShell({ PATH: '/usr/bin', CURSOR_TRACE_ID: 'x', TERM_PROGRAM: 'vscode', CLAUDECODE: '' }), null);
});
