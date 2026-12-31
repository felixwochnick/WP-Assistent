/**
 * Passwords of the sites, kept only in the keyring of the system. A program that comes with the system or with the app
 * reads and writes them, and the password goes through its standard input and output, never through its command line:
 *   Linux    any "Secret Service" (GNOME keyring, KWallet, KeePassXC) with `secret-tool`
 *   macOS    the login keychain with `security`
 *   Windows  the Credential Manager with the desktop app (src-tauri/src/credentials.rs), Windows has no program for it
 */
import path from 'node:path';
import { UserError } from './errors.js';
import { run, type RunResult } from './process.js';

export interface Keyring {
  get(siteId: string): Promise<string | null>;
  set(siteId: string, password: string): Promise<void>;
  delete(siteId: string): Promise<void>;
}

const SERVICE = 'wp-assistant';
const label = (siteId: string) => `WP-Assistent: ${siteId}`;

abstract class SystemKeyring implements Keyring {
  /** What to do when the program is missing. */
  protected abstract readonly missing: string;

  abstract get(siteId: string): Promise<string | null>;
  protected abstract store(siteId: string, password: string): Promise<RunResult>;
  abstract delete(siteId: string): Promise<void>;

  async set(siteId: string, password: string): Promise<void> {
    if (!password || /[\0\r\n]/.test(password)) throw new UserError('Das Passwort ist leer oder enthält einen Zeilenumbruch.');
    const r = await this.store(siteId, password);
    if (r.code !== 0) throw failure(r.stderr);
    if ((await this.get(siteId)) !== password) throw new UserError('Der Schlüsselbund hat das Passwort nicht richtig gespeichert.');
  }

  protected async tool(file: string, args: string[], stdin?: string): Promise<RunResult> {
    try {
      // Long enough for the person to unlock the keyring in the window that the system opens.
      return await run(file, args, { timeoutMs: 90_000, ...(stdin === undefined ? {} : { stdin }) });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      throw new UserError(this.missing);
    }
  }
}

const failure = (detail: string) =>
  new UserError(
    `Der Schlüsselbund des Systems antwortet nicht${detail.trim() ? ` (${detail.trim()})` : ''}. Ist er entsperrt? Ohne Schlüsselbund geht nur die Anmeldung mit SSH-Schlüssel.`,
  );

class SecretService extends SystemKeyring {
  protected readonly missing = 'Für Passwörter fehlt das Programm „secret-tool“ (Debian/Ubuntu: libsecret-tools, Arch: libsecret, Fedora: libsecret).';

  private attributes(siteId: string): string[] {
    return ['service', SERVICE, 'site', siteId];
  }

  async get(siteId: string): Promise<string | null> {
    const r = await this.tool('secret-tool', ['lookup', ...this.attributes(siteId)]);
    if (r.code === 0 && r.stdout.length) return r.stdout.toString('utf8');
    if (r.stderr.trim() || r.timedOut) throw failure(r.stderr);
    return null;
  }

  protected store(siteId: string, password: string): Promise<RunResult> {
    return this.tool('secret-tool', ['store', `--label=${label(siteId)}`, ...this.attributes(siteId)], password);
  }

  async delete(siteId: string): Promise<void> {
    await this.tool('secret-tool', ['clear', ...this.attributes(siteId)]);
  }
}

/** `password: "text"` or, with other characters than plain ones, `password: 0x74C3A4  "t\303\244"` (in macOS on stderr). */
export function keychainPassword(output: string): string | null {
  const [, hex, text] = /^password: (?:0x([0-9A-F]+)\b.*|"(.*)")$/m.exec(output) ?? [];
  return hex ? Buffer.from(hex, 'hex').toString('utf8') : (text ?? null);
}

class Keychain extends SystemKeyring {
  protected readonly missing = 'Für Passwörter fehlt das Programm /usr/bin/security.';

  private item(siteId: string): string[] {
    return ['-s', SERVICE, '-a', siteId];
  }

  async get(siteId: string): Promise<string | null> {
    const r = await this.tool('/usr/bin/security', ['find-generic-password', ...this.item(siteId), '-g']);
    if (r.code === 44) return null; // errSecItemNotFound
    const password = r.code === 0 ? keychainPassword(r.stderr) : null;
    if (password === null) throw failure(r.stderr);
    return password;
  }

  /** The command itself goes through the standard input, with the password as hexadecimal digits: nothing to quote. */
  protected store(siteId: string, password: string): Promise<RunResult> {
    return this.tool('/usr/bin/security', ['-i'], `add-generic-password -U ${this.item(siteId).join(' ')} -l "${label(siteId)}" -X ${Buffer.from(password).toString('hex')}\n`);
  }

  async delete(siteId: string): Promise<void> {
    await this.tool('/usr/bin/security', ['delete-generic-password', ...this.item(siteId)]);
  }
}

class CredentialManager extends SystemKeyring {
  protected readonly missing = 'Für Passwörter fehlt die Datei wp-assistant-app.exe. Installiere WP-Assistent neu.';
  /** The app lies next to this program. WP_ASSISTANT_KEYRING: another place, for tests with the program that is not built. */
  private readonly app = process.env.WP_ASSISTANT_KEYRING || path.join(path.dirname(process.execPath), 'wp-assistant-app.exe');

  async get(siteId: string): Promise<string | null> {
    const r = await this.tool(this.app, ['credential', 'get', siteId]);
    if (r.code === 0) return r.stdout.toString('utf8');
    if (r.code === 3) return null;
    throw failure(r.stderr);
  }

  protected store(siteId: string, password: string): Promise<RunResult> {
    return this.tool(this.app, ['credential', 'set', siteId], password);
  }

  async delete(siteId: string): Promise<void> {
    await this.tool(this.app, ['credential', 'delete', siteId]);
  }
}

export function systemKeyring(platform = process.platform): Keyring {
  if (platform === 'win32') return new CredentialManager();
  return platform === 'darwin' ? new Keychain() : new SecretService();
}
