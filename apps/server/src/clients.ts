/**
 * Connects agents with this program, so that nobody has to edit configuration files.
 *
 * Only our entry is touched, the previous version of the file is kept next to it (BACKUP), and a file that is not
 * understood completely is not written. Claude Code has its own command line for this (`claude mcp add|remove`, for the
 * user); its file is only read: the format is internal and a running Claude Code writes it as well.
 *
 * All of them start `<launcher> mcp-stdio` themselves, so the window does not have to be open.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AGENTS, findCommand, SYSTEM_FOLDERS, type Agent, type Place } from './agents.js';
import { isObject, readEntry, writeEntry, type Entry } from './config-file.js';
import { locations } from './environment.js';
import { messageOf, UserError } from './errors.js';
import { moveOver } from './paths.js';
import { run, windowsProgram } from './process.js';

export const ENTRY = 'wp-assistant';
/** Added to the name of the file. A name of our own: people make a .bak themselves. */
const BACKUP = '.wp-assistant.bak';

/** off: no entry · connected: leads to this program · outdated: leads to it in another place · other: to something else */
export type ClientState = 'off' | 'connected' | 'outdated' | 'other' | 'error';

export interface ClientStatus {
  id: string;
  name: string;
  /** Where people use it. */
  uses: string;
  /** What to do after connecting. */
  next: string;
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
  system?: readonly string[];
}

/** How the program is reached and whether it is switched on: replaced as a whole. Other settings of the person stay. */
const REPLACED = ['type', 'transport', 'command', 'args', 'cwd', 'url', 'serverUrl', 'httpUrl', 'headers', 'http_headers', 'env', 'environment', 'enabled', 'disabled'];

export class Clients {
  private readonly place: Place;

  constructor(private readonly ctx: ClientsContext) {
    const platform = ctx.platform ?? process.platform;
    this.place = { home: ctx.home ?? os.homedir(), env: ctx.env ?? process.env, platform, system: ctx.system ?? (platform === 'win32' ? [] : SYSTEM_FOLDERS) };
  }

  /** The command that agents start. */
  get command(): string[] {
    return this.ctx.stdio;
  }

  /** The entry for an agent that is not in the list, to be copied by hand. */
  entry(): string {
    const [command, ...args] = this.ctx.stdio;
    return JSON.stringify({ mcpServers: { [ENTRY]: { command, args, ...locations(this.place) } } }, null, 2);
  }

  private agent(id: string): Agent {
    const agent = AGENTS.find((a) => a.id === id);
    if (!agent) throw new UserError(`Den Agenten „${id}“ gibt es nicht. Möglich sind: ${AGENTS.map((a) => a.id).join(', ')}`);
    return agent;
  }

  status(): ClientStatus[] {
    return AGENTS.map((a) => this.look(a));
  }

  private look(a: Agent): ClientStatus {
    const { id, name, uses, next } = a;
    const file = a.file(this.place);
    const installed = a.found(this.place);
    // What is left over in a file that only the program itself may change cannot be taken out without it.
    return { id, name, uses, next, installed, file, ...(a.ownCommand && !installed ? { state: 'off' } : this.state(a, file)) };
  }

  /** `mark`: the byte order mark some editors put in front, it has to stay. */
  private read(a: Agent, file: string): { mark: string; text: string; entry: unknown } {
    let bytes = Buffer.alloc(0);
    try {
      bytes = fs.readFileSync(file);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new UserError(`Die Konfiguration ist nicht lesbar (${file}): ${messageOf(err)}`);
    }
    try {
      const all = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); // other encodings would be damaged
      const mark = all.startsWith('\uFEFF') ? '\uFEFF' : '';
      const text = all.slice(mark.length);
      return { mark, text, entry: readEntry(text, a.format, [...a.servers, ENTRY]) };
    } catch {
      throw notUnderstood(a, file);
    }
  }

  private state(a: Agent, file: string): Pick<ClientStatus, 'state' | 'detail'> {
    let entry: unknown;
    try {
      ({ entry } = this.read(a, file));
    } catch (err) {
      return { state: 'error', detail: messageOf(err) };
    }
    if (entry === undefined) return { state: 'off' };
    const parts = commandOf(entry);
    if (parts.at(-1) === 'mcp-stdio') {
      if (isObject(entry) && (entry.enabled === false || entry.disabled === true)) return { state: 'off' };
      return parts.join('\0') === this.ctx.stdio.join('\0') ? { state: 'connected' } : { state: 'outdated', detail: parts[0]! };
    }
    const { url, serverUrl, httpUrl } = isObject(entry) ? entry : ({} as Entry);
    const address = [url, serverUrl, httpUrl].find((u) => typeof u === 'string');
    return { state: 'other', detail: (address as string | undefined) ?? (parts.join(' ') || '?') };
  }

  /** The complete entry for a file that is still empty, to be copied by hand. */
  example(id: string): string {
    const a = this.agent(id);
    return writeEntry('', a.format, [...a.servers, ENTRY], a.entry(this.ctx.stdio, locations(this.place).env));
  }

  async connect(id: string): Promise<ClientStatus> {
    const agent = this.agent(id);
    const now = this.look(agent);
    if (!now.installed) throw new UserError(`${now.name} wurde auf diesem Rechner nicht gefunden.`);
    if (now.state === 'error') throw new UserError(now.detail!);
    if (now.state === 'connected') return now;
    if (agent.ownCommand) await this.addWithCommand(now);
    else this.edit(agent, now.file, (old) => {
      const entry = agent.entry(this.ctx.stdio, locations(this.place).env);
      if (!isObject(old) || commandOf(old).at(-1) !== 'mcp-stdio') return entry; // nothing of another program stays
      const kept = Object.fromEntries(Object.entries(old).filter(([k]) => !REPLACED.includes(k)));
      const variables = 'environment' in old || 'environment' in entry ? 'environment' : 'env';
      const env = { ...(isObject(old[variables]) ? old[variables] : {}), ...(isObject(entry[variables]) ? entry[variables] : {}) };
      return { ...entry, ...kept, ...(Object.keys(env).length ? { [variables]: env } : {}) };
    });
    return this.look(agent);
  }

  async disconnect(id: string): Promise<void> {
    const agent = this.agent(id);
    const now = this.look(agent);
    if (now.state === 'error') throw new UserError(now.detail!);
    if (this.read(agent, now.file).entry === undefined) return; // "off" can also be an entry that is switched off
    if (now.state === 'other') throw new UserError(`„${ENTRY}“ führt in ${now.name} zu einem anderen Programm (${now.detail}) und wird nicht entfernt.`);
    if (agent.ownCommand) await this.claude(['mcp', 'remove', '--scope', 'user', ENTRY]);
    else this.edit(agent, now.file, () => undefined);
  }

  private async addWithCommand(now: ClientStatus): Promise<void> {
    // "add" refuses a name that exists
    if (now.state !== 'off') await this.claude(['mcp', 'remove', '--scope', 'user', ENTRY]);
    try {
      await this.claude(['mcp', 'add', '--scope', 'user', ENTRY, '--', ...this.ctx.stdio]);
    } catch (err) {
      if (now.state === 'off') throw err;
      throw new UserError(`${messageOf(err)}. Der bisherige Eintrag ist schon entfernt. Verbinde ${now.name} noch einmal.`);
    }
  }

  private async claude(args: string[]): Promise<void> {
    const { home, env: all, platform } = this.place;
    const command = findCommand('claude', this.place) ?? findCommand('claude', { ...this.place, env: { PATH: path.join(home, '.claude/local') } });
    if (!command) throw new UserError('Claude Code wurde auf diesem Rechner nicht gefunden.');
    // Without the variables of a Claude Code session this program may have been started from.
    const env = Object.fromEntries(Object.entries(all).filter(([k]) => !/^(CLAUDE(CODE$|_CODE_)|PATH$)/i.test(k)));
    // Installed with npm, claude is a script that needs the "node" next to it.
    Object.assign(env, { HOME: home, PATH: `${path.dirname(command)}${path.delimiter}${all.PATH ?? ''}` }, platform === 'win32' ? { USERPROFILE: home } : {});
    const [file, line, verbatim] = command.endsWith('.cmd') ? [windowsProgram('cmd.exe'), ['/d', '/s', '/c', `"${[command, ...args].map(cmdQuote).join(' ')}"`], true] : [command, args, false];
    const r = await run(file, line, { timeoutMs: 30_000, env, verbatim });
    if (r.code !== 0) throw new UserError(`Claude Code hat den Eintrag nicht geändert: ${(r.stderr.trim() || r.stdout.toString('utf8').trim() || 'keine Antwort').slice(0, 500)}`);
  }

  private edit(a: Agent, file: string, change: (old: unknown) => Entry | undefined): void {
    const { mark, text, entry } = this.read(a, file);
    let result: string;
    try {
      result = writeEntry(text, a.format, [...a.servers, ENTRY], change(entry));
    } catch {
      throw notUnderstood(a, file);
    }
    replaceFile(file, mark + result);
  }
}

/**
 * One argument for a script of cmd.exe. Its quotes are masked as well, so that cmd.exe sees no quoted text the first time,
 * in which "%" could not be masked; the second time, inside the script, the argument stands in quotes.
 */
export function cmdQuote(arg: string): string {
  if (/["\r\n\0]/.test(arg)) throw new UserError(`Das geht unter Windows nicht als Argument: ${arg}`);
  return `"${arg.replace(/\\+$/, '$&$&')}"`.replace(/[()\][%!^"`<>&|;, *?]/g, '^$&');
}

function notUnderstood(a: Agent, file: string): UserError {
  return new UserError(`Die Konfiguration von ${a.name} hat einen Fehler oder ist ungewöhnlich aufgebaut und wird deshalb nicht verändert. Bitte prüfe die Datei: ${file}`);
}

/** Program and arguments in any of the ways the agents write them down. */
function commandOf(entry: unknown): string[] {
  if (!isObject(entry)) return [];
  const { command, args } = isObject(entry.transport) ? entry.transport : entry;
  return [command, args].flat().filter((p): p is string => typeof p === 'string');
}

/** Keeps the previous version and replaces the file in one step. A symbolic link stays one. */
function replaceFile(file: string, text: string): void {
  const write = (to: string, content: string | Buffer, mode: number) => {
    const temp = `${to}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(temp, content, { mode: 0o600 });
      fs.chmodSync(temp, mode); // not limited by the umask
      if (process.platform === 'win32' && fs.existsSync(to)) fs.chmodSync(to, 0o666); // a read-only file would not be replaced
      moveOver(temp, to);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  };
  try {
    const link = fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink();
    if (link && !fs.existsSync(file)) throw new Error(`Die Datei ist eine Verknüpfung, ihr Ziel fehlt: ${fs.readlinkSync(file)}`);
    const target = link ? fs.realpathSync(file) : file;
    let mode = 0o600;
    if (fs.existsSync(target)) {
      mode = fs.statSync(target).mode & 0o777;
      write(`${target}${BACKUP}`, fs.readFileSync(target), mode);
    } else fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    write(target, text, mode);
  } catch (err) {
    throw new UserError(`Die Konfiguration konnte nicht gespeichert werden (${file}): ${messageOf(err)}`);
  }
}
