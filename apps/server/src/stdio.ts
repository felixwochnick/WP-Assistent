/**
 * `wp-assistant mcp-stdio`: what agents start. It passes every tool call on to the local service and starts the
 * service when it is not running. Standard output carries MCP messages only.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { CLIENT_INFO_META_KEY, McpServer, type CallToolResult, type StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { agentName, CALL_SECONDS } from './agents.js';
import { messageOf } from './errors.js';
import { AGENT_HEADER } from './mcp.js';
import type { Paths } from './paths.js';
import { findService, isOlder, stopService, type ServiceAddress } from './service.js';
import { VERSION } from './version.js';

/** Arguments are checked by the service. */
function passthrough(schema: Record<string, unknown>): StandardSchemaWithJSON<Record<string, unknown>> {
  return {
    '~standard': {
      version: 1,
      vendor: 'wp-assistant',
      validate: (value: unknown) => ({ value: (value ?? {}) as Record<string, unknown> }),
      jsonSchema: { input: () => schema, output: () => schema },
    },
  };
}

export async function ensureService(paths: Paths, start: readonly string[]): Promise<ServiceAddress> {
  const running = await findService(paths);
  if (running && !isOlder(running.version, VERSION)) return running;
  if (running) await stopService(running); // left over from before an update
  const [command, ...args] = start;
  let failure = '';
  let ended = true;
  for (let i = 0; i < 150 && !failure; i++) {
    // Again when it could not start, because the old one still finishes something.
    if (ended && i % 10 === 0) {
      ended = false;
      // Not in the folder of the agent, which often is a project: Windows locks a folder that a program runs in.
      const child = spawn(command!, args, { cwd: paths.data, detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', (err) => (failure = err.message));
      child.on('exit', () => (ended = true));
      child.unref();
    }
    await new Promise((r) => setTimeout(r, 100));
    const address = await findService(paths);
    if (address) return address;
  }
  throw new Error(`The local service of WP-Assistent did not start${failure ? `: ${failure}` : ''}.`);
}

/** A connection to the service that is made again when the service was restarted in between. */
class Connection {
  private client: Promise<Client> | undefined;
  /** The service the client is connected to; every start of the service has its own token. */
  private token = '';
  /** Who makes the current call. Several agents can share one connection when a gateway stands in between. */
  private readonly agent = new AsyncLocalStorage<string | undefined>();

  constructor(private readonly paths: Paths, private readonly start: readonly string[]) {}

  get(): Promise<Client> {
    return (this.client ??= this.connect().catch((err) => {
      this.client = undefined;
      throw err;
    }));
  }

  private async connect(): Promise<Client> {
    const service = await ensureService(this.paths, this.start);
    this.token = service.token;
    const client = new Client({ name: 'wp-assistant-stdio', version: VERSION });
    const withAgent = (url: string | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const agent = this.agent.getStore();
      if (agent) headers.set(AGENT_HEADER, encodeURIComponent(agent));
      return fetch(url, { ...init, headers });
    };
    await client.connect(new StreamableHTTPClientTransport(new URL(`${service.url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${service.token}` } }, fetch: withAgent }));
    return client;
  }

  async call(name: string, args: Record<string, unknown>, agent: string | undefined): Promise<CallToolResult> {
    // Checked before the call: after a failed call nobody knows whether the change was made, so it is never repeated.
    if ((await findService(this.paths))?.token !== this.token) this.client = undefined;
    const client = await this.get();
    try {
      return (await this.agent.run(agent, () => client.callTool({ name, arguments: args }, { timeout: CALL_SECONDS * 1000 }))) as CallToolResult;
    } catch (err) {
      this.client = undefined;
      throw err;
    }
  }
}

export async function runStdio(paths: Paths, start: readonly string[]): Promise<void> {
  const connection = new Connection(paths, start);
  const client = await connection.get();
  const { tools } = await client.listTools();
  const instructions = client.getInstructions() ?? '';
  serveStdio(
    () => {
      const server = new McpServer({ name: 'wp-assistant', title: 'WP-Assistent', version: VERSION }, { instructions });
      for (const t of tools) {
        server.registerTool(
          t.name,
          { title: t.title ?? t.name, description: t.description ?? '', inputSchema: passthrough(t.inputSchema as Record<string, unknown>), ...(t.annotations ? { annotations: t.annotations } : {}) },
          async (args: Record<string, unknown>, ctx) => {
            // Newer agents say who they are in every request, older ones once at the beginning.
            const envelope = ctx.mcpReq.envelope as Record<string, { name?: string } | undefined> | undefined;
            const agent = agentName((envelope?.[CLIENT_INFO_META_KEY] ?? server.server.getClientVersion())?.name);
            try {
              return await connection.call(t.name, args, agent);
            } catch (err) {
              return { content: [{ type: 'text', text: `WP-Assistent did not answer (${messageOf(err)}). Check with wp_read whether a change was made before you repeat it.` }], isError: true };
            }
          },
        );
      }
      return server;
    },
    { onerror: (err) => process.stderr.write(`mcp-stdio: ${err.message}\n`) },
  );
}
