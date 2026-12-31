/** The log of every command: one JSON object per line. Passwords and keys in arguments are masked. */
import fs from 'node:fs';
import { moveOver } from './paths.js';
import { maskSecrets } from './policy.js';

export interface JournalEntry {
  time: string;
  site: string;
  /** Who asked, as the agent introduced itself; missing when a person did it. */
  agent?: string;
  /** Tool or action, e.g. wp_write, upload_media, restore */
  action: string;
  args: string[];
  ok: boolean;
  ms: number;
  /** Backup made before the change */
  backup?: string;
  /** WP-Assistent did not allow it: nothing was run. */
  refused?: true;
  /** Why it was refused or failed */
  error?: string;
}

const MAX_BYTES = 5 * 1024 * 1024;

export class Journal {
  /** The entries of a file, oldest first, as long as it does not change. */
  private readonly read = new Map<string, { state: string; entries: JournalEntry[] }>();

  constructor(private readonly file: string) {}

  add(entry: Omit<JournalEntry, 'time'>): void {
    const line: JournalEntry = { time: new Date().toISOString(), ...entry, args: maskSecrets(entry.args).map((a) => (a.length > 300 ? `${a.slice(0, 300)}…` : a)) };
    line.site = line.site.slice(0, 100); // an agent may ask for a site that does not exist
    if (line.error) line.error = line.error.slice(0, 500);
    try {
      if (fs.statSync(this.file).size > MAX_BYTES) moveOver(this.file, `${this.file}.1`);
    } catch {
      /* the first entry */
    }
    fs.appendFileSync(this.file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
  }

  /** Newest first. `site`: only of this one, `changes`: without what only read. */
  list(limit = 200, { site, changes = false }: { site?: string | undefined; changes?: boolean | undefined } = {}): JournalEntry[] {
    const wanted = (e: JournalEntry) => (!site || e.site === site) && (!changes || e.action !== 'wp_read');
    const found: JournalEntry[] = [];
    for (const file of [this.file, `${this.file}.1`]) {
      const entries = this.entries(file);
      for (let i = entries.length - 1; i >= 0 && found.length < limit; i--) if (wanted(entries[i]!)) found.push(entries[i]!);
    }
    return found;
  }

  private entries(file: string): JournalEntry[] {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat) return [];
    const state = `${stat.ino} ${stat.size} ${stat.mtimeMs}`;
    const known = this.read.get(file);
    if (known?.state === state) return known.entries;
    const entries = fs.readFileSync(file, 'utf8').split('\n').flatMap((line) => {
      try {
        return line ? [JSON.parse(line) as JournalEntry] : [];
      } catch {
        return []; // a line cut off by a crash
      }
    });
    this.read.set(file, { state, entries });
    return entries;
  }
}
