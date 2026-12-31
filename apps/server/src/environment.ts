/**
 * Claude Desktop starts mcp-stdio with a handful of variables only (HOME, PATH, USER …). Without the others the keyring and
 * the SSH agent are out of reach, and this program would keep its files in another place than when it is started in a
 * terminal. This puts back what the session of the person has. In Windows nothing is missing.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SYSTEM_FOLDERS } from './agents.js';

/** Taken from the environment of the systemd user session; the desktops put their variables there. */
const FROM_SESSION = ['SSH_AUTH_SOCK', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME'];

export interface Session {
  platform: NodeJS.Platform;
  uid: number;
  /** Folder with one runtime folder per user. */
  runtimeRoot: string;
  /** Prints NAME=value lines. */
  variables: (env: NodeJS.ProcessEnv) => string;
  /** macOS: prints the address of the SSH agent. */
  sshAgent: () => string;
}

const thisSession = (): Session => ({
  platform: process.platform,
  uid: process.getuid?.() ?? -1,
  runtimeRoot: '/run/user',
  variables: (env) => execFileSync('systemctl', ['--user', 'show-environment'], { env, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }),
  sshAgent: () => execFileSync('/bin/launchctl', ['getenv', 'SSH_AUTH_SOCK'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }),
});

/** For the entries in the agents' files: without these variables the program would look for its files in another place there. */
export function locations({ env, platform }: { env: NodeJS.ProcessEnv; platform: NodeJS.Platform }): { env?: Record<string, string> } {
  const set = ['WP_ASSISTANT_HOME', ...(platform === 'linux' ? ['XDG_CONFIG_HOME', 'XDG_DATA_HOME'] : [])].flatMap((n) => (env[n] ? [[n, env[n]] as const] : []));
  return set.length ? { env: Object.fromEntries(set) } : {};
}

/** Adds what is missing; nothing that is set is changed, except that PATH gets longer. */
export function completeEnvironment(env: NodeJS.ProcessEnv, session: Session = thisSession()): void {
  if (session.platform === 'darwin' && env.PATH) {
    // An app that is not started in a terminal lacks the folders of Homebrew: npm programs need its "node", and a
    // ProxyCommand in ~/.ssh/config may be from there.
    const folders = env.PATH.split(':');
    env.PATH = [...folders, ...SYSTEM_FOLDERS.filter((d) => !folders.includes(d))].join(':');
  }
  if (session.platform === 'darwin' && !env.SSH_AUTH_SOCK) {
    try {
      const agent = session.sshAgent().trim();
      if (agent) env.SSH_AUTH_SOCK = agent;
    } catch {
      /* ssh reads the keys itself then */
    }
  }
  if (session.platform !== 'linux') return;
  if (!env.XDG_RUNTIME_DIR) {
    const dir = path.join(session.runtimeRoot, String(session.uid));
    if (fs.statSync(dir, { throwIfNoEntry: false })?.uid === session.uid) env.XDG_RUNTIME_DIR = dir;
  }
  if (!env.XDG_RUNTIME_DIR) return;
  const bus = path.join(env.XDG_RUNTIME_DIR, 'bus');
  if (!env.DBUS_SESSION_BUS_ADDRESS && fs.existsSync(bus)) env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${bus}`;
  if (env.SSH_AUTH_SOCK) return; // started from the desktop or a terminal
  let lines: string[] = [];
  try {
    lines = session.variables(env).split('\n');
  } catch {
    return; // no systemd
  }
  for (const line of lines) {
    const [, name = '', value = ''] = /^([A-Z_]+)=(.*)$/.exec(line) ?? [];
    // systemd writes values with special characters as $'…': none of these variables needs them
    if (FROM_SESSION.includes(name) && value && !value.startsWith('$') && !env[name]) env[name] = value;
  }
}
