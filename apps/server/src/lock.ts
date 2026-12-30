/** Lock files: the service and the command line are separate programs and may work on the same thing. */
import fs from 'node:fs';

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Takes the lock and returns how to give it back, or null when another running program has it. */
export function tryLock(file: string): (() => void) | null {
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 });
      return () => fs.rmSync(file, { force: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
    let pid = 0;
    try {
      pid = Number(fs.readFileSync(file, 'utf8'));
    } catch {
      continue; // just given back
    }
    // An empty file belongs to a program that is writing its number right now.
    if (!pid || alive(pid)) return null;
    fs.rmSync(file, { force: true }); // left over from a crash
  }
  return null;
}

export async function waitForLock(file: string, timeoutMs: number): Promise<(() => void) | null> {
  for (const end = Date.now() + timeoutMs; ; ) {
    const release = tryLock(file);
    if (release || Date.now() > end) return release;
    await new Promise((r) => setTimeout(r, 200));
  }
}
