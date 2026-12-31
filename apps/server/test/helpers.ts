import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';

export const WINDOWS = process.platform === 'win32';

/** Windows needs a moment until a program that has ended lets go of its files. */
export const removeDir = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });

/** A folder that is gone after the test. In Windows TEMP has to be a folder outside of AppData, which cannot be approved. */
export function tempDir(t: TestContext): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wpa-test-')));
  t.after(() => removeDir(dir));
  return dir;
}

/** Who may read and write a file. Windows has no such number: there the folder of the person decides. */
export const permissions = (file: string, otherwise = 0o600): number => (WINDOWS ? otherwise : fs.statSync(file).mode & 0o777);

/** A program written in JavaScript, in Windows the way npm installs one. Returns its file. */
export function writeProgram(file: string, code: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!WINDOWS) {
    fs.writeFileSync(file, `#!${process.execPath}\n${code}`, { mode: 0o755 });
    return file;
  }
  fs.writeFileSync(`${file}.js`, code);
  fs.writeFileSync(`${file}.cmd`, `@"${process.execPath}" "%~dp0${path.basename(file)}.js" %*\r\n`);
  return `${file}.cmd`;
}

/** What a program needs to run at all, and nothing that tells which agent has started the tests. */
export function plainEnv(home: string): Record<string, string> {
  const names = WINDOWS ? ['PATH', 'SystemRoot', 'ComSpec', 'TEMP', 'TMP', 'PATHEXT'] : ['PATH', 'TMPDIR'];
  return { ...Object.fromEntries(names.flatMap((n) => (process.env[n] ? [[n, process.env[n]]] : []))), HOME: home, USERPROFILE: home };
}

/** In Windows a terminal needs a module that is not part of this project: node-pty, its folder in WPA_PTY. */
export const noTerminal = WINDOWS && !process.env.WPA_PTY ? 'WPA_PTY is not set' : false;

/** Runs a program in a terminal. `answer` sees what came since the last answer and says what the person types now. */
export async function inTerminal(command: readonly string[], env: NodeJS.ProcessEnv, answer: (text: string) => string | undefined): Promise<{ code: number | null; out: string }> {
  let out = '';
  let answered = 0;
  const read = (text: string, write: (text: string) => void) => {
    out += text.replace(/\x1b(\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\))/g, ''); // Windows draws the screen
    const typed = answer(out.slice(answered));
    if (typed === undefined) return;
    answered = out.length;
    write(typed);
  };
  const [file, ...args] = command;
  if (WINDOWS) {
    interface Pty { onData(on: (text: string) => void): void; onExit(on: (e: { exitCode: number }) => void): void; write(text: string): void }
    const module = (await import(pathToFileURL(path.join(process.env.WPA_PTY!, 'lib/index.js')).href)) as { default: { spawn(file: string, args: string[], opts: object): Pty } };
    return new Promise((resolve) => {
      const pty = module.default.spawn(file!, args, { env, cols: 2000, rows: 50 });
      pty.onData((text) => read(text, (t) => pty.write(`${t}\r`)));
      pty.onExit(({ exitCode }) => setTimeout(() => resolve({ code: exitCode, out }), 100));
    });
  }
  // Not a pipe of Node, which is a socket: the `script` of macOS refuses that.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tty-'));
  execFileSync('mkfifo', [path.join(dir, 'in')]);
  const input = fs.openSync(path.join(dir, 'in'), 'r+');
  try {
    return await new Promise((resolve) => {
      const linux = ['-qec', command.map((a) => `'${a}'`).join(' '), '/dev/null'];
      const child = spawn('script', process.platform === 'linux' ? linux : ['-q', '/dev/null', ...command], { env: { ...env, SHELL: '/bin/sh' }, stdio: [input, 'pipe', 'pipe'] });
      child.stdout!.on('data', (d) => read(String(d), (t) => fs.writeSync(input, `${t}\n`)));
      child.stderr!.on('data', (d) => (out += d));
      child.on('close', (code) => resolve({ code, out }));
    });
  } finally {
    fs.closeSync(input);
    removeDir(dir);
  }
}
