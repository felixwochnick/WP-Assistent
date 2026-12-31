/**
 * Starts the app (without its window) when the person logs in:
 *   Linux    ~/.config/autostart/wp-assistant.desktop
 *   macOS    ~/Library/LaunchAgents/io.github.felixwochnick.wp-assistant.plist
 *   Windows  a value under "Run" in the registry of the user
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UserError } from './errors.js';
import { writeFileAtomic } from './paths.js';
import { run } from './process.js';

/** What can be done with the entry of one system. */
interface Entry {
  enabled(): Promise<boolean>;
  add(command: readonly string[]): Promise<void>;
  remove(): Promise<void>;
  /** The app was moved: an entry that is there follows. Everything else in it stays. */
  repair(command: readonly string[]): Promise<void>;
}

// ------------------------------------------------------------------------------------------- Linux and macOS: a file

interface Text {
  whole: (command: readonly string[]) => string;
  /** The part that names the command. */
  part: (command: readonly string[]) => string;
  find: RegExp;
  switchedOff: RegExp;
}

class FileEntry implements Entry {
  constructor(private readonly file: string, private readonly text: Text) {}

  async enabled(): Promise<boolean> {
    try {
      return !this.text.switchedOff.test(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return false;
    }
  }

  async add(command: readonly string[]): Promise<void> {
    writeFileAtomic(this.file, this.text.whole(command), 0o644);
  }

  async remove(): Promise<void> {
    fs.rmSync(this.file, { force: true });
  }

  async repair(command: readonly string[]): Promise<void> {
    if (!fs.existsSync(this.file)) return;
    const old = fs.readFileSync(this.file, 'utf8');
    const entry = old.replace(this.text.find, () => this.text.part(command));
    if (entry !== old) writeFileAtomic(this.file, entry, 0o644);
  }
}

/** An argument in the "Exec" line: quoted for the desktop entry specification, "%" doubled. */
function execQuote(arg: string): string {
  const text = arg.replace(/%/g, '%%');
  // The value is read twice: as a string of the file, then as a command line.
  return /^[\w@+=:,./%-]+$/.test(text) ? text : `"${text.replace(/(["`$\\])/g, '\\$1').replace(/\\/g, '\\\\')}"`;
}

const execLine = (command: readonly string[]) => `Exec=${command.map(execQuote).join(' ')}`;

export const DESKTOP_ENTRY: Text = {
  part: execLine,
  find: /^Exec=.*$/m,
  // The settings of the desktop can switch an entry off without deleting it.
  switchedOff: /^(Hidden=true|X-\w+-Autostart-enabled=false)\s*$/m,
  whole: (command) => `[Desktop Entry]
Type=Application
Name=WP-Assistent
Comment=Verbindet KI-Agenten mit deinen WordPress-Seiten
${execLine(command)}
Terminal=false
X-GNOME-Autostart-enabled=true
`,
};

const BUNDLE = 'io.github.felixwochnick.wp-assistant';
const xml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const programArguments = (command: readonly string[]) => `<key>ProgramArguments</key>
\t<array>${command.map((a) => `\n\t\t<string>${xml(a)}</string>`).join('')}
\t</array>`;

/** AbandonProcessGroup: otherwise macOS ends the service together with the app, in the middle of a change to a site. */
export const LAUNCH_AGENT: Text = {
  part: programArguments,
  find: /<key>ProgramArguments<\/key>\s*<array>.*?<\/array>/s,
  switchedOff: /<key>Disabled<\/key>\s*<true\/>/,
  whole: (command) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>Label</key>
\t<string>${BUNDLE}</string>
\t<key>AssociatedBundleIdentifiers</key>
\t<string>${BUNDLE}</string>
\t${programArguments(command)}
\t<key>RunAtLoad</key>
\t<true/>
\t<key>ProcessType</key>
\t<string>Interactive</string>
\t<key>AbandonProcessGroup</key>
\t<true/>
</dict>
</plist>
`,
};

// ------------------------------------------------------------------------------------------------- Windows: a value

const NAME = 'WP-Assistent'; // the uninstaller deletes the value with the name of the product
const CURRENT = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion';
const RUN = `${CURRENT}\\Run`;
/** Here the Task Manager notes what the person has switched off there: the first byte is odd then. */
const APPROVED = `${CURRENT}\\Explorer\\StartupApproved\\Run`;

/** `reg`: runs reg.exe and returns its output, null when it failed. */
export class RegistryEntry implements Entry {
  /** The window asks every few seconds. */
  private known: { until: number; enabled: boolean } | undefined;

  constructor(private readonly reg = runReg) {}

  async enabled(): Promise<boolean> {
    if (this.known && Date.now() < this.known.until) return this.known.enabled;
    const [value, approved] = await Promise.all([this.reg(['query', RUN, '/v', NAME]), this.reg(['query', APPROVED, '/v', NAME])]);
    const first = /REG_BINARY\s+([0-9A-F]{2})/i.exec(approved ?? '')?.[1];
    const enabled = value !== null && !(first && Number.parseInt(first, 16) % 2);
    this.known = { until: Date.now() + 60_000, enabled };
    return enabled;
  }

  async add(command: readonly string[]): Promise<void> {
    await this.write(command);
    await this.reg(['delete', APPROVED, '/v', NAME, '/f']);
  }

  async remove(): Promise<void> {
    this.known = undefined;
    for (const key of [RUN, APPROVED]) await this.reg(['delete', key, '/v', NAME, '/f']);
  }

  async repair(command: readonly string[]): Promise<void> {
    if ((await this.reg(['query', RUN, '/v', NAME])) !== null) await this.write(command);
  }

  private async write([program, ...args]: readonly string[]): Promise<void> {
    this.known = undefined;
    const done = await this.reg(['add', RUN, '/v', NAME, '/t', 'REG_SZ', '/d', [`"${program}"`, ...args].join(' '), '/f']);
    if (done === null) throw new UserError('Windows hat den Eintrag für den Start beim Anmelden nicht angenommen.');
  }
}

async function runReg(args: readonly string[]): Promise<string | null> {
  const r = await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), args, { timeoutMs: 10_000 });
  return r.code === 0 ? r.stdout.toString('latin1') : null;
}

// ------------------------------------------------------------------------------------------------------------------

export function systemEntry(platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): Entry {
  if (platform === 'win32') return new RegistryEntry();
  if (platform === 'darwin') return new FileEntry(path.join(home, 'Library', 'LaunchAgents', `${BUNDLE}.plist`), LAUNCH_AGENT);
  return new FileEntry(path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'autostart', 'wp-assistant.desktop'), DESKTOP_ENTRY);
}

export class Autostart {
  /** `app`: the desktop app; without it (command line) there is nothing to start. */
  constructor(private readonly app: string | undefined, private readonly entry = systemEntry()) {}

  private get command(): string[] {
    return [this.app!, '--background'];
  }

  /** null: not possible here. */
  async enabled(): Promise<boolean | null> {
    return this.app ? this.entry.enabled() : null;
  }

  async set(enabled: boolean): Promise<void> {
    if (!this.app) return;
    if (enabled) await this.entry.add(this.command);
    else await this.entry.remove();
  }

  async repair(): Promise<void> {
    if (this.app) await this.entry.repair(this.command);
  }
}
