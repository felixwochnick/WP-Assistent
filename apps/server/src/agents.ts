/**
 * The agents that can be connected: where each one keeps its MCP servers and how it wants to have them written down.
 * Checked against the entries that the programs write themselves (dev/agents) and against their documentation.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Entry, Format } from './config-file.js';

export interface Place {
  home: string;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  /** Folders for programs that are searched besides PATH and home. */
  system: readonly string[];
}

/** Not in Windows: there these would be folders on the current drive, which every user of the computer may create. */
export const SYSTEM_FOLDERS = ['/opt/homebrew/bin', '/usr/local/bin'];

export interface Agent {
  id: string;
  name: string;
  /** Where people use it, German. */
  uses: string;
  /** What to do after connecting, German. */
  next: string;
  format: Format;
  /** The object in the file that holds the servers. */
  servers: string[];
  file: (p: Place) => string;
  found: (p: Place) => boolean;
  entry: (command: readonly string[], env: Record<string, string> | undefined) => Entry;
  /** It has its own command for this; its file is only read. */
  ownCommand?: true;
}

/** Longer than the longest command (15 minutes) plus its backup. Many agents give up after one minute otherwise. */
export const CALL_SECONDS = 50 * 60;

/** Whether a file mentions our entry; only to choose between two files of the same agent. */
const mentions = (file: string) => {
  try {
    return fs.readFileSync(file, 'utf8').includes('"wp-assistant"');
  } catch {
    return false;
  }
};

const config = (p: Place) => p.env.XDG_CONFIG_HOME || path.join(p.home, '.config');
const windows = (p: Place) => p.platform === 'win32';
const roaming = (p: Place) => p.env.APPDATA || path.join(p.home, 'AppData', 'Roaming');
const local = (p: Place) => p.env.LOCALAPPDATA || path.join(p.home, 'AppData', 'Local');
/** The folder in which desktop apps keep their settings. */
const support = (p: Place, name: string) => path.join(windows(p) ? roaming(p) : p.platform === 'darwin' ? path.join(p.home, 'Library', 'Application Support') : config(p), name);
const there = (...files: string[]) => files.some((f) => fs.existsSync(f));

const zed = (p: Place) => (windows(p) ? support(p, 'Zed') : path.join(p.platform === 'darwin' ? path.join(p.home, '.config') : config(p), 'zed'));
const devin = (p: Place) => path.join(windows(p) ? roaming(p) : config(p), 'devin');

/** The names under which Windows knows Claude Desktop as a package: from claude.ai and, as far as known, from its store. */
const CLAUDE_PACKAGES = ['Claude_pzs8sxrjxfjjc', 'AnthropicPBC.Claude_fnn82j28hfe8t'];

/**
 * Claude Desktop for Windows has moved its files twice, and which ones it reads depends on the folders and marks it finds:
 * a folder that somebody else makes can cost the person all their settings there. So this only ever names one that exists
 * (see `found`), and the place of the first versions when there is none.
 */
function claudeDesktop(p: Place): string {
  if (!windows(p)) return support(p, 'Claude');
  for (const name of CLAUDE_PACKAGES) {
    const inPackage = path.join(local(p), 'Packages', name, 'LocalCache', 'Roaming', 'Claude');
    const own = path.join(local(p), 'Claude-Data', name.toLowerCase());
    const marks = there(inPackage) ? fs.readdirSync(inPackage).filter((f) => f.startsWith('.user-data-')) : [];
    if (there(own) && !marks.some((m) => m.startsWith('.user-data-back'))) return own;
    if (there(inPackage) && !marks.some((m) => m.startsWith('.user-data-left'))) return inPackage;
  }
  return support(p, 'Claude');
}

/** Apps started from the desktop often lack the PATH of the shell, so the usual places are searched as well. */
export function findCommand(name: string, p: Place): string | null {
  const dirs = [
    ...(p.env.PATH ?? '').split(windows(p) ? ';' : ':').filter((d) => path.isAbsolute(d)),
    ...['.local/bin', `.${name}/bin`, '.npm-global/bin', '.bun/bin'].map((d) => path.join(p.home, d)), ...p.system,
    ...(windows(p) ? [path.join(roaming(p), 'npm'), ...['Microsoft/WinGet/Links', 'Programs/OpenAI/Codex/bin', 'agy/bin', 'devin/cli/bin'].map((d) => path.join(local(p), d))] : []),
  ];
  const usable = (file: string) => {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  const files = windows(p) ? [`${name}.exe`, `${name}.cmd`] : [name];
  return dirs.flatMap((d) => files.map((f) => path.join(d, f))).find(usable) ?? null;
}

const stdio = ([command, ...args]: readonly string[], env: Record<string, string> | undefined, more: Entry = {}): Entry => ({ command, args, ...(env ? { env } : {}), ...more });

const codexHome = (p: Place) => p.env.CODEX_HOME || path.join(p.home, '.codex');
const copilotHome = (p: Place) => p.env.COPILOT_HOME || path.join(p.home, '.copilot');

export const AGENTS: Agent[] = [
  {
    id: 'claude-desktop', name: 'Claude Desktop', uses: 'Desktop-App', next: 'Beende Claude Desktop ganz und starte es neu.',
    format: 'json', servers: ['mcpServers'],
    file: (p) => path.join(claudeDesktop(p), 'claude_desktop_config.json'),
    found: (p) => there(claudeDesktop(p)),
    entry: (c, env) => stdio(c, env),
  },
  {
    id: 'claude-code', name: 'Claude Code', uses: 'Befehlszeile und Editor', next: 'Gilt ab der nächsten Sitzung.',
    format: 'json', servers: ['mcpServers'], ownCommand: true,
    file: (p) => path.join(p.env.CLAUDE_CONFIG_DIR || p.home, '.claude.json'),
    found: (p) => findCommand('claude', p) !== null || findCommand('claude', { ...p, env: { PATH: path.join(p.home, '.claude/local') } }) !== null,
    entry: (c, env) => stdio(c, env, { type: 'stdio' }),
  },
  {
    id: 'codex', name: 'ChatGPT und Codex', uses: 'Desktop-App, Befehlszeile und Editor', next: 'Starte ChatGPT oder Codex neu. In ChatGPT findest du die Werkzeuge unter „Work“ und in Codex.',
    format: 'toml', servers: ['mcp_servers'],
    file: (p) => path.join(codexHome(p), 'config.toml'),
    found: (p) => there(codexHome(p)) || findCommand('codex', p) !== null,
    entry: (c, env) => stdio(c, env, { startup_timeout_sec: 30, tool_timeout_sec: CALL_SECONDS }),
  },
  {
    id: 'cursor', name: 'Cursor', uses: 'Editor und Befehlszeile', next: 'Starte Cursor neu.',
    format: 'jsonc', servers: ['mcpServers'],
    file: (p) => path.join(p.home, '.cursor', 'mcp.json'),
    found: (p) => there(path.join(p.home, '.cursor'), support(p, 'Cursor')),
    entry: (c, env) => ({ type: 'stdio', ...stdio(c, env) }),
  },
  {
    id: 'copilot', name: 'GitHub Copilot', uses: 'VS Code und Befehlszeile', next: 'Starte VS Code oder die Copilot-Befehlszeile neu.',
    format: 'json', servers: ['mcpServers'],
    file: (p) => path.join(copilotHome(p), 'mcp-config.json'),
    found: (p) => there(copilotHome(p), support(p, 'Code')) || findCommand('copilot', p) !== null,
    entry: (c, env) => ({ type: 'local', ...stdio(c, env, { tools: ['*'], timeout: CALL_SECONDS * 1000 }) }),
  },
  {
    id: 'antigravity', name: 'Google Antigravity', uses: 'Desktop-App, Editor und Befehlszeile', next: 'Starte Antigravity neu.',
    format: 'json', servers: ['mcpServers'],
    file: (p) => path.join(p.home, '.gemini', 'config', 'mcp_config.json'),
    found: (p) => there(path.join(p.home, '.gemini', 'config')) || findCommand('agy', p) !== null,
    entry: (c, env) => stdio(c, env, { timeoutSeconds: CALL_SECONDS }),
  },
  {
    id: 'gemini', name: 'Gemini CLI', uses: 'Befehlszeile', next: 'Gilt ab der nächsten Sitzung, in Ordnern, denen du dort vertraust.',
    format: 'jsonc', servers: ['mcpServers'],
    file: (p) => path.join(p.home, '.gemini', 'settings.json'),
    found: (p) => findCommand('gemini', p) !== null,
    entry: (c, env) => stdio(c, env, { timeout: CALL_SECONDS * 1000 }),
  },
  {
    id: 'zed', name: 'Zed', uses: 'Editor', next: 'Gilt sofort. Zed zeigt den Server unter „AI“ in den Einstellungen.',
    format: 'jsonc', servers: ['context_servers'],
    file: (p) => path.join(zed(p), 'settings.json'),
    found: (p) => there(zed(p)),
    entry: (c, env) => stdio(c, env, { timeout: 600 }), // seconds, Zed allows no more
  },
  {
    id: 'opencode', name: 'opencode', uses: 'Befehlszeile und Desktop-App', next: 'Gilt ab der nächsten Sitzung.',
    format: 'jsonc', servers: ['mcp'],
    file: (p) => {
      const files = ['opencode.jsonc', 'opencode.json'].map((f) => path.join(config(p), 'opencode', f)); // it reads both
      return files.find(mentions) ?? files.find((f) => there(f)) ?? files[0]!;
    },
    found: (p) => there(path.join(config(p), 'opencode')) || findCommand('opencode', p) !== null,
    entry: (c, env) => ({ type: 'local', command: [...c], ...(env ? { environment: env } : {}), timeout: CALL_SECONDS * 1000 }),
  },
  {
    id: 'cline', name: 'Cline', uses: 'Befehlszeile', next: 'Gilt ab der nächsten Sitzung.',
    format: 'json', servers: ['mcpServers'],
    file: (p) => p.env.CLINE_MCP_SETTINGS_PATH || path.join(p.home, '.cline', 'data', 'settings', 'cline_mcp_settings.json'),
    found: (p) => there(path.join(p.home, '.cline')) || findCommand('cline', p) !== null,
    entry: (c, env) => ({ type: 'stdio', ...stdio(c, env, { timeout: CALL_SECONDS }) }),
  },
  {
    id: 'devin', name: 'Devin', uses: 'Desktop-App (früher Windsurf) und Befehlszeile', next: 'Starte Devin neu.',
    format: 'jsonc', servers: ['mcpServers'],
    file: (p) => path.join(devin(p), 'mcp_config.json'),
    found: (p) => there(devin(p)) || findCommand('devin', p) !== null,
    entry: (c, env) => stdio(c, env),
  },
];

const NAMES: [RegExp, string][] = [
  [/^claude[-_ ]?code/i, 'Claude Code'],
  [/^(claude([-_ ]?(ai|desktop))?|local-agent-mode.*)$/i, 'Claude Desktop'],
  [/chatgpt/i, 'ChatGPT'],
  [/codex/i, 'Codex'],
  [/cursor/i, 'Cursor'],
  [/copilot|visual studio code|^vscode/i, 'GitHub Copilot'],
  [/antigravity/i, 'Antigravity'],
  [/gemini/i, 'Gemini CLI'],
  [/^zed\b/i, 'Zed'],
  [/opencode/i, 'opencode'],
  [/^cline\b|@cline/i, 'Cline'],
  [/devin|windsurf/i, 'Devin'],
];

/** Text of others in one line, without anything that could change other lines of the log or a terminal. */
export const oneLine = (text: string) => text.replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim();

/**
 * How an agent introduced itself, for the log. That is what the program says about itself, no proof. An unknown name is
 * kept, but harmless and short. undefined: it has no name.
 */
export function agentName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const name = oneLine(raw.normalize('NFC'));
  const known = NAMES.find(([pattern]) => pattern.test(name))?.[1];
  return known ?? ([...name].slice(0, 40).join('').trim() || undefined);
}

/** Variables that agents set for the commands they run themselves (not: for terminals that people open in an editor). */
const SHELLS: [string, (env: NodeJS.ProcessEnv) => unknown][] = [
  ['Claude Code', (e) => e.CLAUDECODE || e.CLAUDE_CODE],
  ['Codex', (e) => e.CODEX_SANDBOX || e.CODEX_CI || e.CODEX_THREAD_ID],
  ['Cursor', (e) => e.CURSOR_AGENT || e.CURSOR_EXTENSION_HOST_ROLE === 'agent-exec'],
  ['Antigravity', (e) => e.ANTIGRAVITY_AGENT],
  ['Gemini CLI', (e) => e.GEMINI_CLI],
  ['GitHub Copilot', (e) => e.COPILOT_CLI || e.COPILOT_AGENT_SESSION_ID],
  ['opencode', (e) => e.OPENCODE || e.OPENCODE_CLIENT],
  ['Cline', (e) => e.CLINE_ACTIVE],
  ['Augment', (e) => e.AUGMENT_AGENT],
  ['erkannt an der Variable AI_AGENT', (e) => e.AI_AGENT],
  ['erkannt an der Variable AGENT', (e) => e.AGENT],
];

/** The agent whose shell this program was started from, null when it was a person as far as one can tell. */
export function agentShell(env: NodeJS.ProcessEnv): string | null {
  return SHELLS.find(([, is]) => is(env))?.[0] ?? null;
}
