/** The log of every command: one JSON object per line. Passwords and keys in arguments are masked. */
import fs from 'node:fs';
import { maskSecrets } from './policy.js';

export interface JournalEntry {
  time: string;
  site: string;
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
  constructor(private readonly file: string) {}

  add(entry: Omit<JournalEntry, 'time'>): void {
    const line: JournalEntry = { time: new Date().toISOString(), ...entry, args: maskSecrets(entry.args).map((a) => (a.length > 300 ? `${a.slice(0, 300)}…` : a)) };
    if (line.error) line.error = line.error.slice(0, 500);
    try {
      if (fs.statSync(this.file).size > MAX_BYTES) fs.renameSync(this.file, `${this.file}.1`);
    } catch {
      /* the first entry */
    }
    fs.appendFileSync(this.file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
  }

  /** Newest first. */
  list(limit = 200): JournalEntry[] {
    const lines: string[] = [];
    for (const file of [`${this.file}.1`, this.file]) {
      try {
        lines.push(...fs.readFileSync(file, 'utf8').split('\n').filter(Boolean));
      } catch {
        /* not there */
      }
    }
    return lines.slice(-limit).reverse().flatMap((l) => {
      try {
        return [JSON.parse(l) as JournalEntry];
      } catch {
        return []; // a line cut off by a crash
      }
    });
  }
}
