/** The command line. Texts for people are German. */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { parseArgs } from 'node:util';
import { runApp, takeSecret } from './app-mode.js';
import { ASKPASS_ENV, runAskpass } from './askpass.js';
import { Assistant } from './assistant.js';
import type { SiteInput } from './config.js';
import { Connector } from './connector.js';
import { completeEnvironment, locations } from './environment.js';
import { germanOf, UserError } from './errors.js';
import { systemKeyring } from './keyring.js';
import { launcher, self } from './launch.js';
import { approvableFolder } from './media.js';
import { createFolders, resolvePaths } from './paths.js';
import { AlreadyRunning, startService } from './service.js';
import type { HostKey } from './ssh.js';
import { runStdio } from './stdio.js';
import { VERSION } from './version.js';

const HELP = `WP-Assistent ${VERSION} – verbindet Claude mit deinen WordPress-Seiten

Seiten
  wp-assistant site add <Name> --host <Server> [--user <Benutzer>] [--port <Port>]
                               [--password | --key <Datei>] [--test | --live]
                               [--container <Name>] [--path <Ordner>] [--wp <Programm>]
  wp-assistant site list
  wp-assistant site test <Seite>              Verbindung prüfen, Versionen und Updates zeigen
  wp-assistant site access <Seite> read|write nur lesen oder Änderungen erlauben
  wp-assistant site kind <Seite> test|live    als Test oder Echt einordnen (Echt: Sicherung vor jeder Änderung)
  wp-assistant site password <Seite>          neues Passwort in den Schlüsselbund legen
  wp-assistant site trust <Seite>             neuen Fingerabdruck des Servers bestätigen
  wp-assistant site remove <Seite> [--backups]  Seite trennen (--backups: auch ihre Sicherungen löschen)

Medien und Sicherungen
  wp-assistant folder add|remove <Ordner>     Ordner, aus denen Claude Dateien hochladen darf
  wp-assistant folder list
  wp-assistant backup list <Seite>
  wp-assistant backup restore <Seite> <Sicherung>
  wp-assistant log [<Anzahl>]

Claude
  wp-assistant mcp-config                     Eintrag für claude_desktop_config.json zeigen
  wp-assistant mcp-stdio                      so startet Claude Desktop das Programm

  wp-assistant serve | version | help
`;

const print = (text: string) => process.stdout.write(`${text}\n`);

/** One reader for all questions, so that answers from a pipe are not lost between two questions. */
class Terminal {
  private rl: readline.Interface | undefined;
  private lines: AsyncIterator<string> | undefined;
  private muted = false;

  private async next(question: string, hidden = false): Promise<string> {
    if (!this.rl) {
      const tty = process.stdin.isTTY === true;
      this.rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: tty });
      // Typed characters are echoed by readline itself: keep them back while a password is typed.
      const echo = this.rl as unknown as { _writeToOutput(s: string): void };
      const write = echo._writeToOutput.bind(this.rl);
      echo._writeToOutput = (s) => {
        if (!this.muted) write(s);
      };
      this.lines = this.rl[Symbol.asyncIterator]();
    }
    process.stderr.write(question);
    this.muted = hidden;
    const { value, done } = await this.lines!.next();
    this.muted = false;
    if (hidden) process.stderr.write('\n');
    if (done) throw new UserError('Abgebrochen.');
    return value;
  }

  async confirm(question: string): Promise<boolean> {
    return /^(j|ja|y|yes)$/i.test((await this.next(`${question} [j/N] `)).trim());
  }

  password(question: string): Promise<string> {
    return this.next(question, true);
  }

  close(): void {
    this.rl?.close();
  }
}

function need(value: string | undefined, what: string): string {
  if (!value) throw new UserError(`${what} fehlt. Hilfe: wp-assistant help`);
  return value;
}

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const time = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'medium' });

/** Returns the exit code. */
export async function main(argv: readonly string[]): Promise<number> {
  const command = argv[0] ?? 'help';
  if (command === 'askpass') {
    const r = await runAskpass(argv[1] ?? '', process.env, systemKeyring());
    if (r.error) process.stderr.write(`${r.error}\n`);
    process.stdout.write(r.out);
    // Started by ssh (never by hand): without an answer ssh must not go on, see runAskpass.
    if (r.code !== 0 && process.env[ASKPASS_ENV]) process.kill(process.ppid, 'SIGTERM');
    return r.code;
  }
  if (['version', '--version'].includes(command)) return print(VERSION), 0;
  if (['help', '--help', '-h'].includes(command)) return process.stdout.write(HELP), 0;

  completeEnvironment(process.env);
  const paths = createFolders(resolvePaths());
  const terminal = new Terminal();
  try {
    if (command === 'mcp-stdio') {
      await runStdio(paths, [...launcher(), 'serve', '--background']);
      return -1; // runs until Claude closes the connection
    }
    if (command === 'mcp-config') {
      const [program, ...args] = [...launcher(), 'mcp-stdio'];
      print(JSON.stringify({ mcpServers: { 'wp-assistant': { command: program, args, ...locations() } } }, null, 2));
      return 0;
    }

    const assistant = new Assistant({ paths, askpass: [...self(), 'askpass'] });
    if (command === '--app') {
      await runApp({ paths, assistant, keyring: systemKeyring(), secret: takeSecret(process.env), input: process.stdin, emit: (event) => print(JSON.stringify(event)) });
      return 0;
    }
    if (command === 'serve') {
      const service = await startService(paths, assistant, argv.includes('--background') ? { idleMinutes: 30 } : {});
      for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void service.stop());
      if (!argv.includes('--background')) print(`WP-Assistent ${VERSION} läuft auf ${service.url} (Strg+C beendet ihn)`);
      await service.stopped;
      return 0;
    }

    const { values, positionals } = parseArgs({
      args: argv.slice(1),
      allowPositionals: true,
      options: {
        host: { type: 'string' }, user: { type: 'string' }, port: { type: 'string' }, key: { type: 'string' }, password: { type: 'boolean' }, live: { type: 'boolean' }, test: { type: 'boolean' },
        container: { type: 'string' }, path: { type: 'string' }, wp: { type: 'string' }, fingerprint: { type: 'string' }, backups: { type: 'boolean' }, yes: { type: 'boolean' },
      },
    });
    const [action = 'list', name, extra] = positionals;
    const connector = new Connector(assistant, systemKeyring());
    const confirmKey = async (key: HostKey) => {
      if (values.fingerprint) return values.fingerprint === key.fingerprint;
      print(`Fingerabdruck des Servers (${key.type}):\n  ${key.fingerprint}\nVergleiche ihn mit der Angabe deines Hosters oder auf dem Server mit: ssh-keygen -lf /etc/ssh/ssh_host_${key.type.toLowerCase()}_key.pub`);
      return terminal.confirm('Ist das dein Server?');
    };
    const sure = async (question: string) => values.yes || (await terminal.confirm(question));

    switch (`${command} ${action}`) {
      case 'site add': {
        const title = need(name, 'Der Name der Seite');
        if (values.live && values.test) throw new UserError('Gib entweder --test oder --live an.');
        const login = {
          id: connector.freeId(title),
          ssh: {
            host: need(values.host, '--host'),
            ...(values.user ? { user: values.user } : {}),
            ...(values.port === undefined ? {} : { port: Number(values.port) }),
            auth: values.password ? ('password' as const) : ('key' as const),
            ...(values.key ? { identityFile: path.resolve(values.key) } : {}),
          },
        };
        const key = await connector.scan(login);
        if (!(await confirmKey(key))) throw new UserError('Nicht bestätigt, es wurde nichts gespeichert.');
        const live = values.live || (!values.test && !(await terminal.confirm('Ist das eine reine Testseite, auf der nichts verloren gehen kann?')));
        const password = values.password ? await terminal.password('SSH-Passwort: ') : undefined;
        const found = await connector.login(login, key.fingerprint, password);
        try {
          let docker: SiteInput['docker'];
          let { wp, installations } = found;
          if (values.container) {
            docker = { command: need(found.docker[0], 'Docker auf dem Server'), container: values.container };
            ({ wp, installations } = await connector.look(login, docker));
          } else if (!installations.length && !values.path && found.containers.length) {
            throw new UserError(`WordPress liegt nicht direkt auf dem Server. Läuft es in einem Container? Dann gib ihn mit --container an: ${found.containers.map((c) => c.name).join(', ')}`);
          }
          if (!values.path && installations.length > 1) throw new UserError(`Es gibt mehrere WordPress-Ordner. Wähle einen mit --path: ${installations.map((i) => i.path).join(', ')}`);
          const folder = values.path ?? installations[0]?.path;
          if (!folder) throw new UserError('WordPress wurde nicht gefunden. Gib den Ordner mit --path an.');
          const program = values.wp ?? wp[0];
          if (!program) throw new UserError('WP-CLI wurde nicht gefunden. Installiere es auf dem Server oder gib es mit --wp an.');
          const { site, check } = await connector.finish({ ...login, name: title, kind: live ? 'live' : 'test', wp: { path: folder, command: [program] }, ...(docker ? { docker } : {}) });
          print(`„${site.name}“ ist verbunden (${site.id}): WordPress ${check.version}, ${check.url}`);
          print(site.access === 'read' ? `Claude darf nur lesen. Änderungen erlaubst du mit: wp-assistant site access ${site.id} write` : 'Claude darf Änderungen machen.');
        } catch (err) {
          await connector.abort(login);
          throw err;
        }
        return 0;
      }
      case 'site list': {
        const { sites } = assistant.config.read();
        if (!sites.length) print('Noch keine Seite verbunden. Hilfe: wp-assistant help');
        for (const s of sites) print(`${s.id}\t${s.name}\t${s.kind === 'live' ? 'Echt' : 'Test'}\t${s.access === 'write' ? 'Änderungen erlaubt' : 'Nur lesen'}`);
        return 0;
      }
      case 'site test': {
        const c = await assistant.wordpress.check(assistant.config.site(need(name, 'Die Seite')));
        print(`${c.title} (${c.url})\nWordPress ${c.version}, WP-CLI ${c.wpCli}\nUpdates: ${c.updates.core} WordPress, ${c.updates.plugins} Plugins, ${c.updates.themes} Themes`);
        return 0;
      }
      case 'site access': {
        if (extra !== 'read' && extra !== 'write') throw new UserError('Gib read (nur lesen) oder write (Änderungen erlauben) an.');
        const site = assistant.config.site(need(name, 'Die Seite'));
        assistant.config.update((c) => (c.sites.find((s) => s.id === site.id)!.access = extra));
        print(extra === 'write' ? `Claude darf „${site.name}“ jetzt ändern.${site.kind === 'live' ? ' Vor jeder Änderung wird die Datenbank gesichert.' : ''}` : `„${site.name}“ steht auf „Nur lesen“.`);
        return 0;
      }
      case 'site kind': {
        if (extra !== 'test' && extra !== 'live') throw new UserError('Gib test oder live an.');
        const site = connector.setKind(need(name, 'Die Seite'), extra);
        print(`„${site.name}“ ist jetzt als ${extra === 'live' ? 'Echt' : 'Test'} eingeordnet. Claude darf ${site.access === 'read' ? 'nur lesen' : 'Änderungen machen'}.`);
        return 0;
      }
      case 'site password':
        assistant.config.site(need(name, 'Die Seite'));
        await connector.setPassword(name!, await terminal.password('Neues SSH-Passwort: '));
        print('Das Passwort liegt im Schlüsselbund.');
        return 0;
      case 'site trust':
        if (!(await connector.trustAgain(need(name, 'Die Seite'), confirmKey))) throw new UserError('Nicht bestätigt, es wurde nichts geändert.');
        print('Der Server ist bestätigt.');
        return 0;
      case 'site remove': {
        const site = assistant.config.site(need(name, 'Die Seite'));
        if (!(await sure(`„${site.name}“ trennen${values.backups ? ' und ihre Sicherungen löschen' : ''}? Die Webseite selbst bleibt, wie sie ist.`))) return 1;
        await connector.remove(site.id, values.backups);
        print(`„${site.name}“ ist getrennt.`);
        return 0;
      }
      case 'folder add': {
        const folder = approvableFolder(need(name, 'Der Ordner'));
        assistant.config.update((c) => (c.mediaFolders = [...new Set([...c.mediaFolders, folder])]));
        print(`Claude darf Dateien aus ${folder} hochladen.`);
        return 0;
      }
      case 'folder remove': {
        const folder = path.resolve(need(name, 'Der Ordner'));
        const real = fs.existsSync(folder) ? fs.realpathSync(folder) : folder;
        if (!assistant.config.read().mediaFolders.includes(real)) throw new UserError(`${real} ist nicht freigegeben.`);
        assistant.config.update((c) => (c.mediaFolders = c.mediaFolders.filter((f) => f !== real)));
        print(`${real} ist nicht mehr freigegeben.`);
        return 0;
      }
      case 'folder list':
        print(assistant.config.read().mediaFolders.join('\n') || 'Kein Ordner freigegeben.');
        return 0;
      case 'backup list': {
        const list = assistant.backups.list(assistant.config.site(need(name, 'Die Seite')).id);
        print(list.map((b) => `${b.id}\t${time(b.createdAt)}\t${size(b.bytes)}`).join('\n') || 'Keine Sicherungen.');
        return 0;
      }
      case 'backup restore': {
        const site = assistant.config.site(need(name, 'Die Seite'));
        const id = need(extra, 'Die Sicherung');
        if (!(await sure(`Die Datenbank von „${site.name}“ auf den Stand ${id} zurücksetzen? Alles, was seitdem auf der Seite entstanden ist, geht verloren.`))) return 1;
        const before = await assistant.restore(site.id, id);
        print(`Zurückgespielt. Der Stand davor liegt in der Sicherung ${before.id}.`);
        return 0;
      }
      default: {
        if (command === 'log') {
          for (const e of assistant.journal.list(Number(positionals[0]) || 30)) {
            print(`${time(e.time)}\t${e.site}\t${e.ok ? 'ok' : e.refused ? 'abgelehnt' : 'Fehler'}\t${e.action} ${e.args.join(' ')}${e.backup ? `\tSicherung ${e.backup}` : ''}${e.error ? `\t${e.error}` : ''}`);
          }
          return 0;
        }
        throw new UserError(`Den Befehl „${argv.slice(0, 2).join(' ')}“ gibt es nicht. Hilfe: wp-assistant help`);
      }
    }
  } catch (err) {
    process.stderr.write(`${err instanceof UserError || (err as { code?: string }).code?.startsWith('ERR_PARSE_ARGS') ? germanOf(err) : (err as Error)?.stack ?? err}\n`);
    return err instanceof AlreadyRunning ? 3 : 1;
  } finally {
    terminal.close();
  }
}
