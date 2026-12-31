/** Files for the media library: from approved folders on this computer or from an https link. */
import fs from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RefusedError, UserError } from './errors.js';
import { download, tooLarge, type DownloadOptions } from './safe-fetch.js';

export const MAX_MEDIA_BYTES = 200 * 1024 * 1024;

export interface MediaType {
  mime: string;
  ext: string;
}

const TYPES = {
  jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', mp4: 'video/mp4', mov: 'video/quicktime',
  webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', pdf: 'application/pdf',
} as const;
type Ext = keyof typeof TYPES;
export const SUPPORTED = 'JPEG, PNG, GIF, WebP, AVIF, MP4, MOV, WebM, MP3, M4A, WAV, OGG, PDF';
const LISTED = new Set([...Object.keys(TYPES), 'jpeg', 'm4v', 'oga', 'ogv']);

/** The type of a file by its first bytes; its name does not matter. */
export function mediaType(head: Buffer): MediaType | null {
  const ext = detect(head);
  return ext ? { ext, mime: TYPES[ext] } : null;
}

function detect(b: Buffer): Ext | null {
  const ascii = (from: number, to: number) => b.toString('latin1', from, to);
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (/^GIF8[79]a/.test(ascii(0, 6))) return 'gif';
  if (ascii(0, 4) === 'RIFF') return ascii(8, 12) === 'WEBP' ? 'webp' : ascii(8, 12) === 'WAVE' ? 'wav' : null;
  if (ascii(0, 5) === '%PDF-') return 'pdf';
  if (ascii(0, 4) === 'OggS') return 'ogg';
  if (ascii(0, 3) === 'ID3') return 'mp3';
  if (b.readUInt32BE(0) === 0x1a45dfa3) return ascii(0, 64).includes('webm') ? 'webm' : null;
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (brand === 'qt  ') return 'mov';
    if (/^M4[AB] $/.test(brand)) return 'm4a';
    return /^(isom|iso\d|mp4\d|avc1|dash|M4V |MSNV|3gp\d|f4v )$/.test(brand) ? 'mp4' : null;
  }
  // MPEG audio frame without ID3: sync bits, layer III, valid bit rate and sample rate
  if (b[0] === 0xff && (b[1]! & 0xe6) === 0xe2 && b[2]! >> 4 !== 0xf && b[2]! >> 4 !== 0 && (b[2]! & 0x0c) !== 0x0c) return 'mp3';
  return null;
}

/** A name that is safe on every server and in addresses: "Über uns – Team.PNG" → "ueber-uns-team.png". */
export function safeName(name: string, ext: string): string {
  const base = name
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');
  return `${base || 'datei'}.${ext}`;
}

/** An opened, checked file that is ready to be sent. */
export interface Media extends MediaType {
  /** File name for the media library */
  name: string;
  bytes: number;
  stream(): fs.ReadStream;
  close(): Promise<void>;
}

async function open(file: string, name: string, cleanup?: () => Promise<void>): Promise<Media> {
  let handle: FileHandle | undefined;
  try {
    handle = await fsp.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)); // Windows has neither
    const stat = await handle.stat();
    if (!stat.isFile()) throw new UserError('This is not a file.', 'Das ist keine Datei.');
    if (stat.size > MAX_MEDIA_BYTES) throw tooLarge(MAX_MEDIA_BYTES);
    const head = Buffer.alloc(64);
    const { bytesRead } = await handle.read(head, 0, 64, 0);
    const type = mediaType(head.subarray(0, bytesRead));
    if (!type) throw new UserError(`The content is not a supported media file (${SUPPORTED}).`, `Der Inhalt ist keine Datei, die hochgeladen werden kann (${SUPPORTED}).`);
    const opened = handle;
    return {
      ...type,
      name: safeName(name, type.ext),
      bytes: stat.size,
      stream: () => opened.createReadStream({ start: 0, end: Math.max(stat.size - 1, 0), autoClose: false }),
      close: async () => {
        await opened.close().catch(() => {});
        await cleanup?.();
      },
    };
  } catch (err) {
    await handle?.close().catch(() => {});
    await cleanup?.();
    throw err;
  }
}

// ------------------------------------------------------------------------------------------------ this computer

const inside = (folder: string, file: string) => file.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep);
const hidden = (relative: string) => relative.split(path.sep).some((part) => part.startsWith('.'));

/** In these folders of the home folder programs keep their data. What macOS puts there of a cloud belongs to the person. */
const PROGRAM_DATA: Partial<Record<NodeJS.Platform, RegExp>> = { win32: /^AppData(\\|$)/i, darwin: /^Library(\/(?!(Mobile Documents|CloudStorage)\/)|$)/i };

/** The same path in the way the file system compares it: Windows and macOS do not tell capital letters apart. */
const alike = (file: string) => (['win32', 'darwin'].includes(process.platform) ? file.normalize('NFC').toLowerCase() : file);

/** Checks a folder that the person wants to approve and returns its real path. */
export function approvableFolder(input: string, home = os.homedir(), platform = process.platform): string {
  let real: string;
  try {
    real = fs.realpathSync.native(path.resolve(input.replace(/^~(?=[\\/]|$)/, home)));
  } catch {
    throw new UserError(`Den Ordner „${input}“ gibt es nicht.`);
  }
  if (!fs.statSync(real).isDirectory()) throw new UserError(`„${input}“ ist kein Ordner.`);
  const realHome = fs.realpathSync.native(home);
  if (real === realHome || inside(real, realHome)) throw new UserError('Gib bitte einen einzelnen Ordner frei, nicht den ganzen Benutzerordner oder mehr.');
  const inHome = inside(realHome, real) ? path.relative(realHome, real) : '';
  if (hidden(inHome) || PROGRAM_DATA[platform]?.test(inHome)) throw new UserError('Versteckte Ordner enthalten oft Zugangsdaten und lassen sich nicht freigeben.');
  return real;
}

export interface MediaFile {
  file: string;
  bytes: number;
  modified: string;
}

/** macOS asks the person for some folders, e.g. "Downloads", and keeps the answer. */
const notAllowed = (folder: string) =>
  new UserError(
    `macOS does not let WP-Assistent read ${folder}. The user can allow it in the system settings under "Privacy & Security", "Files & Folders".`,
    `macOS lässt WP-Assistent den Ordner ${folder} nicht lesen. Erlauben kannst du es in den Systemeinstellungen unter „Datenschutz & Sicherheit“, „Dateien & Ordner“.`,
  );

const MAX_DEPTH = 6;
const MAX_SEEN = 20_000;

/** Media files in the approved folders, newest first. `query`: words that have to be in the path. */
export async function listMedia(folders: readonly string[], query = '', limit = 200): Promise<{ files: MediaFile[]; more: boolean; problems?: string[] }> {
  const words = query.toLowerCase().normalize('NFC').split(/\s+/).filter(Boolean);
  const files: MediaFile[] = [];
  const refused: UserError[] = [];
  let seen = 0;
  const walk = async (dir: string, root: string, depth: number): Promise<void> => {
    const entries = await fsp.readdir(dir, { withFileTypes: true }).catch((err: NodeJS.ErrnoException) => {
      if (dir === root && err.code === 'EPERM' && process.platform === 'darwin') refused.push(notAllowed(dir));
      return [];
    });
    for (const e of entries) {
      if (e.name.startsWith('.') || ++seen > MAX_SEEN) continue;
      const file = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < MAX_DEPTH) await walk(file, root, depth + 1);
      } else if (e.isFile() && LISTED.has(path.extname(e.name).slice(1).toLowerCase())) {
        const text = path.relative(root, file).toLowerCase().normalize('NFC');
        if (!words.every((w) => text.includes(w))) continue;
        const s = await fsp.stat(file).catch(() => null);
        if (s) files.push({ file, bytes: s.size, modified: s.mtime.toISOString() });
      }
    }
  };
  for (const folder of folders) await walk(folder, folder, 1);
  if (refused.length && refused.length === folders.length) throw refused[0]!;
  files.sort((a, b) => b.modified.localeCompare(a.modified));
  return { files: files.slice(0, limit), more: files.length > limit || seen > MAX_SEEN, ...(refused.length ? { problems: refused.map((r) => r.message) } : {}) };
}

/** Opens a file from an approved folder. Links that lead out of the folder and hidden files are refused. */
export async function openLocal(folders: readonly string[], file: string, name?: string): Promise<Media> {
  if (!folders.length) throw new RefusedError('No folder on this computer is approved yet. The user has to approve one in WP-Assistent first.', 'Es ist noch kein Ordner freigegeben.');
  const refused = new RefusedError(`This file is not in an approved folder. Approved: ${folders.join(', ')}. Only the user can approve more folders, in WP-Assistent.`, 'Die Datei liegt nicht in einem freigegebenen Ordner.');
  if (!path.isAbsolute(file) || file.includes('\0')) throw new UserError('Give the complete path of the file, as list_media_files returns it.', 'Der Agent hat keinen vollständigen Pfad angegeben.');
  // The same answer whether the file exists or not: agents must not explore the disk this way.
  const candidate = path.resolve(file);
  if (!folders.some((f) => inside(alike(f), alike(candidate)))) throw refused;
  let real: string;
  try {
    real = await fsp.realpath(candidate);
  } catch {
    throw new UserError(`The file does not exist: ${file}`, 'Die Datei gibt es nicht.');
  }
  const folder = folders.find((f) => inside(f, real));
  if (!folder || hidden(path.relative(folder, real))) throw refused;
  return open(real, name || path.basename(candidate));
}

// ------------------------------------------------------------------------------------------------------- the web

/** Downloads a file into `tempDir` and opens it. */
export async function openRemote(url: string, tempDir: string, name?: string, opts: Partial<DownloadOptions> = {}): Promise<Media> {
  const dir = await fsp.mkdtemp(path.join(tempDir, 'download-'));
  const cleanup = () => fsp.rm(dir, { recursive: true, force: true });
  const file = path.join(dir, 'file');
  try {
    const loaded = await download(url, file, { maxBytes: MAX_MEDIA_BYTES, timeoutMs: 10 * 60_000, ...opts });
    if (/^text\/html\b/i.test(loaded.contentType)) throw new UserError('The link leads to a web page, not to a file. Use the direct link to the file.', 'Der Link führt zu einer Webseite, nicht zu einer Datei.');
    let last = loaded.url.pathname.split('/').at(-1) ?? '';
    try {
      last = decodeURIComponent(last);
    } catch {
      /* keep it as it is */
    }
    return await open(file, name || last, cleanup);
  } catch (err) {
    await cleanup();
    throw err;
  }
}
