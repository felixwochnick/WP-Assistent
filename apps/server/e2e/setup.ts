/** Shared by the end-to-end tests: access data of the test WordPress and an assistant with an own configuration. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Assistant, type AssistantOptions } from '../src/assistant.js';
import { newSite, type Site } from '../src/config.js';
import { systemKeyring } from '../src/keyring.js';
import { tryLock } from '../src/lock.js';
import { createFolders, resolvePaths, type Paths } from '../src/paths.js';
import { removeDir } from '../test/helpers.js';

interface Access { host: string; port: number; user: string; keyFile: string }
export interface Instance {
  url: string;
  wpPath: string;
  /** Runs something next to WordPress, past the program under test. */
  exec: string[];
  /**
   * kbdPort: here the server words the password question itself (keyboard-interactive). owner: the name that the system gives
   * the user. wp: the program.
   */
  site: Access & { kbdPort: number; password: string; owner: string; wp: string };
  /** Not on every machine, see dev/wordpress/runner.mjs. */
  dockerHost?: Access & { container: string };
}
if (!process.env.WPA_INSTANCE) throw new Error('start the tests with: pnpm test:e2e');
export const instance = JSON.parse(process.env.WPA_INSTANCE) as Instance;
export const noDocker = instance.dockerHost ? false : 'no Docker on this machine';

/** The program as it is started from outside: the script, or the built executable (WPA_PROGRAM). */
export const program: string[] = process.env.WPA_PROGRAM
  ? [process.env.WPA_PROGRAM]
  : [process.execPath, fileURLToPath(new URL('../src/cli.js', import.meta.url))];

export const keyring = systemKeyring();

export interface Setup {
  home: string;
  paths: Paths;
  assistant: Assistant;
  add(site: Site): Promise<Site>;
}

export function setup(t: TestContext, opts: Partial<AssistantOptions> = {}): Setup {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'h-'));
  const paths = createFolders(resolvePaths({ WP_ASSISTANT_HOME: home }));
  const assistant = new Assistant({ paths, askpass: [...program, 'askpass'], ...opts });
  t.after(async () => {
    for (const s of assistant.config.read().sites) await assistant.ssh.close(s);
    removeDir(home);
  });
  return {
    home,
    paths,
    assistant,
    add: async (site) => {
      await assistant.ssh.trust(await assistant.ssh.scanHostKey(site));
      assistant.config.update((c) => c.sites.push(site));
      return site;
    },
  };
}

const wp = { path: instance.wpPath, command: ['wp'] };

export const keySite = (id: string, kind: Site['kind'] = 'test'): Site => {
  const { host, port, user, keyFile } = instance.site;
  return newSite({ id, name: id, kind, ssh: { host, port, user, auth: 'key', identityFile: keyFile }, wp });
};

export const passwordSite = (id: string, kind: Site['kind'] = 'test'): Site => {
  const { host, port, user } = instance.site;
  return newSite({ id, name: id, kind, ssh: { host, port, user, auth: 'password' }, wp });
};

export const dockerSite = (id: string, kind: Site['kind'] = 'test'): Site => {
  const { host, port, user, keyFile, container } = instance.dockerHost!;
  return newSite({
    id, name: id, kind, wp, ssh: { host, port, user, auth: 'key', identityFile: keyFile },
    docker: { command: '/opt/homebrew/bin/docker', container, user: 'www-data' },
  });
};

/**
 * WordPress keeps the names of all active plugins in one option, and of two activations at the same moment one gets lost.
 * The program works on a site step by step; here several test files have the same WordPress as their site.
 */
export async function activating<T>(change: () => Promise<T>): Promise<T> {
  for (;;) {
    const release = tryLock(path.join(process.env.WPA_SESSION!, 'plugins.lock'));
    if (!release) await new Promise((r) => setTimeout(r, 50));
    else {
      try {
        return await change();
      } finally {
        release();
      }
    }
  }
}

export const nextToWordPress = (...args: string[]): string => execFileSync(instance.exec[0]!, [...instance.exec.slice(1), ...args], { encoding: 'utf8' });
