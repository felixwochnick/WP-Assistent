/** The connected sites and approved media folders: sites.json, written by this program only. */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { messageOf, UserError } from './errors.js';
import { writeFileAtomic } from './paths.js';

// Nothing may begin with "-": ssh and docker would read it as an option.
const word = (what: string) => z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.@+-]*$/, `${what}: only letters, digits and . _ - @ +`);
const absolute = z.string().regex(/^\/[^\0\r\n]*$/, 'an absolute path is needed');
/** On this computer; with Windows C:\… or \\server\… */
const local = z.string().regex(process.platform === 'win32' ? /^([A-Za-z]:[\\/]|\\\\)[^\0\r\n]*$/ : /^\/[^\0\r\n]*$/, 'an absolute path is needed');
const program = z.string().regex(/^[A-Za-z0-9_~/.][^\0\r\n]*$/, 'a program is needed');

export const siteSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'id: small letters, digits and "-"'),
  name: z.string().min(1).max(80),
  kind: z.enum(['test', 'live']),
  access: z.enum(['read', 'write']),
  ssh: z.object({
    host: z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9._:-]*$/, 'host: a name or address is needed'),
    port: z.number().int().min(1).max(65535).optional(),
    user: word('user').optional(),
    auth: z.enum(['key', 'password']),
    identityFile: local.optional(),
  }),
  wp: z.object({ path: absolute, command: z.array(program).min(1).max(5) }),
  docker: z.object({ command: program, container: word('container'), user: word('user').optional() }).optional(),
});
export type Site = z.infer<typeof siteSchema>;
export type SiteInput = Omit<Site, 'access'>;

const configSchema = z.object({
  version: z.literal(1),
  sites: z.array(siteSchema),
  mediaFolders: z.array(local),
  keepBackups: z.number().int().min(1).max(100),
});
export type Config = z.infer<typeof configSchema>;

/** A new live site is read-only until the person allows changes. */
export function newSite(input: SiteInput): Site {
  return parse(siteSchema, { ...input, access: input.kind === 'live' ? 'read' : 'write' }, 'The site');
}

function parse<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  throw new UserError(`${what} is not valid: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
}

export class ConfigStore {
  constructor(readonly file: string) {}

  read(): Config {
    let text: string;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, sites: [], mediaFolders: [], keepBackups: 10 };
      throw err;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (err) {
      throw new UserError(
        `${path.basename(this.file)} cannot be read (${messageOf(err)}). The file was not changed: ${this.file}`,
        `Die Einstellungen sind nicht lesbar (${messageOf(err)}). Die Datei wurde nicht verändert: ${this.file}`,
      );
    }
    return parse(configSchema, json, this.file);
  }

  /** Reads, changes and saves in one go (synchronous, so nothing gets in between). */
  update(change: (config: Config) => unknown): Config {
    const config = this.read();
    change(config);
    const checked = parse(configSchema, config, 'The configuration');
    const ids = checked.sites.map((s) => s.id);
    const twice = ids.find((id, i) => ids.indexOf(id) !== i);
    if (twice) throw new UserError(`There is already a site "${twice}".`, `Eine Seite „${twice}“ gibt es schon.`);
    writeFileAtomic(this.file, `${JSON.stringify(checked, null, 2)}\n`);
    return checked;
  }

  site(id: string): Site {
    const { sites } = this.read();
    const site = sites.find((s) => s.id === id);
    if (site) return site;
    throw new UserError(
      `There is no site "${id}". ${sites.length ? `Sites: ${sites.map((s) => s.id).join(', ')}` : 'No site is connected yet: the user has to connect one first.'}`,
      `Eine Seite „${id}“ gibt es nicht.`,
    );
  }
}
