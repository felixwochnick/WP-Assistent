/**
 * What the window can ask for. The person sits in front of it, so this includes what Claude has no tool for: access level,
 * approved folders, putting backups back. The window imports the types of this file, nothing else.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { Assistant } from './assistant.js';
import type { Autostart } from './autostart.js';
import type { Clients } from './clients.js';
import { siteSchema, type SiteInput } from './config.js';
import { Connector, containerUser } from './connector.js';
import { germanOf, UserError } from './errors.js';
import type { Keyring } from './keyring.js';
import { approvableFolder } from './media.js';
import type { Paths } from './paths.js';
import { SshError, type Login, type SshProblem } from './ssh.js';
import { VERSION } from './version.js';
import type { Found } from './wordpress.js';

export interface ApiContext {
  paths: Paths;
  assistant: Assistant;
  keyring: Keyring;
  clients: Clients;
  autostart: Autostart;
  service: () => { running: boolean; background: boolean };
}

export type Answer<T> = { ok: true; value: T } | { ok: false; error: string; problem?: SshProblem };

function action<I extends z.ZodType, T>(input: I, run: (input: z.output<I>) => T | Promise<T>) {
  return { input, run };
}

const none = z.object({}).optional();
const site = z.object({ site: z.string() });
const pending = z.object({ id: z.string() });
const docker = z.object({ command: z.string(), container: z.string() });

/** Names of the fields in the form, for messages about what was typed. */
const FIELDS: Record<string, string> = {
  host: 'der Server', port: 'der Port', user: 'der Benutzer', identityFile: 'die Schlüsseldatei', name: 'der Name', path: 'der Ordner', command: 'das Programm', container: 'der Container',
};

/** Checks what was typed before it gets to the parts of the program that expect valid data. */
function typed<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const names = [...new Set(r.error.issues.map((i) => FIELDS[String(i.path.findLast((p) => typeof p === 'string'))] ?? 'eine Angabe'))];
  const text = names.join(' und ');
  throw new UserError(`${text[0]!.toUpperCase()}${text.slice(1)} ${names.length > 1 ? 'sind' : 'ist'} nicht gültig.`);
}

const atHome = (file: string) => file.replace(/^~(?=\/|$)/, os.homedir());

export function createApi({ paths, assistant, keyring, clients, autostart, service }: ApiContext) {
  const connector = new Connector(assistant, keyring);
  /** Sites that are being connected. */
  const open = new Map<string, { name: string; login: Login; installations: Found['installations'] }>();
  const opened = (id: string) => {
    const entry = open.get(id);
    if (!entry) throw new UserError('Das Verbinden wurde unterbrochen. Beginne bitte noch einmal.');
    return entry;
  };
  const found = <T extends Found>(id: string, result: T): T => {
    opened(id).installations = result.installations;
    return result;
  };
  const { config } = assistant;

  const actions = {
    state: action(none, () => {
      const { sites, mediaFolders, keepBackups } = config.read();
      return {
        version: VERSION, sites, mediaFolders, keepBackups, autostart: autostart.enabled(), service: service(),
        folders: { config: paths.config, backups: path.join(paths.data, 'backups') },
      };
    }),

    // ------------------------------------------------------------------------------------------ connected sites
    'site-check': action(site, (i) => assistant.wordpress.check(config.site(i.site))),
    'site-extensions': action(site, (i) => assistant.wordpress.extensions(config.site(i.site))),
    'site-access': action(site.extend({ access: z.enum(['read', 'write']) }), (i) => {
      config.site(i.site);
      config.update((c) => (c.sites.find((s) => s.id === i.site)!.access = i.access));
    }),
    'site-password': action(site.extend({ password: z.string().min(1) }), (i) => connector.setPassword(i.site, i.password)),
    'site-remove': action(site.extend({ backups: z.boolean() }), (i) => connector.remove(i.site, i.backups)),
    'key-scan': action(site, async (i) => {
      const { fingerprint, type } = await assistant.ssh.scanHostKey(config.site(i.site));
      return { fingerprint, type };
    }),
    'key-trust': action(site.extend({ fingerprint: z.string() }), async (i) => {
      const same = await connector.trustAgain(i.site, async (key) => key.fingerprint === i.fingerprint);
      if (!same) throw new UserError('Der Server hat jetzt wieder einen anderen Fingerabdruck. Prüfe ihn bitte noch einmal.');
    }),

    // ---------------------------------------------------------------------------------------- connecting a site
    'connect-scan': action(z.object({ name: z.string(), ssh: z.record(z.string(), z.unknown()) }), async (i) => {
      const { identityFile } = i.ssh;
      const { name, ssh } = typed(siteSchema.pick({ name: true, ssh: true }), {
        name: i.name.trim(),
        ssh: { ...i.ssh, ...(typeof identityFile === 'string' ? { identityFile: atHome(identityFile) } : {}) },
      });
      if (ssh.identityFile && !fs.existsSync(ssh.identityFile)) throw new UserError(`Die Schlüsseldatei gibt es nicht: ${ssh.identityFile}`);
      const login: Login = { id: connector.freeId(name), ssh };
      const { fingerprint, type } = await connector.scan(login);
      open.set(login.id, { name, login, installations: [] });
      return { id: login.id, fingerprint, type };
    }),
    'connect-login': action(pending.extend({ fingerprint: z.string(), password: z.string().optional() }), async (i) =>
      found(i.id, await connector.login(opened(i.id).login, i.fingerprint, i.password)),
    ),
    'connect-look': action(pending.extend({ docker }), async (i) => found(i.id, await connector.look(opened(i.id).login, i.docker))),
    'connect-finish': action(
      pending.extend({ kind: z.enum(['test', 'live']), path: z.string(), command: z.string(), docker: docker.optional() }),
      async (i) => {
        const { name, login, installations } = opened(i.id);
        const folder = i.path.trim().replace(/(?<=.)\/+$/, '');
        const input: SiteInput = {
          ...login, name, kind: i.kind, wp: { path: folder, command: i.command.trim().split(/\s+/) },
          ...(i.docker ? { docker: { ...i.docker, ...containerUser(installations, folder) } } : {}),
        };
        typed(siteSchema.omit({ access: true }), input);
        const done = await connector.finish(input);
        open.delete(i.id);
        return done;
      },
    ),
    'connect-abort': action(pending, async (i) => {
      const entry = open.get(i.id);
      open.delete(i.id);
      if (entry) await connector.abort(entry.login);
    }),

    // --------------------------------------------------------------------------------------- backups, media, log
    backups: action(site, (i) => assistant.backups.list(config.site(i.site).id)),
    'backup-restore': action(site.extend({ backup: z.string() }), (i) => assistant.restore(i.site, i.backup)),
    'keep-backups': action(z.object({ count: z.number().int().min(1).max(100) }), (i) => void config.update((c) => (c.keepBackups = i.count))),
    folders: action(none, () =>
      Promise.all(
        config.read().mediaFolders.map(async (folder) => {
          const { files, more } = await assistant.media(undefined, [folder]);
          return { folder, exists: fs.existsSync(folder), files: files.length, more, newest: files.slice(0, 3).map((f) => path.relative(folder, f.file)) };
        }),
      ),
    ),
    'folder-add': action(z.object({ folder: z.string() }), (i) => {
      const folder = approvableFolder(i.folder);
      config.update((c) => (c.mediaFolders = [...new Set([...c.mediaFolders, folder])]));
      return { folder };
    }),
    'folder-remove': action(z.object({ folder: z.string() }), (i) => void config.update((c) => (c.mediaFolders = c.mediaFolders.filter((f) => f !== i.folder)))),
    journal: action(z.object({ limit: z.number().int().min(1).max(1000) }), (i) => assistant.journal.list(i.limit)),

    // ---------------------------------------------------------------------------------------- Claude, autostart
    clients: action(none, () => ({ clients: clients.status(), stdio: clients.command })),
    'client-connect': action(z.object({ client: z.enum(['claude-desktop', 'claude-code']) }), (i) => clients.connect(i.client)),
    'client-disconnect': action(z.object({ client: z.enum(['claude-desktop', 'claude-code']) }), (i) => clients.disconnect(i.client)),
    autostart: action(z.object({ enabled: z.boolean() }), (i) => autostart.set(i.enabled)),
  };

  return {
    actions,
    /** Forgets passwords of sites that were not connected completely. */
    close: async () => {
      for (const { login } of open.values()) await connector.abort(login);
      open.clear();
    },
  };
}

export type Actions = ReturnType<typeof createApi>['actions'];
export type ActionName = keyof Actions;
export type ActionInput<K extends ActionName> = z.input<Actions[K]['input']>;
export type ActionOutput<K extends ActionName> = Awaited<ReturnType<Actions[K]['run']>>;

/** Runs one action; every problem becomes an answer that the window can show. */
export async function answer(actions: Actions, name: string, input: unknown): Promise<Answer<unknown>> {
  const found = Object.hasOwn(actions, name) ? (actions[name as ActionName] as { input: z.ZodType; run: (i: unknown) => unknown }) : null;
  if (!found) return { ok: false, error: `Unbekannte Anfrage: ${name}` };
  const checked = found.input.safeParse(input ?? undefined);
  if (!checked.success) return { ok: false, error: `Ungültige Anfrage: ${name}` };
  try {
    return { ok: true, value: (await found.run(checked.data)) ?? null };
  } catch (err) {
    if (!(err instanceof UserError)) process.stderr.write(`${name}: ${(err as Error)?.stack ?? err}\n`);
    return { ok: false, error: germanOf(err), ...(err instanceof SshError ? { problem: err.problem } : {}) };
  }
}
