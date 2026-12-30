/**
 * Downloads a file from an address that an agent names (and that may come from a web page), without letting it reach the
 * own network:
 *  - https only, also after a redirect; no user names in the address
 *  - the address is checked when the connection is made (own DNS lookup), so a name cannot change its target between a
 *    check and the request; private, loopback, link-local, multicast and IPv4-in-IPv6 addresses are refused
 *  - limits for size and time
 */
import dns from 'node:dns';
import fs from 'node:fs';
import https from 'node:https';
import type { IncomingMessage } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { messageOf, RefusedError, UserError } from './errors.js';

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) blocked.addSubnet(address, prefix, 'ipv6');

/** The networks this computer is in: with IPv6, devices at home have public addresses. */
function ownNetworks(interfaces: ReturnType<typeof os.networkInterfaces>): net.BlockList {
  const own = new net.BlockList();
  for (const { address, cidr, family } of Object.values(interfaces).flatMap((i) => i ?? [])) {
    const type = family === 'IPv4' ? 'ipv4' : 'ipv6';
    if (cidr) own.addSubnet(address.split('%')[0]!, Number(cidr.split('/')[1]), type);
    else own.addAddress(address.split('%')[0]!, type);
  }
  return own;
}

/** True for addresses that must not be contacted. */
export function isBlockedAddress(address: string, interfaces = os.networkInterfaces()): boolean {
  const family = net.isIP(address);
  if (family && !address.includes('%') && ownNetworks(interfaces).check(address, family === 4 ? 'ipv4' : 'ipv6')) return true;
  if (family === 4) return blocked.check(address, 'ipv4');
  if (family !== 6 || address.includes('%')) return true;
  // IPv4 inside IPv6 (::ffff:127.0.0.1): never needed, so all forms are refused instead of decoded.
  const normal = new URL(`http://[${address}]/`).hostname.slice(1, -1).toLowerCase();
  if (/^::(ffff:)?[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(normal) || normal.startsWith('::ffff:')) return true;
  return blocked.check(address, 'ipv6');
}

export interface DownloadOptions {
  maxBytes: number;
  timeoutMs: number;
  /** For the tests, which need a server on this computer. */
  isBlocked?: (address: string) => boolean;
  tls?: https.RequestOptions;
}

const MAX_REDIRECTS = 5;

/** Loads the address into `file` and returns where it was finally found. */
export async function download(address: string, file: string, opts: DownloadOptions): Promise<{ url: URL; contentType: string; bytes: number }> {
  const signal = AbortSignal.timeout(opts.timeoutMs);
  let next = address;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const url = parse(next, opts);
    const res = await request(url, opts, signal);
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.destroy();
      next = new URL(res.headers.location, url).href;
      continue;
    }
    if (status !== 200) {
      res.destroy();
      throw new UserError(`${url.host} answered with status ${status}. The link may have expired: get a new one from the service.`, `${url.host} hat mit Status ${status} geantwortet. Vielleicht ist der Link abgelaufen.`);
    }
    if (Number(res.headers['content-length'] ?? 0) > opts.maxBytes) {
      res.destroy();
      throw tooLarge(opts.maxBytes);
    }
    let bytes = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _enc, done) {
        bytes += chunk.length;
        if (bytes > opts.maxBytes) done(tooLarge(opts.maxBytes));
        else done(null, chunk);
      },
    });
    try {
      await pipeline(res, limit, fs.createWriteStream(file, { mode: 0o600 }), { signal });
    } catch (err) {
      throw err instanceof UserError ? err : failed(signal, err, `The download from ${url.host} stopped`, `Der Download von ${url.host} brach ab`);
    }
    return { url, contentType: String(res.headers['content-type'] ?? ''), bytes };
  }
  throw new UserError('The link leads through too many redirects.', 'Der Link leitet zu oft weiter.');
}

export function tooLarge(maxBytes: number): UserError {
  const mb = Math.round(maxBytes / 1024 / 1024);
  return new UserError(`The file is larger than ${mb} MB.`, `Die Datei ist größer als ${mb} MB.`);
}

function failed(signal: AbortSignal, err: unknown, what: string, german: string): UserError {
  return new UserError(`${what}: ${signal.aborted ? 'it took too long' : messageOf(err)}`, `${german}: ${signal.aborted ? 'Es dauerte zu lange' : messageOf(err)}`);
}

function parse(address: string, opts: DownloadOptions): URL {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new UserError('The link is not a complete address (https://…).', 'Der Link ist keine vollständige Adresse (https://…).');
  }
  if (url.protocol !== 'https:') throw new RefusedError('Only https links are allowed.', 'Nur Links mit https sind erlaubt.');
  if (url.username || url.password) throw new RefusedError('Links with a user name or password are not allowed.', 'Links mit Benutzername oder Passwort sind nicht erlaubt.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && (opts.isBlocked ?? isBlockedAddress)(host)) throw internal(host);
  return url;
}

const internal = (host: string) => new RefusedError(`${host} is in the own network. Only public addresses are allowed; for files on this computer use "file".`, `${host} liegt im eigenen Netz. Geladen wird nur von öffentlichen Adressen.`);

function request(url: URL, opts: DownloadOptions, signal: AbortSignal): Promise<IncomingMessage> {
  const isBlocked = opts.isBlocked ?? ((address) => isBlockedAddress(address));
  const lookup = (host: string, options: dns.LookupOptions, callback: (err: Error | null, address: string | dns.LookupAddress[], family?: number) => void) => {
    dns.lookup(host, { ...options, all: true }, (err, found) => {
      if (err) return callback(err, '');
      const allowed = (found as dns.LookupAddress[]).filter((a) => !isBlocked(a.address));
      const first = allowed[0];
      if (!first) return callback(internal(host), '');
      if (options.all) callback(null, allowed);
      else callback(null, first.address, first.family);
    });
  };
  return new Promise((resolve, reject) => {
    const req = https.get(url, { ...opts.tls, lookup: lookup as never, signal, headers: { accept: '*/*', 'user-agent': 'wp-assistant' } }, resolve);
    req.setTimeout(30_000, () => req.destroy(new Error('no answer')));
    req.on('error', (err) => reject(err instanceof UserError ? err : failed(signal, err, `${url.host} cannot be reached`, `${url.host} ist nicht erreichbar`)));
  });
}
