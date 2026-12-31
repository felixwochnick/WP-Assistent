/**
 * What agents and the person can do with the sites. Every way to a site leads through here: access level, backup before
 * changes on live sites, one change at a time per site, and the log.
 */
import path from 'node:path';
import { Backups, type Backup } from './backup.js';
import { ConfigStore, type Site } from './config.js';
import { germanOf, RefusedError, UserError } from './errors.js';
import { Journal, type JournalEntry } from './journal.js';
import { waitForLock } from './lock.js';
import { listMedia, openLocal, openRemote, type Media, type MediaFile } from './media.js';
import type { Paths } from './paths.js';
import { checkArgs } from './policy.js';
import type { RunResult } from './process.js';
import type { DownloadOptions } from './safe-fetch.js';
import { Ssh } from './ssh.js';
import { lastLine, WordPress } from './wordpress.js';

export interface CommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  /** The output was longer and is cut off. */
  truncated: boolean;
  timedOut: boolean;
  backup?: string;
}

export interface UploadInput {
  file?: string | undefined;
  url?: string | undefined;
  title?: string | undefined;
  alt?: string | undefined;
  caption?: string | undefined;
  description?: string | undefined;
  filename?: string | undefined;
  post_id?: number | undefined;
  featured?: boolean | undefined;
}

export interface UploadResult {
  id: number;
  url: string;
  name: string;
  mime: string;
  bytes: number;
  backup?: string;
}

export interface Overview {
  /** The newest backup of every site, when an agent used it last, and when it was changed last. */
  sites: Record<string, { backup?: string; last?: { time: string; agent?: string }; change?: string }>;
  /** The latest entries of the log. */
  recent: JournalEntry[];
}

const MAX_OUTPUT = 200_000;
const READ_TIMEOUT = 2 * 60_000;
const WRITE_TIMEOUT = 15 * 60_000;

/**
 * Receives a file on the server in a new private folder and prints that folder, but only when every byte arrived: after a
 * broken connection the shell would otherwise go on with half a file.
 */
const RECEIVE = `umask 077
d=$(mktemp -d "\${TMPDIR:-/tmp}/wp-assistant.XXXXXX") || exit 8
if cat > "$d/$1" && [ "$(wc -c < "$d/$1")" -eq "$2" ]; then printf '%s\\n' "$d"; else rm -rf "$d"; exit 9; fi`;

export interface AssistantOptions {
  paths: Paths;
  askpass: readonly string[];
  /** For the tests. */
  download?: Partial<DownloadOptions>;
}

export class Assistant {
  readonly config: ConfigStore;
  readonly ssh: Ssh;
  readonly wordpress: WordPress;
  readonly backups: Backups;
  readonly journal: Journal;
  /** The last change of every site; never rejects. */
  private readonly queue = new Map<string, Promise<unknown>>();

  constructor(private readonly opts: AssistantOptions) {
    const { paths } = opts;
    this.config = new ConfigStore(path.join(paths.config, 'sites.json'));
    this.ssh = new Ssh({ paths, askpass: opts.askpass });
    this.wordpress = new WordPress(this.ssh);
    this.backups = new Backups(path.join(paths.data, 'backups'), this.wordpress, () => this.config.read().keepBackups);
    this.journal = new Journal(path.join(paths.data, 'journal.jsonl'));
  }

  sites(): Pick<Site, 'id' | 'name' | 'kind' | 'access'>[] {
    return this.config.read().sites.map(({ id, name, kind, access }) => ({ id, name, kind, access }));
  }

  overview(): Overview {
    const log = this.journal.list(Infinity);
    const sites: Overview['sites'] = {};
    for (const { id } of this.config.read().sites) {
      const backup = this.backups.list(id)[0]?.createdAt;
      const last = log.find((e) => e.site === id && !e.refused && e.action !== 'restore'); // that is done by a person
      // With a backup it may have changed something before it failed.
      const change = log.find((e) => e.site === id && e.action !== 'wp_read' && (e.ok || e.backup))?.time;
      sites[id] = { ...(backup ? { backup } : {}), ...(last ? { last: { time: last.time, ...(last.agent ? { agent: last.agent } : {}) } } : {}), ...(change ? { change } : {}) };
    }
    return { sites, recent: log.slice(0, 5) };
  }

  /** `agent`: its name for the log. */
  async read(siteId: string, args: readonly string[], agent?: string): Promise<CommandResult> {
    return this.logged({ site: siteId, action: 'wp_read', args, agent }, async () => {
      const site = this.config.site(siteId);
      checkArgs(args, 'read');
      return result(await this.wordpress.wp(site, args, { timeoutMs: READ_TIMEOUT, maxBytes: MAX_OUTPUT }));
    });
  }

  async write(siteId: string, args: readonly string[], stdin?: string, agent?: string): Promise<CommandResult> {
    return this.logged({ site: siteId, action: 'wp_write', args, agent }, (note) => {
      checkArgs(args, 'write');
      return this.change(siteId, note, async (site) =>
        result(await this.wordpress.wp(site, args, { timeoutMs: WRITE_TIMEOUT, maxBytes: MAX_OUTPUT, ...(stdin === undefined ? {} : { stdin }) })),
      );
    });
  }

  /** `folders`: all approved ones unless given. */
  async media(query?: string, folders = this.config.read().mediaFolders): Promise<{ folders: string[]; files: MediaFile[]; more: boolean; problems?: string[] }> {
    return { folders, ...(await listMedia(folders, query)) };
  }

  async upload(siteId: string, input: UploadInput, agent?: string): Promise<UploadResult> {
    const source = input.file ?? (input.url ?? '').replace(/[?#].*$/s, ''); // links may carry access keys
    return this.logged({ site: siteId, action: 'upload_media', args: [source], agent }, async (note) => {
      if (!input.file === !input.url) throw new UserError('Give either "file" or "url".', 'Der Agent hat keine Datei oder zwei auf einmal angegeben.');
      if (input.featured && !input.post_id) throw new UserError('A featured image needs "post_id".', 'Der Agent hat nicht angegeben, zu welchem Beitrag das Bild gehört.');
      writable(this.config.site(siteId)); // before anything is downloaded
      const media = input.file
        ? await openLocal(this.config.read().mediaFolders, input.file, input.filename)
        : await openRemote(input.url!, this.opts.paths.data, input.filename || input.title, this.opts.download);
      try {
        return await this.change(siteId, note, (site) => this.import(site, media, input));
      } finally {
        await media.close();
      }
    });
  }

  private async import(site: Site, media: Media, input: UploadInput): Promise<UploadResult> {
    const sent = await this.wordpress.onTarget(site, ['sh', '-c', RECEIVE, 'sh', media.name, String(media.bytes)], {
      stdin: media.stream(),
      timeoutMs: WRITE_TIMEOUT,
    });
    const folder = sent.stdout.toString('utf8').trim();
    if (sent.code === 9) throw new UserError('The file did not arrive completely. Nothing was imported, try again.', 'Die Datei kam nicht vollständig an.');
    if (sent.code !== 0) throw new UserError(`The server cannot receive the file: ${lastLine(sent)}`, `Der Server kann die Datei nicht annehmen: ${lastLine(sent)}`);
    if (!/^\/[^\0\n]*\/wp-assistant\.[A-Za-z0-9]{6}$/.test(folder)) throw new UserError('The server gave an unexpected answer while receiving the file.', 'Der Server hat beim Empfang der Datei unerwartet geantwortet.');
    try {
      const option = (name: string, value: string | undefined) => (value ? [`--${name}=${value}`] : []);
      const r = await this.wordpress.wp(
        site,
        [
          'media', 'import', `${folder}/${media.name}`, '--porcelain',
          ...option('title', input.title), ...option('alt', input.alt), ...option('caption', input.caption), ...option('desc', input.description),
          ...option('post_id', input.post_id?.toString()), ...(input.featured ? ['--featured_image'] : []),
        ],
        { timeoutMs: WRITE_TIMEOUT },
      );
      const id = Number(/^(\d+)\s*$/m.exec(r.stdout.toString('utf8'))?.[1]);
      if (r.code !== 0 || !id) throw new UserError(`WordPress did not accept the file: ${lastLine(r)}`, `WordPress hat die Datei nicht angenommen: ${lastLine(r)}`);
      const url = await this.wordpress.value(site, ['post', 'get', String(id), '--field=guid']);
      return { id, url, name: media.name, mime: media.mime, bytes: media.bytes };
    } finally {
      await this.wordpress.onTarget(site, ['rm', '-rf', '--', folder], { timeoutMs: 60_000 }).catch(() => {});
    }
  }

  async restore(siteId: string, backupId: string): Promise<Backup> {
    return this.logged({ site: siteId, action: 'restore', args: [backupId] }, (note) =>
      this.exclusive(siteId, async () => {
        const before = await this.backups.restore(this.config.site(siteId), backupId);
        note.backup = before.id;
        return before;
      }),
    );
  }

  /** Runs a change: only with the right access level, on live sites only after a backup. */
  private change<T extends object>(siteId: string, note: { backup?: string }, action: (site: Site) => Promise<T>): Promise<T & { backup?: string }> {
    writable(this.config.site(siteId));
    return this.exclusive(siteId, async () => {
      // Read again: the person may have changed the access level while this waited for its turn.
      const site = writable(this.config.site(siteId));
      if (site.kind === 'live') note.backup = (await this.backups.create(site)).id;
      const done = await action(site);
      return note.backup ? { ...done, backup: note.backup } : done;
    });
  }

  /** Waits until no change is running any more, e.g. before the program ends. */
  async settled(): Promise<void> {
    await Promise.all(this.queue.values());
  }

  /** One change at a time per site, in the order they came; other programs (command line) wait as well. */
  private exclusive<T>(siteId: string, action: () => Promise<T>): Promise<T> {
    const locked = async () => {
      const release = await waitForLock(path.join(this.opts.paths.runtime, `site-${siteId}.lock`), WRITE_TIMEOUT);
      if (!release) throw new UserError('Another change of this site is still running. Try again later.', 'Auf dieser Seite läuft noch eine andere Änderung. Versuche es später noch einmal.');
      try {
        return await action();
      } finally {
        release();
      }
    };
    const next = (this.queue.get(siteId) ?? Promise.resolve()).then(locked, locked);
    this.queue.set(siteId, next.catch(() => {}));
    return next;
  }

  private async logged<T extends object>(
    { site, action, args, agent }: { site: string; action: string; args: readonly string[]; agent?: string | undefined },
    run: (note: { backup?: string }) => Promise<T>,
  ): Promise<T> {
    const started = Date.now();
    const note: { backup?: string } = {};
    const add = (ok: boolean, error?: string, refused = false) =>
      this.journal.add({
        site, ...(agent ? { agent } : {}), action, args: [...args], ok, ms: Date.now() - started,
        ...(note.backup ? { backup: note.backup } : {}), ...(refused ? { refused } : {}), ...(error ? { error } : {}),
      });
    try {
      const value = await run(note);
      const error = 'exitCode' in value ? failureOf(args, value as unknown as CommandResult) : undefined;
      add(!error, error);
      return value;
    } catch (err) {
      add(false, germanOf(err), err instanceof RefusedError); // the person reads the log
      throw err;
    }
  }
}

function writable(site: Site): Site {
  if (site.access !== 'write') throw new RefusedError(`"${site.name}" is read-only. Only the user can allow changes, in WP-Assistent. Do not look for another way.`, 'Diese Seite steht auf „Nur lesen“.');
  return site;
}

/** Why a command failed, for the log; undefined when it did not. */
function failureOf(args: readonly string[], r: CommandResult): string | undefined {
  if (r.timedOut) return 'Keine Antwort innerhalb der Zeit. Auf dem Server kann der Befehl noch laufen.';
  // "plugin is-installed x" and the like answer "no" that way
  if (r.exitCode === 0 || (r.exitCode === 1 && !r.stderr && args.slice(1, 3).some((a) => a.startsWith('is-')))) return undefined;
  return r.stderr.split('\n').at(-1) || `Beendet mit Code ${r.exitCode}, ohne Meldung`;
}

function result(r: RunResult): CommandResult {
  return { exitCode: r.code, stdout: r.stdout.toString('utf8'), stderr: r.stderr.trim(), truncated: r.truncated, timedOut: r.timedOut };
}
