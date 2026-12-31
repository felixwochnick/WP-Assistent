/** The command line. Texts for people are German. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { oneLine } from './agents.js';
import { runApp, takeSecret } from './app-mode.js';
import { ASKPASS_ENV, runAskpass } from './askpass.js';
import { Assistant } from './assistant.js';
import { Clients, type ClientState } from './clients.js';
import type { SiteInput } from './config.js';
import { Connector } from './connector.js';
import { completeEnvironment } from './environment.js';
import { germanOf, UserError } from './errors.js';
import { systemKeyring } from './keyring.js';
import { launcher, self } from './launch.js';
import { approvableFolder } from './media.js';
import { createFolders, resolvePaths } from './paths.js';
import { AlreadyRunning, startService } from './service.js';
import type { HostKey } from './ssh.js';
import { runStdio } from './stdio.js';
import { Terminal } from './terminal.js';
import { VERSION } from './version.js';

const HELP = `WP-Assistent ${VERSION} – verbindet KI-Agenten mit deinen WordPress-Seiten

Seiten
  wp-assistant site add <Name> --host <Server> [--user <Benutzer>] [--port <Port>]
                               [--password | --key <Datei>] [--test | --live]
                               [--container <Name>] [--path <Ordner>] [--wp <Programm>]
  wp-assistant site list
  wp-assistant site test <Seite>              Verbindung prüfen, Versionen und Updates zeigen
  wp-assistant site access <Seite> read|write nur lesen oder Änderungen erlauben
  wp-assistant site kind <Seite> test|live    als Test oder Live einordnen (Live: Sicherung vor jeder Änderung)
  wp-assistant site password <Seite>          neues Passwort in den Schlüsselbund legen
  wp-assistant site trust <Seite>             neuen Fingerabdruck des Servers bestätigen
  wp-assistant site remove <Seite> [--backups]  Seite trennen (--backups: auch ihre Sicherungen löschen)

Medien und Sicherungen
  wp-assistant folder add|remove <Ordner>     Ordner, aus denen Agenten Dateien hochladen dürfen
  wp-assistant folder list
  wp-assistant backup list <Seite>
  wp-assistant backup restore <Seite> <Sicherung>
  wp-assistant log [<Anzahl>]

Agenten
  wp-assistant agent list                     welche es auf diesem Rechner gibt und welche verbunden sind
  wp-assistant agent connect|disconnect <Agent>
  wp-assistant mcp-config [<Agent>]           Eintrag zum Kopieren zeigen
  wp-assistant mcp-stdio                      so starten Agenten das Programm

Ein Mensch bestätigt im Terminal: eine Seite als Test einordnen, Änderungen an einer Live-Seite erlauben, ihre
Sicherungen zurückspielen oder löschen, einen Ordner freigeben und einen neuen Fingerabdruck.

  wp-assistant serve | version | help
`;

/** Texts of websites and agents are part of it: without the characters that control a terminal. */
const print = (text: string) => process.stdout.write(`${text.replace(/[^\P{Cc}\n\t]/gu, ' ')}\n`);

function need(value: string | undefined, what: string): string {
  if (!value) throw new UserError(`${what} fehlt. Hilfe: wp-assistant help`);
  return value;
}

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const time = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'medium' });

const STATES: Record<ClientState, string> = { off: 'nicht verbunden', connected: 'verbunden', outdated: 'verbunden mit einem alten Ort', other: 'anderes Programm eingetragen', error: 'Konfiguration nicht lesbar' };

/** Returns the exit code. */
export async function main(argv: readonly string[]): Promise<number> {
  const command = argv[0] ?? 'help';
  // In Windows ssh starts this program itself, with nothing but its question, see Ssh.askpassProgram.
  if (command === 'askpass' || process.env[ASKPASS_ENV]) {
    const r = await runAskpass(argv.at(-1) ?? '', process.env, systemKeyring());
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
      await runStdio(paths, [...launcher(), 'serve', '--background', ...(process.platform === 'win32' ? ['--detach'] : [])]);
      return -1; // runs until the agent closes the connection
    }
    if (command === 'mcp-config') {
      const clients = new Clients({ stdio: [...launcher(), 'mcp-stdio'] });
      return process.stdout.write(argv[1] ? clients.example(argv[1]) : `${clients.entry()}\n`), 0;
    }

    const assistant = new Assistant({ paths, askpass: [...self(), 'askpass'] });
    if (command === '--app') {
      await runApp({ paths, assistant, keyring: systemKeyring(), secret: takeSecret(process.env), input: process.stdin, emit: (event) => print(JSON.stringify(event)) });
      return 0;
    }
    if (command === 'serve' && argv.includes('--detach')) {
      // Windows: some agents end everything that they have started and what that has started in turn. The service is for
      // all agents, so nobody may be its parent: this process, which is in between, ends at once.
      spawn(self()[0]!, [...self().slice(1), ...argv.filter((a) => a !== '--detach')], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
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
    const clients = new Clients({ stdio: [...launcher(), 'mcp-stdio'] });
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
        // Agents may change a test site at once and without a backup, so nobody else may say that it is one.
        if (!values.live) terminal.needsPerson(' Mit --live geht es auch so, dann dürfen Agenten die Seite nur lesen.');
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
        const live = values.live || !(await terminal.person('Ist das eine Testseite, auf der nichts verloren gehen kann? Agenten dürfen sie sofort ändern, ohne Sicherung.'));
        if (live && values.test) throw new UserError('Nicht bestätigt, es wurde nichts gespeichert.');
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
          print(site.access === 'read' ? `Agenten dürfen nur lesen. Änderungen erlaubst du mit: wp-assistant site access ${site.id} write` : 'Agenten dürfen Änderungen machen.');
        } catch (err) {
          await connector.abort(login);
          throw err;
        }
        return 0;
      }
      case 'site list': {
        const { sites } = assistant.config.read();
        if (!sites.length) print('Noch keine Seite verbunden. Hilfe: wp-assistant help');
        for (const s of sites) print(`${s.id}\t${s.name}\t${s.kind === 'live' ? 'Live' : 'Test'}\t${s.access === 'write' ? 'Änderungen erlaubt' : 'Nur lesen'}`);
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
        if (extra === 'write' && site.kind === 'live' && site.access !== 'write' && !(await terminal.person(`„${site.name}“ ist live. Dürfen Agenten sie ändern?`))) return 1;
        assistant.config.update((c) => (c.sites.find((s) => s.id === site.id)!.access = extra));
        print(extra === 'write' ? `Agenten dürfen „${site.name}“ jetzt ändern.${site.kind === 'live' ? ' Vor jeder Änderung wird die Datenbank gesichert.' : ''}` : `„${site.name}“ steht auf „Nur lesen“.`);
        return 0;
      }
      case 'site kind': {
        if (extra !== 'test' && extra !== 'live') throw new UserError('Gib test oder live an.');
        const before = assistant.config.site(need(name, 'Die Seite'));
        if (extra === 'test' && before.kind === 'live' && !(await terminal.person(`„${before.name}“ als Test einordnen? Dann wird vor Änderungen nichts mehr gesichert.`))) return 1;
        const site = connector.setKind(before.id, extra);
        print(`„${site.name}“ ist jetzt als ${extra === 'live' ? 'Live' : 'Test'} eingeordnet. Agenten dürfen ${site.access === 'read' ? 'nur lesen' : 'Änderungen machen'}.`);
        return 0;
      }
      case 'site password':
        assistant.config.site(need(name, 'Die Seite'));
        await connector.setPassword(name!, await terminal.password('Neues SSH-Passwort: '));
        print('Das Passwort liegt im Schlüsselbund.');
        return 0;
      case 'site trust':
        terminal.needsPerson();
        if (!(await connector.trustAgain(need(name, 'Die Seite'), confirmKey))) throw new UserError('Nicht bestätigt, es wurde nichts geändert.');
        print('Der Server ist bestätigt.');
        return 0;
      case 'site remove': {
        const site = assistant.config.site(need(name, 'Die Seite'));
        const question = `„${site.name}“ trennen${values.backups ? ' und ihre Sicherungen löschen' : ''}? Die Webseite selbst bleibt, wie sie ist.`;
        if (!(await (values.backups && site.kind === 'live' ? terminal.person(question) : sure(question)))) return 1;
        await connector.remove(site.id, values.backups);
        print(`„${site.name}“ ist getrennt.`);
        return 0;
      }
      case 'folder add': {
        const folder = approvableFolder(need(name, 'Der Ordner'));
        if (!(await terminal.person(`Dürfen Agenten Dateien aus ${folder} auf deine Seiten hochladen?`))) return 1;
        assistant.config.update((c) => (c.mediaFolders = [...new Set([...c.mediaFolders, folder])]));
        print(`Agenten dürfen Dateien aus ${folder} hochladen.`);
        return 0;
      }
      case 'folder remove': {
        const folder = path.resolve(need(name, 'Der Ordner'));
        const real = fs.existsSync(folder) ? fs.realpathSync.native(folder) : folder;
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
        const question = `Die Datenbank von „${site.name}“ auf den Stand ${id} zurücksetzen? Alles, was seitdem auf der Seite entstanden ist, geht verloren.`;
        if (!(await (site.kind === 'live' ? terminal.person(question) : sure(question)))) return 1;
        const before = await assistant.restore(site.id, id);
        print(`Zurückgespielt. Der Stand davor liegt in der Sicherung ${before.id}.`);
        return 0;
      }
      case 'agent list':
        for (const c of clients.status()) print(`${c.id}\t${c.name}\t${STATES[c.state]}${c.installed || c.state !== 'off' ? '' : ' (nicht gefunden)'}${c.detail ? `\t${c.detail}` : ''}`);
        return 0;
      case 'agent connect': {
        const c = await clients.connect(need(name, 'Der Agent'));
        print(`${c.name} ist verbunden. ${c.next}`);
        return 0;
      }
      case 'agent disconnect':
        await clients.disconnect(need(name, 'Der Agent'));
        print('Die Verbindung ist getrennt.');
        return 0;
      default: {
        if (command === 'log') {
          for (const e of assistant.journal.list(Number(positionals[0]) || 30)) {
            print(`${time(e.time)}\t${oneLine(e.site)}\t${e.agent ?? '-'}\t${e.ok ? 'ok' : e.refused ? 'abgelehnt' : 'Fehler'}\t${oneLine([e.action, ...e.args].join(' '))}${e.backup ? `\tSicherung ${e.backup}` : ''}${e.error ? `\t${oneLine(e.error)}` : ''}`);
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
