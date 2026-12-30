/**
 * Connects Claude with this program, so that nobody has to edit configuration files.
 *
 *   Claude Desktop   our entry in claude_desktop_config.json. Only this entry is touched, the previous version is kept as
 *                    .bak, and a file that cannot be read completely is not written.
 *   Claude Code      its own command line (`claude mcp add|remove`, for the user). Its file is only read: the format is
 *                    internal and a running Claude Code writes it as well.
 *
 * Both start `<launcher> mcp-stdio` themselves, so the window does not have to be open.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { locations } from './environment.js';
import { messageOf, UserError } from './errors.js';
import { run } from './process.js';

export const ENTRY = 'wp-assistant';
export type ClientId = 'claude-desktop' | 'claude-code';

/** off: no entry · connected: leads to this program · outdated: leads to it in another place · other: to something else */
export type ClientState = 'off' | 'connected' | 'outdated' | 'other' | 'error';

export interface ClientStatus {
  id: ClientId;
  name: string;
  installed: boolean;
  state: ClientState;
  /** The other program (state "other") or what is wrong (state "error"). */
  detail?: string;
  /** Its configuration file. */
  file: string;
}

export interface ClientsContext {
  /** The command that starts MCP over stdin and stdout. */
  stdio: string[];
  home?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export class Clients {
  private readonly home: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly platform: NodeJS.Platform;

  constructor(private readonly ctx: ClientsContext) {
    this.home = ctx.home ?? os.homedir();
    this.env = ctx.env ?? process.env;
    this.platform = ctx.platform ?? process.platform;
  }

  /** The command that Claude starts. */
  get command(): string[] {
    return this.ctx.stdio;
  }

  private get desktopFile(): string {
    const config = this.platform === 'darwin' ? path.join(this.home, 'Library', 'Application Support') : this.env.XDG_CONFIG_HOME || path.join(this.home, '.config');
    return path.join(config, 'Claude', 'claude_desktop_config.json');
  }

  private get codeFile(): string {
    return path.join(this.env.CLAUDE_CONFIG_DIR || this.home, '.claude.json');
  }

  /** Apps started from the desktop often lack the PATH of the shell, so the usual places are searched as well. */
  private get codeCommand(): string | null {
    const dirs = [...(this.env.PATH ?? '').split(':').filter((d) => path.isAbsolute(d)), path.join(this.home, '.local/bin'), path.join(this.home, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin'];
    const usable = (file: string) => {
      try {
        fs.accessSync(file, fs.constants.X_OK);
        return fs.statSync(file).isFile();
      } catch {
        return false;
      }
    };
    return dirs.map((d) => path.join(d, 'claude')).find(usable) ?? null;
  }

  status(): ClientStatus[] {
    return [
      { id: 'claude-desktop', name: 'Claude Desktop', installed: fs.existsSync(path.dirname(this.desktopFile)), file: this.desktopFile, ...this.look(this.desktopFile, 'Claude Desktop') },
      { id: 'claude-code', name: 'Claude Code', installed: this.codeCommand !== null, file: this.codeFile, ...this.look(this.codeFile, 'Claude Code') },
    ];
  }

  private look(file: string, owner: string): Pick<ClientStatus, 'state' | 'detail'> {
    let entry: unknown;
    try {
      entry = serversOf(parse(file, readText(file), owner), file, owner)[ENTRY];
    } catch (err) {
      return { state: 'error', detail: messageOf(err) };
    }
    if (entry === undefined) return { state: 'off' };
    const { command, args, url } = isObject(entry) ? entry : ({} as Json);
    const parts = [command, ...(Array.isArray(args) ? args : [])].filter((p): p is string => typeof p === 'string');
    if (parts.join('\0') === this.ctx.stdio.join('\0')) return { state: 'connected' };
    if (parts.at(-1) === 'mcp-stdio') return { state: 'outdated', detail: parts[0]! };
    return { state: 'other', detail: typeof url === 'string' ? url : parts.join(' ') || '?' };
  }

  async connect(id: ClientId): Promise<void> {
    const now = this.status().find((c) => c.id === id)!;
    if (!now.installed) throw new UserError(`${now.name} wurde auf diesem Computer nicht gefunden.`);
    if (now.state === 'error') throw new UserError(now.detail!);
    if (now.state === 'connected') return;
    if (id === 'claude-desktop') {
      const { env } = locations(this.env);
      return this.editDesktop((old) => ({
        ...withoutTransport(old), command: this.ctx.stdio[0], args: this.ctx.stdio.slice(1), ...(env ? { env: { ...(isObject(old.env) ? old.env : {}), ...env } } : {}),
      }));
    }
    // "add" refuses a name that exists
    if (now.state !== 'off') await this.code(['mcp', 'remove', '--scope', 'user', ENTRY]);
    try {
      await this.code(['mcp', 'add', '--scope', 'user', ENTRY, '--', ...this.ctx.stdio]);
    } catch (err) {
      if (now.state === 'off') throw err;
      throw new UserError(`${messageOf(err)}. Der bisherige Eintrag ist schon entfernt. Verbinde ${now.name} noch einmal.`);
    }
  }

  async disconnect(id: ClientId): Promise<void> {
    const now = this.status().find((c) => c.id === id)!;
    if (now.state === 'error') throw new UserError(now.detail!);
    if (now.state === 'off') return;
    if (now.state === 'other') throw new UserError(`„${ENTRY}“ führt in ${now.name} zu einem anderen Programm (${now.detail}) und wird nicht entfernt.`);
    if (id === 'claude-desktop') return this.editDesktop(() => undefined);
    await this.code(['mcp', 'remove', '--scope', 'user', ENTRY]);
  }

  private async code(args: string[]): Promise<void> {
    const command = this.codeCommand;
    if (!command) throw new UserError('Claude Code wurde auf diesem Computer nicht gefunden.');
    // Without the variables of a Claude Code session this program may have been started from.
    const env = Object.fromEntries(Object.entries(this.env).filter(([k]) => !/^CLAUDE(CODE$|_CODE_)/.test(k)));
    // Installed with npm, claude is a script that needs the "node" next to it.
    const r = await run(command, args, { timeoutMs: 30_000, env: { ...env, HOME: this.home, PATH: `${path.dirname(command)}:${this.env.PATH ?? ''}` } });
    if (r.code !== 0) throw new UserError(`Claude Code hat den Eintrag nicht geändert: ${(r.stderr.trim() || r.stdout.toString('utf8').trim() || 'keine Antwort').slice(0, 500)}`);
  }

  private editDesktop(change: (old: Json) => Json | undefined): void {
    const file = this.desktopFile;
    const text = readText(file);
    const data = parse(file, text, 'Claude Desktop', keepNumber);
    const servers = serversOf(data, file, 'Claude Desktop');
    const entry = change(isObject(servers[ENTRY]) ? servers[ENTRY] : {});
    if (entry) servers[ENTRY] = entry;
    else delete servers[ENTRY];
    data.mcpServers = servers;
    const indent = /^\s*\{[ \t]*\r?\n([ \t]+)"/.exec(text)?.[1] ?? '  ';
    replaceFile(file, `${JSON.stringify(data, null, indent)}\n`);
  }
}

/** Settings that the person or Claude added to our entry stay; how the program is reached is replaced as a whole. */
function withoutTransport(entry: Json): Json {
  return Object.fromEntries(Object.entries(entry).filter(([k]) => !['type', 'command', 'args', 'url', 'headers'].includes(k)));
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw new UserError(`Die Konfiguration ist nicht lesbar (${file}): ${messageOf(err)}`);
  }
}

/** For JSON.parse: numbers that would be written differently (large ones, 1.0) stay as they are in the file. */
function keepNumber(_key: string, value: unknown, { source }: { source?: string } = {}): unknown {
  const { rawJSON } = JSON as unknown as { rawJSON: (text: string) => unknown };
  return typeof value === 'number' && source !== undefined && String(value) !== source ? rawJSON(source) : value;
}

function parse(file: string, text: string, owner: string, reviver?: typeof keepNumber): Json {
  if (!text.trim()) return {};
  let data: unknown;
  try {
    data = JSON.parse(text, reviver);
  } catch {
    throw new UserError(`Die Konfiguration von ${owner} ist kein gültiges JSON und wird nicht verändert. Bitte prüfe die Datei: ${file}`);
  }
  if (isObject(data)) return data;
  throw new UserError(`Die Konfiguration von ${owner} hat ein unerwartetes Format und wird nicht verändert: ${file}`);
}

function serversOf(data: Json, file: string, owner: string): Json {
  const servers = data.mcpServers ?? {};
  if (isObject(servers)) return servers;
  throw new UserError(`Die Konfiguration von ${owner} hat ein unerwartetes Format und wird nicht verändert: ${file}`);
}

/** Keeps the previous version as .bak and replaces the file in one step. A symbolic link stays one. */
function replaceFile(file: string, text: string): void {
  try {
    const target = fs.existsSync(file) ? fs.realpathSync(file) : file;
    let mode = 0o600;
    if (fs.existsSync(target)) {
      mode = fs.statSync(target).mode & 0o777;
      fs.copyFileSync(target, `${target}.bak`);
    }
    const temp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(temp, text, { mode });
    fs.renameSync(temp, target);
  } catch (err) {
    throw new UserError(`Die Konfiguration konnte nicht gespeichert werden (${file}): ${messageOf(err)}`);
  }
}
