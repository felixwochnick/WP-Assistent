/**
 * `wp-assistant --app`: how the desktop app runs this program as its hidden child process.
 *
 * - WP_ASSISTANT_UI_SECRET protects the interface for the window (POST /api/<action>, header x-wp-assistant-secret).
 * - Standard output carries one JSON event per line: ready (with the address) or error.
 * - It ends when its standard input is closed, so it never outlives the app – except to finish a change that is running.
 *
 * It also runs the service for agents. When another process has it already (an agent was started first), that one goes on and
 * this one takes over when it has ended. Both work on the same files and locks.
 */
import type { AddressInfo } from 'node:net';
import type { Readable } from 'node:stream';
import { answer, createApi } from './api.js';
import type { Assistant } from './assistant.js';
import { Autostart } from './autostart.js';
import { Clients } from './clients.js';
import { messageOf, UserError } from './errors.js';
import type { Keyring } from './keyring.js';
import { launcher } from './launch.js';
import type { Paths } from './paths.js';
import { closeServer, localServer, sameSecret } from './server.js';
import { AlreadyRunning, findService, isOlder, startService, stopService, type Service } from './service.js';
import { VERSION } from './version.js';

export type AppEvent = { event: 'ready'; url: string; version: string } | { event: 'error'; code: string; message: string };

/** Longer than any change with its backup: after that something hangs. */
const MAX_FINISH = 60 * 60_000;

/** Takes the secret out of the environment, so that ssh and other programs do not inherit it. */
export function takeSecret(env: NodeJS.ProcessEnv): string {
  const secret = env.WP_ASSISTANT_UI_SECRET ?? '';
  delete env.WP_ASSISTANT_UI_SECRET;
  if (secret.length < 32) throw new UserError('--app is started by the desktop app only.');
  return secret;
}

/** Runs the service for agents as long as no other process does. */
export class ServiceKeeper {
  private own: Service | undefined;
  private other = false;
  private timer: NodeJS.Timeout | undefined;
  private busy: Promise<void> | undefined;

  constructor(private readonly paths: Paths, private readonly assistant: Assistant, private readonly intervalMs = 3000) {}

  async start(): Promise<void> {
    await this.look();
    this.timer = setInterval(() => void (this.busy ??= this.look().finally(() => (this.busy = undefined))), this.intervalMs);
  }

  private async look(): Promise<void> {
    if (this.own) return;
    try {
      const service = await startService(this.paths, this.assistant);
      this.own = service;
      this.other = false;
      void service.stopped.then(() => (this.own = undefined));
    } catch (err) {
      if (!(err instanceof AlreadyRunning)) process.stderr.write(`service: ${messageOf(err)}\n`);
      const other = await findService(this.paths);
      this.other = other !== null;
      if (other && isOlder(other.version, VERSION)) await stopService(other); // left over from before an update
    }
  }

  state(): { running: boolean; background: boolean } {
    return { running: !!this.own || this.other, background: !this.own && this.other };
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.busy;
    await this.own?.stop();
  }
}

export interface AppOptions {
  paths: Paths;
  assistant: Assistant;
  keyring: Keyring;
  secret: string;
  input: Readable;
  emit: (event: AppEvent) => void;
}

/** Runs until `input` ends. */
export async function runApp({ paths, assistant, keyring, secret, input, emit }: AppOptions): Promise<void> {
  const closed = new Promise<void>((resolve) => input.once('end', resolve).once('close', resolve).once('error', () => resolve()).resume());
  const autostart = new Autostart(process.env.WP_ASSISTANT_APP);
  const keeper = new ServiceKeeper(paths, assistant);
  const api = createApi({ paths, assistant, keyring, autostart, clients: new Clients({ stdio: [...launcher(), 'mcp-stdio'] }), service: () => keeper.state() });
  const app = localServer();
  app.post<{ Params: { action: string } }>('/api/:action', async (req, reply) => {
    const given = req.headers['x-wp-assistant-secret'];
    if (typeof given !== 'string' || !sameSecret(given, secret)) return reply.code(401).send({ error: 'unauthorized' });
    return answer(api.actions, req.params.action, req.body);
  });
  try {
    await autostart.repair();
  } catch (err) {
    process.stderr.write(`autostart: ${messageOf(err)}\n`);
  }
  try {
    await keeper.start();
    await app.listen({ host: '127.0.0.1', port: 0 });
  } catch (err) {
    emit({ event: 'error', code: 'failed', message: messageOf(err) });
    await keeper.stop();
    throw err;
  }
  emit({ event: 'ready', url: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`, version: VERSION });

  await closed;
  setTimeout(() => process.exit(1), MAX_FINISH).unref();
  await Promise.all([keeper.stop(), closeServer(app).then(() => assistant.settled())]);
  await api.close();
}
