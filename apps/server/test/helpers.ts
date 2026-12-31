import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

export const WINDOWS = process.platform === 'win32';

/** Windows needs a moment until a program that has ended lets go of its files. */
export const removeDir = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });

const folders: string[] = [];
// Not after each test: its hooks run in the order they were made, so what uses the folder would still run, and Windows does not delete it then.
after(() => folders.forEach(removeDir));

/** A folder that is gone after the tests of the file. In Windows TEMP has to be a folder outside of AppData, which cannot be approved. */
export function tempDir(): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wpa-test-')));
  folders.push(dir);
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

/** The terminal of Windows. A process of its own, because node-pty keeps a thread that would keep the tests from ending. */
const PTY = `
  const [module, file, ...args] = process.argv.slice(1);
  const pty = require(module).spawn(file, args, { cols: 2000, rows: 50 });
  pty.onData((text) => process.send({ text }));
  pty.onExit(({ exitCode }) => setTimeout(() => process.send({ exitCode }, () => process.exit()), 100));
  process.on('message', (typed) => pty.write(typed + '\\r'));`;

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
    return new Promise((resolve) => {
      const pty = spawn(process.execPath, ['-e', PTY, process.env.WPA_PTY!, file!, ...args], { env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
      let code: number | null = null;
      pty.on('message', (m: { text?: string; exitCode?: number }) => {
        if (m.text !== undefined) read(m.text, (t) => pty.send(t));
        else code = m.exitCode!;
      });
      pty.on('close', () => resolve({ code, out }));
    });
  }
  // `script` gets its input from `cat`: a pipe of Node is a socket (in macOS a FIFO as well), and the `script` of macOS refuses that.
  const linux = ['-qec', command.map((a) => `'${a}'`).join(' '), '/dev/null'];
  const run = ['-c', 'exec 3<&0; exec < <(exec cat <&3 2>/dev/null) 3<&-; script "$@"; exit $?', 'bash', ...(process.platform === 'linux' ? linux : ['-q', '/dev/null', ...command])];
  return new Promise((resolve) => {
    const child = spawn('bash', run, { env: { ...env, SHELL: '/bin/sh' }, stdio: 'pipe' });
    child.stdin.on('error', () => {}); // it has ended
    child.stdout.on('data', (d) => read(String(d), (t) => child.stdin.write(`${t}\n`)));
    child.stderr.on('data', (d) => (out += d));
    child.on('exit', () => child.stdin.end());
    child.on('close', (code) => resolve({ code, out }));
  });
}
