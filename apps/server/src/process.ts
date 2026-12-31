/** Runs a local program without a shell, with a time limit and a limit for its output. */
import { spawn } from 'node:child_process';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';

export interface RunOptions {
  /** Text or a stream for the program's standard input; without it the input is empty. */
  stdin?: string | Buffer | Readable;
  /** Receives the output instead of `stdout` of the result; it is ended when the program ends. */
  sink?: Writable;
  timeoutMs: number;
  /** Output beyond this is thrown away (the program keeps running: a change must not be cut off in the middle). */
  maxBytes?: number;
  env?: NodeJS.ProcessEnv;
  /** Windows: the arguments are one line already and are passed on as they are. */
  verbatim?: boolean;
}

export interface RunResult {
  /** Exit code, null when the program was stopped. */
  code: number | null;
  stdout: Buffer;
  /** Something came on stdout, also when the sink has got it. */
  printed?: boolean;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
}

const MAX_STDERR = 64 * 1024;

/**
 * A program of Windows, always with its folder: Windows would look for a mere name in the current folder first, which can be a
 * project of somebody else.
 */
export const windowsProgram = (...name: string[]): string => path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', ...name);

export function run(file: string, args: readonly string[], opts: RunOptions): Promise<RunResult> {
  const maxBytes = opts.maxBytes ?? 8 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env: opts.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: opts.verbatim ?? false });
    const out: Buffer[] = [];
    const errors: Buffer[] = [];
    let size = 0;
    let errorSize = 0;
    let truncated = false;
    let printed = false;
    let timedOut = false;
    let failure: Error | undefined;
    let settled = false;

    const stop = () => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 2000).unref();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, opts.timeoutMs);
    const fail = (err: Error) => {
      failure ??= err;
      stop();
    };
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const done = () => {
        if (failure) return reject(failure);
        resolve({ code: timedOut ? null : code, stdout: Buffer.concat(out), printed, stderr: Buffer.concat(errors).toString('utf8'), timedOut, truncated });
      };
      if (opts.sink && !failure) opts.sink.end(done);
      else done();
    };

    child.on('error', (err) => {
      failure ??= err;
      finish(null);
    });
    child.on('close', (code) => finish(code));
    // A helper process that keeps the pipes open (ssh's shared connection) must not hold up the result.
    child.on('exit', (code) => setTimeout(() => finish(code), 3000).unref());

    child.stdout.once('data', () => (printed = true));
    if (opts.sink) {
      opts.sink.on('error', fail);
      child.stdout.pipe(opts.sink, { end: false });
    } else {
      child.stdout.on('data', (chunk: Buffer) => {
        const room = maxBytes - size;
        if (chunk.length > room) truncated = true;
        if (room > 0) out.push(chunk.subarray(0, room));
        size += Math.min(chunk.length, Math.max(room, 0));
      });
    }
    child.stderr.on('data', (chunk: Buffer) => {
      if (errorSize < MAX_STDERR) errors.push(chunk.subarray(0, MAX_STDERR - errorSize));
      errorSize += chunk.length;
    });

    child.stdin.on('error', () => {}); // the program may end without reading everything
    if (opts.stdin === undefined) child.stdin.end();
    else if (typeof opts.stdin === 'string' || Buffer.isBuffer(opts.stdin)) child.stdin.end(opts.stdin);
    else {
      opts.stdin.on('error', fail);
      opts.stdin.pipe(child.stdin);
    }
  });
}
