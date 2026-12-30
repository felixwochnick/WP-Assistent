/** Starts the app (without its window) when the person logs in: ~/.config/autostart/wp-assistant.desktop */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeFileAtomic } from './paths.js';

export function autostartFile(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'autostart', 'wp-assistant.desktop');
}

/** An argument in the "Exec" line: quoted for the desktop entry specification, "%" doubled. */
function execQuote(arg: string): string {
  const text = arg.replace(/%/g, '%%');
  // The value is read twice: as a string of the file, then as a command line.
  return /^[\w@+=:,./%-]+$/.test(text) ? text : `"${text.replace(/(["`$\\])/g, '\\$1').replace(/\\/g, '\\\\')}"`;
}

const execLine = (command: readonly string[]) => `Exec=${command.map(execQuote).join(' ')}`;
const SWITCHED_OFF = /^(Hidden=true|X-\w+-Autostart-enabled=false)\s*$/m;

export function autostartEntry(command: readonly string[]): string {
  return `[Desktop Entry]
Type=Application
Name=WP-Assistent
Comment=Verbindet KI-Agenten mit deinen WordPress-Seiten
${execLine(command)}
Terminal=false
X-GNOME-Autostart-enabled=true
`;
}

export class Autostart {
  /** `app`: the desktop app; without it (command line) there is nothing to start. */
  constructor(private readonly app: string | undefined, private readonly file = autostartFile(), private readonly platform = process.platform) {}

  /** null: not possible here. The settings of the desktop can switch an entry off without deleting it. */
  enabled(): boolean | null {
    if (!this.app || this.platform !== 'linux') return null;
    try {
      return !SWITCHED_OFF.test(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return false;
    }
  }

  set(enabled: boolean): void {
    if (this.enabled() === null) return;
    if (enabled) writeFileAtomic(this.file, autostartEntry([this.app!, '--background']), 0o644);
    else fs.rmSync(this.file, { force: true });
  }

  /** The app was moved (e.g. a newer AppImage with another name): the entry follows. Everything else in it stays. */
  repair(): void {
    if (this.enabled() === null || !fs.existsSync(this.file)) return;
    const old = fs.readFileSync(this.file, 'utf8');
    const entry = old.replace(/^Exec=.*$/m, () => execLine([this.app!, '--background']));
    if (entry !== old) writeFileAtomic(this.file, entry, 0o644);
  }
}
