/** WP-CLI on a connected site, directly on the server or inside a Docker container. */
import type { Site } from './config.js';
import { UserError } from './errors.js';
import type { RunOptions, RunResult } from './process.js';
import { QUOTE_SAMPLE } from './quote.js';
import type { Login, Ssh } from './ssh.js';

export interface SiteCheck {
  /** Version of WordPress */
  version: string;
  wpCli: string;
  url: string;
  title: string;
  updates: { plugins: number; themes: number; core: number };
}

export interface Extension {
  name: string;
  title: string;
  version: string;
  /** active, inactive, must-use, parent … */
  status: string;
  /** The newer version, when there is one. */
  update?: string;
}

export interface Found {
  /** Programs named wp, the best one first. */
  wp: string[];
  docker: string[];
  /** Folders with a WordPress and the user they belong to. */
  installations: { path: string; owner: string }[];
}

const SECOND = 1000;

/** Looks in the usual places: without an interactive shell, wp and docker are often not in PATH. */
const FIND_SCRIPT = `
one() { [ -n "$2" ] && [ -f "$2" ] && echo "$1:$2"; }
for p in "$(command -v wp 2>/dev/null)" /usr/local/bin/wp /usr/bin/wp /opt/homebrew/bin/wp "$HOME/bin/wp" "$HOME/.local/bin/wp" "$HOME/wp-cli.phar"; do one wp "$p"; done
for p in "$(command -v docker 2>/dev/null)" /usr/local/bin/docker /usr/bin/docker /opt/homebrew/bin/docker "$HOME/.orbstack/bin/docker" /Applications/Docker.app/Contents/Resources/bin/docker; do one docker "$p"; done
find "$HOME" /var/www /srv /usr/share/nginx /bitnami /opt/bitnami -maxdepth 4 -name wp-load.php -type f 2>/dev/null | sort -u | head -n 20 | while IFS= read -r f; do
  d=\${f%/*}
  o=$(stat -c %U "$d" 2>/dev/null || stat -f %Su "$d" 2>/dev/null)
  echo "path:$o:$d"
done
exit 0`;

export class WordPress {
  constructor(private readonly ssh: Ssh) {}

  /** Runs a program where WordPress lives: on the server or in the site's container. */
  onTarget(site: Pick<Site, 'id' | 'ssh' | 'docker'>, command: readonly string[], opts: Omit<RunOptions, 'env'>): Promise<RunResult> {
    const { docker } = site;
    const prefix = docker
      ? [docker.command, 'exec', ...(opts.stdin === undefined ? [] : ['-i']), ...(docker.user ? ['-u', docker.user] : []), docker.container]
      : [];
    return this.ssh.exec(site, [...prefix, ...command], opts);
  }

  wp(site: Site, args: readonly string[], opts: Omit<RunOptions, 'env'>): Promise<RunResult> {
    return this.onTarget(site, [...site.wp.command, `--path=${site.wp.path}`, '--no-color', ...args], opts);
  }

  /** Like wp(), but returns the trimmed output and throws when the command fails. */
  async value(site: Site, args: readonly string[]): Promise<string> {
    const r = await this.wp(site, args, { timeoutMs: 60 * SECOND });
    if (r.code !== 0) throw new UserError(`„wp ${args.slice(0, 2).join(' ')}“ ist fehlgeschlagen: ${lastLine(r)}`);
    return r.stdout.toString('utf8').trim();
  }

  /** Does the login shell pass special characters on unchanged? Without that nothing may run there. */
  async checkShell(login: Login): Promise<void> {
    const r = await this.ssh.exec(login, ['printf', '%s', QUOTE_SAMPLE], { timeoutMs: 40 * SECOND });
    // The ssh server of macOS, for example, never answers after a wrong password.
    if (r.timedOut) throw new UserError('Der Server hat nicht innerhalb von 40 Sekunden geantwortet. Prüfe die Zugangsdaten und versuche es noch einmal.');
    if (r.stdout.toString('utf8') !== QUOTE_SAMPLE) {
      throw new UserError('Die Shell dieses Servers gibt Sonderzeichen nicht unverändert weiter. Diese Seite lässt sich nicht sicher verbinden.');
    }
  }

  async check(site: Site): Promise<SiteCheck> {
    await this.checkShell(site); // opens the connection that the other commands share
    // One line each. PHP warnings of the site may stand before it.
    const line = async (args: string[]) => (await this.value(site, args)).split('\n').at(-1)!;
    const version = await line(['core', 'version']);
    const count = async (args: string[]) => Number.parseInt(await line(args), 10) || 0;
    const [wpCli, url, title, plugins, themes, core] = await Promise.all([
      line(['cli', 'version']),
      line(['option', 'get', 'siteurl']),
      line(['option', 'get', 'blogname']),
      count(['plugin', 'list', '--update=available', '--format=count']),
      count(['theme', 'list', '--update=available', '--format=count']),
      count(['core', 'check-update', '--format=count']),
    ]);
    return { version, wpCli: wpCli.replace(/^WP-CLI /, ''), url, title, updates: { plugins, themes, core } };
  }

  /** The installed plugins and themes. */
  async extensions(site: Site): Promise<{ plugins: Extension[]; themes: Extension[] }> {
    await this.checkShell(site); // one login for both lists, also when it is refused
    const list = async (type: 'plugin' | 'theme'): Promise<Extension[]> => {
      const text = await this.value(site, [type, 'list', '--fields=name,title,version,status,update,update_version', '--format=json']);
      let rows: Record<string, string>[];
      try {
        rows = JSON.parse(text.slice(Math.max(text.search(/^\[/m), 0))) as Record<string, string>[]; // PHP warnings may stand before it
      } catch {
        throw new UserError(`WordPress hat die Liste der ${type === 'plugin' ? 'Plugins' : 'Themes'} nicht lesbar ausgegeben: ${text.slice(0, 200)}`);
      }
      return rows.map((r) => ({
        name: r.name ?? '', title: r.title || r.name || '', version: r.version ?? '', status: r.status ?? '',
        ...(r.update === 'available' ? { update: r.update_version || '?' } : {}),
      }));
    };
    const [plugins, themes] = await Promise.all([list('plugin'), list('theme')]);
    return { plugins, themes };
  }

  /** Looks for WP-CLI, Docker and WordPress on the server, or in one container that the person has chosen. */
  async find(target: Pick<Site, 'id' | 'ssh' | 'docker'>): Promise<Found> {
    const r = await this.onTarget(target, ['sh', '-c', FIND_SCRIPT], { timeoutMs: 60 * SECOND });
    if (r.code !== 0) throw new UserError(`Die Suche auf dem Server ist fehlgeschlagen: ${lastLine(r)}`);
    const found: Found = { wp: [], docker: [], installations: [] };
    for (const line of r.stdout.toString('utf8').split('\n')) {
      const m = /^(wp|docker|path):(.+)$/.exec(line);
      if (!m) continue;
      const value = m[2]!;
      if (m[1] === 'path') {
        const i = value.indexOf(':');
        found.installations.push({ owner: value.slice(0, i), path: value.slice(i + 1) });
      } else {
        const list = found[m[1] as 'wp' | 'docker'];
        if (!list.includes(value)) list.push(value);
      }
    }
    return found;
  }

  /** The running containers. Only their names are read, nothing is started in them. */
  async containers(login: Login, docker: string): Promise<{ name: string; image: string }[]> {
    const r = await this.ssh.exec(login, [docker, 'ps', '--format', '{{.Names}}\t{{.Image}}'], { timeoutMs: 30 * SECOND });
    if (r.code !== 0) throw new UserError(`Docker antwortet nicht: ${lastLine(r)}`);
    return r.stdout.toString('utf8').split('\n').filter(Boolean).map((l) => {
      const [name = '', image = ''] = l.split('\t');
      return { name, image };
    });
  }
}

/** Why a command failed: WP-CLI's error (explanations may follow it), otherwise the last line. */
export function lastLine(r: RunResult): string {
  if (r.timedOut) return 'keine Antwort innerhalb der Zeit';
  const lines = (r.stderr.trim() || r.stdout.toString('utf8').trim()).split('\n');
  return (lines.find((l) => l.startsWith('Error: ')) ?? lines.at(-1))?.slice(0, 500) || `Exit-Code ${r.code}`;
}
