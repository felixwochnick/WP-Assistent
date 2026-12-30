/**
 * Passwords of the sites, kept only in the keyring of the system. Linux: any "Secret Service" (GNOME keyring, KWallet,
 * KeePassXC) through `secret-tool`, which reads and prints the password on its standard input and output, never in its
 * command line.
 */
import { UserError } from './errors.js';
import { run } from './process.js';

export interface Keyring {
  get(siteId: string): Promise<string | null>;
  set(siteId: string, password: string): Promise<void>;
  delete(siteId: string): Promise<void>;
}

const attributes = (siteId: string) => ['service', 'wp-assistant', 'site', siteId];

class SecretService implements Keyring {
  private async tool(args: string[], stdin?: string) {
    try {
      // Long enough for the person to unlock the keyring in the window that the system opens.
      return await run('secret-tool', args, { timeoutMs: 90_000, ...(stdin === undefined ? {} : { stdin }) });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      throw new UserError('Für Passwörter fehlt das Programm „secret-tool“ (Debian/Ubuntu: libsecret-tools, Arch: libsecret, Fedora: libsecret).');
    }
  }

  async get(siteId: string): Promise<string | null> {
    const r = await this.tool(['lookup', ...attributes(siteId)]);
    if (r.code === 0 && r.stdout.length) return r.stdout.toString('utf8');
    if (r.stderr.trim() || r.timedOut) throw this.failure(r.stderr);
    return null;
  }

  async set(siteId: string, password: string): Promise<void> {
    if (!password || /[\0\r\n]/.test(password)) throw new UserError('Das Passwort ist leer oder enthält einen Zeilenumbruch.');
    const r = await this.tool(['store', `--label=WP-Assistent: ${siteId}`, ...attributes(siteId)], password);
    if (r.code !== 0) throw this.failure(r.stderr);
    if ((await this.get(siteId)) !== password) throw new UserError('Der Schlüsselbund hat das Passwort nicht richtig gespeichert.');
  }

  async delete(siteId: string): Promise<void> {
    await this.tool(['clear', ...attributes(siteId)]);
  }

  private failure(detail: string): UserError {
    return new UserError(
      `Der Schlüsselbund des Systems antwortet nicht${detail.trim() ? ` (${detail.trim()})` : ''}. Ist er entsperrt? Ohne Schlüsselbund geht nur die Anmeldung mit SSH-Schlüssel.`,
    );
  }
}

export function systemKeyring(platform = process.platform): Keyring {
  if (platform === 'linux') return new SecretService();
  const missing = async (): Promise<never> => {
    throw new UserError('Passwörter gehen bisher nur unter Linux. Nutze hier einen SSH-Schlüssel.');
  };
  return { get: missing, set: missing, delete: async () => {} };
}
