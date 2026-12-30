/**
 * Connecting a site, step by step – the same for the command line and the window:
 *   scan      show the fingerprint of the server
 *   login     the person has confirmed it: remember the server, store the password, log in, look for WordPress
 *   look      look inside one container that the person has chosen
 *   finish    check WordPress and save the site
 *   abort     forget the password when the person stops in between
 */
import type { Assistant } from './assistant.js';
import { newSite, type Site, type SiteInput } from './config.js';
import { UserError } from './errors.js';
import type { Keyring } from './keyring.js';
import type { HostKey, Login } from './ssh.js';
import type { Found, SiteCheck } from './wordpress.js';

export interface LoginResult extends Found {
  /** Running containers, when there is Docker on the server and no WordPress next to it. */
  containers: { name: string; image: string }[];
}

/** Inside a container WP-CLI runs as the owner of the files, so that new files belong to the web server as well. */
export function containerUser(installations: Found['installations'], folder: string): { user?: string } {
  const owner = installations.find((i) => i.path === folder)?.owner;
  return owner && owner !== 'root' && owner !== 'UNKNOWN' ? { user: owner } : {};
}

export class Connector {
  private readonly keys = new Map<string, HostKey>();

  constructor(private readonly assistant: Assistant, private readonly keyring: Keyring) {}

  /** An id made of the name that no site has yet: "Meine Seite" → "meine-seite". */
  freeId(name: string): string {
    const base =
      name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-').slice(0, 34).replace(/^-+|-+$/g, '') || 'seite';
    const taken = new Set(this.assistant.config.read().sites.map((s) => s.id));
    let id = base;
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
    return id;
  }

  private isNew(id: string): void {
    if (this.assistant.config.read().sites.some((s) => s.id === id)) throw new UserError(`Es gibt schon eine Seite „${id}“.`);
  }

  async scan(login: Login): Promise<HostKey> {
    this.isNew(login.id);
    const key = await this.assistant.ssh.scanHostKey(login);
    this.keys.set(login.id, key);
    return key;
  }

  async login(login: Login, fingerprint: string, password?: string): Promise<LoginResult> {
    this.isNew(login.id);
    const key = this.keys.get(login.id);
    if (!key || key.fingerprint !== fingerprint) throw new UserError('Der Fingerabdruck stimmt nicht mit dem des Servers überein. Beginne bitte noch einmal.');
    const { ssh, wordpress } = this.assistant;
    await ssh.trust(key);
    if (login.ssh.auth === 'password') {
      if (!password) throw new UserError('Das Passwort fehlt.');
      await this.keyring.set(login.id, password);
    }
    try {
      await ssh.close(login); // no connection from an earlier attempt with other data
      await wordpress.checkShell(login);
      const found = await wordpress.find(login);
      const docker = found.docker[0];
      return { ...found, containers: docker ? await wordpress.containers(login, docker).catch(() => []) : [] };
    } catch (err) {
      await this.abort(login);
      throw err;
    }
  }

  look(login: Login, docker: NonNullable<Site['docker']>): Promise<Found> {
    return this.assistant.wordpress.find({ ...login, docker });
  }

  async finish(input: SiteInput): Promise<{ site: Site; check: SiteCheck }> {
    this.isNew(input.id);
    const site = newSite(input);
    const check = await this.assistant.wordpress.check(site);
    this.assistant.config.update((c) => c.sites.push(site));
    this.keys.delete(site.id);
    return { site, check };
  }

  async abort(login: Login): Promise<void> {
    if (this.assistant.config.read().sites.some((s) => s.id === login.id)) return;
    await this.assistant.ssh.close(login);
    if (login.ssh.auth === 'password') await this.keyring.delete(login.id).catch(() => {});
  }

  /** Confirms the new key of a server that was set up again. */
  async trustAgain(siteId: string, confirm: (key: HostKey) => Promise<boolean>): Promise<boolean> {
    const site = this.assistant.config.site(siteId);
    const key = await this.assistant.ssh.scanHostKey(site);
    if (!(await confirm(key))) return false;
    await this.assistant.ssh.close(site);
    await this.assistant.ssh.trust(key);
    return true;
  }

  async setPassword(siteId: string, password: string): Promise<void> {
    const site = this.assistant.config.site(siteId);
    if (site.ssh.auth !== 'password') throw new UserError(`„${site.name}“ nutzt die Anmeldung mit Schlüssel.`);
    await this.keyring.set(siteId, password);
    await this.assistant.ssh.close(site);
  }

  /** Forgets a site with its password. Its backups stay unless asked otherwise. */
  async remove(siteId: string, backups = false): Promise<void> {
    const site = this.assistant.config.site(siteId);
    await this.assistant.ssh.close(site);
    if (site.ssh.auth === 'password') await this.keyring.delete(siteId);
    this.assistant.config.update((c) => (c.sites = c.sites.filter((s) => s.id !== siteId)));
    if (backups) this.assistant.backups.remove(siteId);
  }
}
