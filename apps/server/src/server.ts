/** The HTTP side of the local service. It listens on 127.0.0.1 only, and every request except /health needs the token. */
import crypto from 'node:crypto';
import { toNodeHandler } from '@modelcontextprotocol/node';
import fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { Assistant } from './assistant.js';
import { createMcpEndpoint } from './mcp.js';
import { VERSION } from './version.js';

export interface ServerOptions {
  assistant: Assistant;
  /** mcp-stdio reads it from a file that only this user can read. */
  token: string;
  /** A newer version of the program wants to take over. */
  onStop: () => void;
}

export function sameSecret(a: string, b: string): boolean {
  const hash = (s: string) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

/** A server that web pages in a browser cannot reach: neither by a foreign name that leads to 127.0.0.1 nor by scripts. */
export function localServer(): FastifyInstance {
  const app = fastify({ logger: false, bodyLimit: 16 * 1024 * 1024 });
  app.addHook('onRequest', async (req, reply) => {
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '') || req.headers.origin !== undefined) {
      return reply.code(403).send({ error: 'forbidden' });
    }
  });
  return app;
}

/** Answers what is running, then ends: connections kept open for further requests would delay that by seconds. */
export async function closeServer(app: FastifyInstance): Promise<void> {
  const timer = setInterval(() => app.server.closeIdleConnections(), 50);
  await app.close().finally(() => clearInterval(timer));
}

export function buildServer({ assistant, token, onStop }: ServerOptions): FastifyInstance {
  const app = localServer();

  app.get('/health', async () => ({ name: 'wp-assistant', version: VERSION }));

  const endpoint = createMcpEndpoint(assistant);
  const handler = toNodeHandler(endpoint, { onerror: (err) => process.stderr.write(`mcp: ${err.message}\n`) });
  app.addHook('onClose', async () => endpoint.close());
  const preHandler = async (req: FastifyRequest, reply: FastifyReply) => {
    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
    if (!sameSecret(given, token)) return reply.code(401).header('www-authenticate', 'Bearer').send({ error: 'unauthorized' });
  };
  app.post('/stop', { preHandler }, async () => {
    setImmediate(onStop);
    return { ok: true };
  });
  app.route({
    method: ['POST', 'GET', 'DELETE'],
    url: '/mcp',
    preHandler,
    handler: async (req, reply) => {
      reply.hijack(); // the SDK writes the answer itself
      await handler(req.raw, reply.raw, req.body);
    },
  });
  return app;
}
