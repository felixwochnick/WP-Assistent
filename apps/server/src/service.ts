/**
 * Exactly one service runs per user. It writes its address and a fresh token into service.json in the runtime folder
 * (readable by the user only); mcp-stdio and the window find it there. The port is chosen by the system.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { Assistant } from './assistant.js';
import { UserError } from './errors.js';
import { tryLock } from './lock.js';
import { writeFileAtomic, type Paths } from './paths.js';
import { buildServer, closeServer } from './server.js';
import { VERSION } from './version.js';

export interface ServiceAddress {
  url: string;
  token: string;
  pid: number;
  version: string;
}

const addressFile = (paths: Paths) => path.join(paths.runtime, 'service.json');

/** The running service, null when there is none. */
export async function findService(paths: Paths): Promise<ServiceAddress | null> {
  try {
    const address = JSON.parse(fs.readFileSync(addressFile(paths), 'utf8')) as ServiceAddress;
    const res = await fetch(`${address.url}/health`, { signal: AbortSignal.timeout(3000) });
    return res.ok && ((await res.json()) as { name?: string }).name === 'wp-assistant' ? address : null;
  } catch {
    return null;
  }
}

/** Is version a older than b? ("0.9.1", "0.10.0") */
export function isOlder(a: string, b: string): boolean {
  return a.localeCompare(b, 'en', { numeric: true }) < 0;
}

/** Asks a service to end. It finishes what it is doing first. */
export async function stopService(service: ServiceAddress): Promise<void> {
  await fetch(`${service.url}/stop`, { method: 'POST', headers: { authorization: `Bearer ${service.token}` }, signal: AbortSignal.timeout(3000) }).catch(() => {});
}

export class AlreadyRunning extends UserError {
  constructor() {
    super('WP-Assistent läuft schon.');
  }
}

export interface Service extends ServiceAddress {
  stop(): Promise<void>;
  /** Resolves when the service has stopped. */
  stopped: Promise<void>;
}

/** idleMinutes: stops when nobody has asked for anything that long (started by mcp-stdio, without the window). */
export async function startService(paths: Paths, assistant: Assistant, opts: { idleMinutes?: number } = {}): Promise<Service> {
  // Two programs may want to start the service at the same moment.
  const unlock = tryLock(path.join(paths.runtime, 'service.lock'));
  if (!unlock) throw new AlreadyRunning();
  try {
    const token = crypto.randomBytes(32).toString('base64url');
    const app = buildServer({ assistant, token, onStop: () => void stop() });
    let active = 0;
    let last = Date.now();
    app.addHook('onRequest', async (req, reply) => {
      if (req.url === '/health') return; // programs look whether it is there, e.g. the window every few seconds
      active++;
      reply.raw.once('close', () => {
        active--;
        last = Date.now();
      });
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address: ServiceAddress = { url: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`, token, pid: process.pid, version: VERSION };
    writeFileAtomic(addressFile(paths), JSON.stringify(address));

    let done!: () => void;
    const stopped = new Promise<void>((r) => (done = r));
    let stopping: Promise<void> | undefined;
    const stop = () =>
      (stopping ??= (async () => {
        clearInterval(timer);
        fs.rmSync(addressFile(paths), { force: true });
        await closeServer(app);
        await assistant.settled(); // a change goes on when the one who asked for it is gone
        for (const site of assistant.config.read().sites) await assistant.ssh.close(site);
        unlock();
        done();
      })());
    const timer = setInterval(() => {
      if (opts.idleMinutes && !active && Date.now() - last > opts.idleMinutes * 60_000) void stop();
    }, 15_000);
    return { ...address, stop, stopped };
  } catch (err) {
    unlock();
    throw err;
  }
}
