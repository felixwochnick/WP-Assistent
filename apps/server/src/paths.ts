/** Where the program keeps its files. All folders are readable by the user only. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Paths {
  /** sites.json, known_hosts */
  config: string;
  /** backups, log, helper script, downloads in progress */
  data: string;
  /** ssh control sockets, address and token of the running service; ideally emptied when the computer restarts */
  runtime: string;
}

/**
 * WP_ASSISTANT_HOME puts everything into one folder (tests). In Windows that has to be a folder which only the person can read, as
 * their own home is: the rights that this program gives its files mean nothing there.
 */
export function resolvePaths(env: NodeJS.ProcessEnv = process.env, home = os.homedir(), platform = process.platform): Paths {
  if (env.WP_ASSISTANT_HOME) {
    const root = path.resolve(env.WP_ASSISTANT_HOME);
    return { config: path.join(root, 'config'), data: path.join(root, 'data'), runtime: path.join(root, 'run') };
  }
  if (platform === 'darwin' || platform === 'win32') {
    // Not in AppData: when a program from the Microsoft Store (Claude Desktop can be one) starts this one, Windows leads
    // what it writes there to a folder of that program, and the app and the agent would no longer see the same files.
    const root = platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'wp-assistant') : path.join(home, '.wp-assistant');
    return { config: root, data: root, runtime: path.join(root, 'run') };
  }
  const data = path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'wp-assistant');
  return {
    config: path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'wp-assistant'),
    data,
    runtime: env.XDG_RUNTIME_DIR ? path.join(env.XDG_RUNTIME_DIR, 'wp-assistant') : path.join(data, 'run'),
  };
}

export function createFolders(paths: Paths): Paths {
  for (const dir of [paths.config, paths.data, paths.runtime]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return paths;
}

/** Replaces a file in one step, so a crash never leaves half a file. */
export function writeFileAtomic(file: string, content: string, mode = 0o600): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, content, { mode });
  moveOver(temp, file);
}

/** Renames a file to one that may exist. Windows refuses that as long as somebody reads one of the two, e.g. a virus scanner. */
export function moveOver(from: string, to: string): void {
  for (let i = 0; ; i++) {
    try {
      return fs.renameSync(from, to);
    } catch (err) {
      if (process.platform !== 'win32' || i === 20 || !['EPERM', 'EACCES', 'EBUSY'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}
