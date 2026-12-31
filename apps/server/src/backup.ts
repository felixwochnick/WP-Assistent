/**
 * Database backups before changes on live sites. They are kept on this computer, because on a hosting package nobody can
 * tell which folders of the server are public.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import type { Site } from './config.js';
import { messageOf, UserError } from './errors.js';
import { moveOver } from './paths.js';
import { lastLine, type WordPress } from './wordpress.js';

export interface Backup {
  id: string;
  site: string;
  createdAt: string;
  bytes: number;
}

/** mariadb-dump and mysqldump write this only at the very end. */
const COMPLETE = /-- Dump completed[^\n]*\s*$/;
const TIMEOUT = 30 * 60_000;
/** Date and time (UTC) to the millisecond, so that sorting by id is sorting by age: 20261230-020027-123 */
const ID = /^\d{8}-\d{6}-\d{3}$/;
const time = (b: Backup) => `${new Date(b.createdAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })} Uhr`;
const idAt = (ms: number) => new Date(ms).toISOString().replace(/[-:Z]/g, '').replace(/[T.]/g, '-');

/** Lets the dump through from its first line on: PHP warnings of the site stand before it and are not SQL (`heldBack`). */
function fromHeader(): Transform & { heldBack(): Buffer } {
  let waiting: Buffer | null = Buffer.alloc(0);
  const t = new Transform({
    transform(chunk: Buffer, _enc, done) {
      if (!waiting) return done(null, chunk);
      waiting = Buffer.concat([waiting, chunk]);
      const start = /^(-- |\/\*)/m.exec(waiting.toString('latin1'))?.index;
      if (start === undefined) return done(waiting.length > 1024 * 1024 ? new UserError('die Ausgabe ist kein Export einer Datenbank') : null);
      const rest = waiting.subarray(start);
      waiting = null;
      done(null, rest);
    },
  });
  return Object.assign(t, { heldBack: () => waiting ?? Buffer.alloc(0) });
}

/** Remembers the last bytes that pass through. */
function tail(size = 512): Transform & { text(): string } {
  let last = Buffer.alloc(0);
  const t = new Transform({
    transform(chunk: Buffer, _enc, done) {
      last = Buffer.concat([last, chunk]).subarray(-size);
      done(null, chunk);
    },
  });
  return Object.assign(t, { text: () => last.toString('latin1') });
}

export class Backups {
  constructor(private readonly dir: string, private readonly wordpress: WordPress, private readonly keep: () => number) {}

  private folder(siteId: string): string {
    return path.join(this.dir, siteId);
  }

  private file(siteId: string, id: string): string {
    if (!ID.test(id)) throw new UserError(`„${id}“ ist keine Sicherung.`);
    return path.join(this.folder(siteId), `${id}.sql.gz`);
  }

  /** Newest first. */
  list(siteId: string): Backup[] {
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.folder(siteId));
    } catch {
      return [];
    }
    return names
      .map((n) => n.replace(/\.sql\.gz$/, ''))
      .filter((id) => ID.test(id))
      .map((id) => {
        const s = fs.statSync(this.file(siteId, id));
        return { id, site: siteId, createdAt: s.mtime.toISOString(), bytes: s.size };
      })
      .sort((a, b) => b.id.localeCompare(a.id));
  }

  /** Saves the database completely or throws. `spare`: a backup that must not be rotated out. */
  async create(site: Site, spare?: string): Promise<Backup> {
    fs.mkdirSync(this.folder(site.id), { recursive: true, mode: 0o700 });
    let now = Date.now();
    while (fs.existsSync(this.file(site.id, idAt(now)))) now++;
    const id = idAt(now);
    const file = this.file(site.id, id);
    const part = `${file}.part`;
    const start = fromHeader();
    const end = tail();
    let closed: Promise<unknown> = Promise.resolve();
    try {
      const written = pipeline(start, end, zlib.createGzip(), fs.createWriteStream(part, { mode: 0o600 }));
      closed = written.catch(() => {}); // reported below
      const r = await this.wordpress.wp(site, ['db', 'export', '-'], { sink: start, timeoutMs: TIMEOUT });
      if (r.code !== 0) throw new UserError(lastLine({ ...r, stdout: start.heldBack() }));
      await written;
      if (!COMPLETE.test(end.text())) throw new UserError('der Export der Datenbank ist unvollständig');
      moveOver(part, file);
    } catch (err) {
      start.destroy();
      await closed; // Windows does not delete an open file
      fs.rmSync(part, { force: true });
      throw new UserError(`Die Sicherung der Datenbank von „${site.name}“ ist fehlgeschlagen: ${messageOf(err)}`);
    }
    for (const old of this.list(site.id).slice(this.keep())) if (old.id !== spare) fs.rmSync(this.file(site.id, old.id), { force: true });
    return this.list(site.id).find((b) => b.id === id)!;
  }

  /** Puts a backup back. The current state is saved first and returned, so this can be undone as well. */
  async restore(site: Site, id: string): Promise<Backup> {
    const file = this.file(site.id, id);
    if (!fs.existsSync(file)) throw new UserError(`Die Sicherung „${id}“ gibt es nicht.`);
    // Read it completely before anything changes: a damaged file must not reach the database.
    const end = tail();
    try {
      await pipeline(fs.createReadStream(file), zlib.createGunzip(), end, new Writable({ write: (_c, _e, done) => done() }));
    } catch (err) {
      throw new UserError(`Die Sicherung „${id}“ ist beschädigt: ${messageOf(err)}`);
    }
    if (!COMPLETE.test(end.text())) throw new UserError(`Die Sicherung „${id}“ ist unvollständig.`);
    const before = await this.create(site, id);
    const sql = zlib.createGunzip();
    pipeline(fs.createReadStream(file), sql).catch(() => {}); // an error ends the import, see run()
    const problem = await this.wordpress.wp(site, ['db', 'import', '-'], { stdin: sql, timeoutMs: TIMEOUT }).then((r) => (r.code === 0 ? null : lastLine(r)), messageOf);
    if (problem) throw new UserError(`Das Zurückspielen ist fehlgeschlagen: ${problem.replace(/\.$/, '')}. Der Stand davor liegt in der Sicherung vom ${time(before)} („${before.id}“).`);
    await this.wordpress.wp(site, ['cache', 'flush'], { timeoutMs: 60_000 }).catch(() => {});
    return before;
  }

  /** Deletes all backups of a site. */
  remove(siteId: string): void {
    fs.rmSync(this.folder(siteId), { recursive: true, force: true });
  }
}
