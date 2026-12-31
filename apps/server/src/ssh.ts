/**
 * Runs commands on servers with the ssh program of the system, so ~/.ssh/config, known_hosts and the SSH agent apply.
 *
 * - Unknown or changed servers are never accepted: the person confirms the fingerprint once (scanHostKey, trust).
 * - Logins with a password get it from the keyring through the helper program (askpass.ts), once per connection.
 * - The connection stays open for a minute after a command, so a series of commands needs one login. The ssh of Windows
 *   cannot do that: there every command logs in for itself.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ASKPASS_ENV, REASONS, type AskpassTarget } from './askpass.js';
import type { Site } from './config.js';
import { UserError } from './errors.js';
import type { Paths } from './paths.js';
import { run, windowsProgram, type RunOptions, type RunResult } from './process.js';
import { quote } from './quote.js';

/** What is needed to log in; a site that is being connected is not in the configuration yet. */
export type Login = Pick<Site, 'id' | 'ssh'>;

export type SshProblem = 'host-unknown' | 'host-changed' | 'login' | 'unreachable' | 'lost';

export class SshError extends UserError {
  constructor(readonly problem: SshProblem, message: string) {
    super(message);
    this.name = 'SshError';
  }
}

export interface HostKey {
  /** e.g. SHA256:6Waf/oM2CZ… – what the hosting provider shows */
  fingerprint: string;
  /** e.g. ED25519 */
  type: string;
  /** Lines for known_hosts. */
  lines: string;
}

export interface SshOptions {
  paths: Paths;
  /** The command that starts this program as helper for passwords, e.g. [node, cli.js, "askpass"]. */
  askpass: readonly string[];
}

const WINDOWS = process.platform === 'win32';

/** Longest path of a Unix socket on macOS (Linux: 108). While ssh creates the socket, it appends up to 18 characters. */
const MAX_SOCKET_PATH = 104 - 18;

/** In Windows first its own ssh: one that came with Git knows neither its agent nor its paths. Always with the folder, see windowsProgram. */
function program(name: 'ssh' | 'ssh-keygen'): string {
  if (!WINDOWS) return name;
  const folders = [windowsProgram('OpenSSH'), ...(process.env.PATH ?? '').split(';').filter((d) => path.isAbsolute(d))];
  const files = folders.map((d) => path.join(d, `${name}.exe`));
  return files.find((f) => fs.existsSync(f)) ?? files[0]!;
}

async function tool(name: 'ssh' | 'ssh-keygen', args: readonly string[], opts: RunOptions): Promise<RunResult> {
  try {
    return await run(program(name), args, opts);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    throw new UserError(`Auf diesem Rechner fehlt das Programm „${name}“.${WINDOWS ? ' Du findest es in den Einstellungen von Windows unter „Optionale Features“ als „OpenSSH-Client“.' : ''}`);
  }
}

/** `version`: from ssh -V. An older one does not ask our program for the password but a person, in a console that nobody sees. */
export function checkAskpass(version: string): void {
  const [, major, minor] = /OpenSSH\D*(\d+)\.(\d+)/.exec(version) ?? [];
  if (!major || Number(major) * 100 + Number(minor) >= 804) return;
  throw new UserError(`Das SSH-Programm von Windows ist zu alt für die Anmeldung mit Passwort (${major}.${minor}, nötig ist 8.4). Installiere die Updates von Windows oder nimm einen SSH-Schlüssel.`);
}

/** A path in an option of ssh, which reads a backslash as the beginning of a special character. */
const inOption = (file: string) => `"${WINDOWS ? file.replaceAll('\\', '/') : file}"`;

/** The exit code of an ssh that the helper has stopped (main.ts): in Unix there is none. */
const STOPPED = WINDOWS ? 1 : null;

/** ssh's own exit code for problems. When the server ends the connection it is -1, of which only Unix makes 255. */
const FAILED: readonly (number | null)[] = WINDOWS ? [255, 0xffffffff] : [255];

/** Not in Windows: with a time limit its ssh takes a refused connection for an open one and says nothing. Windows gives up by itself after about 20 seconds. */
const CONNECT_TIMEOUT = WINDOWS ? [] : ['-o', 'ConnectTimeout=15'];

export class Ssh {
  constructor(private readonly opts: SshOptions) {}

  private get knownHosts(): string {
    return path.join(this.opts.paths.config, 'known_hosts');
  }

  /** Where the shared connection of a login is found; null: every command logs in for itself. */
  private socket({ ssh }: Login): string | null {
    const { runtime } = this.opts.paths;
    if (WINDOWS || runtime.includes('%')) return null;
    const fits = (name: string, length = name.length) => Buffer.byteLength(path.join(runtime, name)) - name.length + length <= MAX_SOCKET_PATH;
    if (fits('%C', 40)) return path.join(runtime, '%C'); // ssh's own name for the server, port and user
    const short = crypto.createHash('sha256').update(JSON.stringify([ssh.host, ssh.port, ssh.user, ssh.auth, ssh.identityFile])).digest('hex').slice(0, 12);
    return fits(short) ? path.join(runtime, short) : null; // on macOS the folder has a long name
  }

  /** ssh's own options (exported for the tests). */
  options(login: Login): string[] {
    const { ssh } = login;
    const o = (name: string, value: string | number) => ['-o', `${name}=${value}`];
    const socket = this.socket(login);
    return [
      '-T',
      ...o('StrictHostKeyChecking', 'yes'),
      ...o('UserKnownHostsFile', `${inOption(this.knownHosts)} ~/.ssh/known_hosts`),
      ...o('UpdateHostKeys', 'no'),
      ...CONNECT_TIMEOUT,
      ...o('ServerAliveInterval', 15),
      ...o('ServerAliveCountMax', 4),
      ...o('Compression', 'yes'),
      ...o('LogLevel', 'ERROR'),
      // Nothing from ~/.ssh/config that opens more than this one command.
      ...o('ClearAllForwardings', 'yes'),
      ...o('ForwardAgent', 'no'),
      ...o('ForwardX11', 'no'),
      ...o('PermitLocalCommand', 'no'),
      ...o('RemoteCommand', 'none'),
      ...o('RequestTTY', 'no'),
      ...(socket ? [...o('ControlMaster', 'auto'), ...o('ControlPersist', 60), ...o('ControlPath', `"${socket}"`)] : [...o('ControlMaster', 'no'), ...o('ControlPath', 'none')]),
      ...(ssh.auth === 'password'
        ? [
            ...o('BatchMode', 'no'),
            ...o('PubkeyAuthentication', 'no'),
            ...o('PreferredAuthentications', 'password,keyboard-interactive'),
            // One attempt: hosting providers lock out addresses after a few wrong passwords.
            ...o('NumberOfPasswordPrompts', 1),
          ]
        : o('BatchMode', 'yes')),
      ...this.destinationOptions(login),
    ];
  }

  private destinationOptions({ ssh }: Login): string[] {
    return [
      ...(ssh.port ? ['-p', String(ssh.port)] : []),
      ...(ssh.user ? ['-l', ssh.user] : []),
      ...(ssh.identityFile ? ['-i', ssh.identityFile, '-o', 'IdentitiesOnly=yes'] : []),
    ];
  }

  /** User and server as ssh sees them after reading ~/.ssh/config. */
  private async resolve(login: Login): Promise<{ user: string; host: string }> {
    const r = await tool('ssh', ['-G', ...this.destinationOptions(login), '--', login.ssh.host], { timeoutMs: 10_000 });
    const text = r.stdout.toString('utf8');
    const user = /^user (.+)$/m.exec(text)?.[1];
    const host = /^hostname (.+)$/m.exec(text)?.[1];
    if (r.code !== 0 || !user || !host) throw new UserError(`ssh versteht die Angaben zum Server nicht: ${r.stderr.trim()}`);
    return { user, host };
  }

  /**
   * ssh starts the helper with the question as its only argument, so a small script holds the rest of the command. Not in
   * Windows: the question can come from the server, and a script there would run parts of it as commands. The program itself
   * recognises by its environment that ssh has started it.
   */
  private askpassProgram(): string {
    if (WINDOWS) {
      const [program, ...rest] = this.opts.askpass;
      if (rest.length > 1) throw new UserError('Die Anmeldung mit Passwort geht unter Windows nur mit dem fertig gebauten Programm.');
      return program!;
    }
    const file = path.join(this.opts.paths.data, 'askpass.sh');
    const content = `#!/bin/sh\nexec ${quote(this.opts.askpass)} "$1"\n`;
    let old = '';
    try {
      old = fs.readFileSync(file, 'utf8');
    } catch {
      /* not there yet */
    }
    if (old !== content) {
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, content, { mode: 0o700 });
      fs.renameSync(temp, file);
    }
    return file;
  }

  private version: Promise<string> | undefined;

  private async environment(login: Login, ticket: string): Promise<NodeJS.ProcessEnv> {
    const env = { ...process.env };
    delete env[ASKPASS_ENV];
    if (login.ssh.auth !== 'password') return { ...env, SSH_ASKPASS_REQUIRE: 'never' };
    if (WINDOWS) checkAskpass(await (this.version ??= tool('ssh', ['-V'], { timeoutMs: 10_000 }).then((r) => r.stderr)));
    const target: AskpassTarget = { site: login.id, ...(await this.resolve(login)), ticket };
    fs.writeFileSync(ticket, '', { mode: 0o600 });
    return { ...env, SSH_ASKPASS: this.askpassProgram(), SSH_ASKPASS_REQUIRE: 'force', [ASKPASS_ENV]: JSON.stringify(target) };
  }

  /** Runs one command on the server. Problems of the connection are thrown, everything else is in the result. */
  async exec(login: Login, command: readonly string[], opts: Omit<RunOptions, 'env'>): Promise<RunResult> {
    const line = quote(command);
    const ticket = path.join(this.opts.paths.runtime, `ticket-${crypto.randomBytes(6).toString('hex')}`);
    let r: RunResult;
    try {
      r = await tool('ssh', [...this.options(login), '--', login.ssh.host, line], { ...opts, env: await this.environment(login, ticket) });
    } finally {
      fs.rmSync(ticket, { force: true });
    }
    let problem: SshProblem | null = null;
    if (FAILED.includes(r.code)) {
      // PHP uses 255 as well: ssh's messages count. When the server has dropped the connection there may be none, but then the
      // shared connection is gone, too. In Windows there is none that could be asked: there a command that printed something has run.
      const silent = !r.stderr.trim() && !(WINDOWS ? r.printed : r.stdout.length);
      problem = problemIn(r.stderr) ?? (silent && !(await this.connected(login)) ? 'lost' : null);
    } else if (r.code === STOPPED && login.ssh.auth === 'password' && !r.timedOut && /^wp-assistant: /m.test(r.stderr)) {
      problem = 'login'; // the helper had no answer (any more) and stopped ssh
    }
    if (problem) throw new SshError(problem, explain(problem, login, r.stderr));
    return r;
  }

  /** Asks the server for its key without logging in. Nothing is stored. */
  async scanHostKey(login: Login): Promise<HostKey> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-assistant-'));
    try {
      const file = path.join(dir, 'known_hosts');
      const o = (name: string, value: string) => ['-o', `${name}=${value}`];
      const r = await tool(
        'ssh',
        [
          '-T', ...o('StrictHostKeyChecking', 'accept-new'), ...o('UserKnownHostsFile', inOption(file)), ...o('GlobalKnownHostsFile', '/dev/null'),
          ...o('HashKnownHosts', 'no'), ...o('UpdateHostKeys', 'no'), ...o('PreferredAuthentications', 'none'), ...o('BatchMode', 'yes'),
          ...o('ControlMaster', 'no'), ...o('ControlPath', 'none'), ...CONNECT_TIMEOUT, ...o('ClearAllForwardings', 'yes'),
          ...o('ForwardAgent', 'no'), ...o('PermitLocalCommand', 'no'), ...o('RemoteCommand', 'none'),
          ...this.destinationOptions(login), '--', login.ssh.host, 'true',
        ],
        { timeoutMs: 40_000 },
      );
      const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (!lines.trim()) throw new SshError('unreachable', explain('unreachable', login, r.stderr));
      const print = await tool('ssh-keygen', ['-lf', file], { timeoutMs: 10_000 });
      const m = /^\d+ (\S+) .*\((\S+)\)\s*$/m.exec(print.stdout.toString('utf8'));
      if (!m) throw new UserError('Der Fingerabdruck des Servers ist nicht lesbar.');
      return { fingerprint: m[1]!, type: m[2]!, lines };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  /** Remembers a key that the person has confirmed; replaces an older one of the same server. */
  async trust(key: HostKey): Promise<void> {
    const added = key.lines.split(/\r?\n/).filter(Boolean);
    const names = new Set(added.map((l) => l.split(' ')[0]!));
    let old = '';
    try {
      old = fs.readFileSync(this.knownHosts, 'utf8');
    } catch {
      /* the first server */
    }
    const kept = old.split(/\r?\n/).filter((l) => l && !names.has(l.split(' ')[0]!));
    fs.writeFileSync(this.knownHosts, `${[...kept, ...added].join('\n')}\n`, { mode: 0o600 });
  }

  /** Is there a connection that the next command would share? */
  private async connected(login: Login): Promise<boolean> {
    return !!this.socket(login) && (await tool('ssh', ['-O', 'check', ...this.options(login), '--', login.ssh.host], { timeoutMs: 10_000 })).code === 0;
  }

  /**
   * The next command logs in again, e.g. after the password was changed or the site was removed. Commands that are running
   * finish first ("stop", not "exit"): other sites and programs with the same server and user share the connection. So it
   * also stays as long as a command that hangs on the server, even when nobody waits for that one any more.
   */
  async close(login: Login): Promise<void> {
    if (!this.socket(login)) return;
    await tool('ssh', ['-O', 'stop', ...this.options(login), '--', login.ssh.host], { timeoutMs: 10_000 }).catch(() => {});
  }
}

/** Which problem ssh reports, null when the message is not from ssh. */
export function problemIn(stderr: string): SshProblem | null {
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED/.test(stderr)) return 'host-changed';
  if (/^Host key verification failed|^No \S+ host key is known for /m.test(stderr)) return 'host-unknown';
  if (/^\S+@\S+: Permission denied \(|Too many authentication failures/m.test(stderr)) return 'login';
  if (/^ssh: |^Connection (closed|reset) by |^kex_exchange_identification|^banner exchange|^Connection timed out/m.test(stderr)) return 'unreachable';
  if (/^client_loop: |^Connection to \S+ closed by remote host|^Timeout, server .* not responding|^mux_client/m.test(stderr)) return 'lost';
  return null;
}

function explain(problem: SshProblem, { ssh }: Login, stderr: string): string {
  const server = `${ssh.user ? `${ssh.user}@` : ''}${ssh.host}${ssh.port ? `:${ssh.port}` : ''}`;
  const helper = /^wp-assistant: (.+)$/m.exec(stderr)?.[1];
  const last = stderr.trim().split('\n').at(-1) ?? '';
  switch (problem) {
    case 'host-changed':
      return `Der Server ${server} weist sich mit einem anderen Schlüssel aus als beim Verbinden. Entweder wurde er neu eingerichtet, oder jemand gibt sich als dieser Server aus. Die Verbindung wurde abgebrochen. Frage beim Hoster nach, bevor du den neuen Fingerabdruck bestätigst.`;
    case 'host-unknown':
      return `Der Server ${server} ist noch nicht bestätigt. Vergleiche seinen Fingerabdruck und bestätige ihn.`;
    case 'login':
      if (helper === REASONS.missing) return `Für ${server} ist kein Passwort im Schlüsselbund gespeichert.`;
      if (helper === REASONS.question) return `Der Server ${server} fragt bei der Anmeldung nach mehr als dem Passwort, z. B. nach einem Code. Das geht hier nicht. Nutze einen SSH-Schlüssel.`;
      if (helper && helper !== REASONS.refused && ssh.auth === 'password') return `Die Anmeldung bei ${server} ist fehlgeschlagen: ${helper}`;
      return ssh.auth === 'password'
        ? `Der Server ${server} hat das Passwort abgelehnt.`
        : `Der Server ${server} hat keinen deiner SSH-Schlüssel angenommen. Ist der Schlüssel dort hinterlegt und im SSH-Agent geladen?`;
    case 'unreachable':
      return `Der Server ${server} ist nicht erreichbar (${last || 'keine Antwort'}).${
        /closed by|reset by|kex_exchange/.test(last) ? ' Nach mehreren Fehlanmeldungen sperren manche Server die Adresse für einige Minuten. Warte kurz und versuche es dann noch einmal.' : ''
      }`;
    case 'lost':
      return `Die Verbindung zu ${server} ist abgebrochen. Ein laufender Befehl kann noch zu Ende gelaufen sein.`;
  }
}
