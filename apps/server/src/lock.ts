/**
 * Locks between programs: the service and the command line are separate and may work on the same thing.
 *
 * A lock is an open exclusive transaction in an empty SQLite file. The system gives it back when the program ends, however
 * it ends, so nothing can be left over. The files stay: deleting them would let two programs in.
 */
import { DatabaseSync } from 'node:sqlite';

const BUSY = 5;

/** Takes the lock and returns how to give it back (keep that function), or null when somebody else has it. */
export function tryLock(file: string): (() => void) | null {
  const db = new DatabaseSync(file, { timeout: 0 });
  try {
    db.exec('BEGIN EXCLUSIVE');
  } catch (err) {
    db.close();
    if ((err as { errcode?: number }).errcode === BUSY) return null;
    throw err;
  }
  return () => {
    if (db.isOpen) db.close();
  };
}

export async function waitForLock(file: string, timeoutMs: number): Promise<(() => void) | null> {
  for (const end = Date.now() + timeoutMs; ; ) {
    const release = tryLock(file);
    if (release || Date.now() > end) return release;
    await new Promise((r) => setTimeout(r, 200));
  }
}
