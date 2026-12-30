#!/usr/bin/env node
/*
 * A throwaway WordPress with SSH in Docker.
 *
 *   node dev/wordpress/instance.mjs up      start, install WordPress, print the access data as JSON
 *   node dev/wordpress/instance.mjs down    remove containers, network and access data
 *
 * Password and key are made anew by every `up` and stay in a folder of the system's temporary directory.
 */
import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const dir = path.dirname(fileURLToPath(import.meta.url));
const exec = promisify(execFile);
const state = path.join(os.tmpdir(), `wp-assistant-dev-${process.getuid?.() ?? 0}`);
const ports = {
  http: Number(process.env.WPA_HTTP_PORT || 8089),
  ssh: Number(process.env.WPA_SSH_PORT || 2289),
  host: Number(process.env.WPA_HOST_SSH_PORT || 2290),
};
const WP_PATH = '/var/www/html';
const SITE = 'wp-assistant-dev-site';

const compose = (args, env = {}) =>
  exec('docker', ['compose', '-f', path.join(dir, 'compose.yml'), ...args], {
    env: { ...process.env, WPA_PASSWORD: 'x', WPA_PUBLIC_KEY: 'x', ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
const wp = (...args) => exec('docker', ['exec', '-u', 'www-data', SITE, 'wp', `--path=${WP_PATH}`, ...args]);

async function retry(what, fn, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; ; ) {
    try {
      return await fn();
    } catch (err) {
      if (Date.now() > end) throw new Error(`${what}: ${err.stderr || err.message}`);
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

export async function up() {
  await down();
  fs.mkdirSync(state, { mode: 0o700 });
  const keyFile = path.join(state, 'id_ed25519');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'wp-assistant-dev', '-f', keyFile]);
  const password = `Pw-${crypto.randomBytes(9).toString('base64url')} ä'"\\$x`;
  await compose(['up', '-d', '--build', '--quiet-pull'], {
    WPA_PASSWORD: password,
    WPA_PUBLIC_KEY: fs.readFileSync(`${keyFile}.pub`, 'utf8').trim(),
  });
  const url = `http://localhost:${ports.http}`;
  await retry('WordPress files', () => exec('docker', ['exec', SITE, 'pgrep', '-x', 'apache2']));
  // A real wp-config.php, as at a hosting provider: SSH logins do not see the container's environment.
  await wp('config', 'create', '--dbhost=db', '--dbname=wordpress', '--dbuser=wordpress', '--dbpass=wordpress');
  await retry('WordPress installation', () =>
    wp('core', 'install', `--url=${url}`, '--title=WP-Assistent Test', '--admin_user=admin',
      `--admin_password=${crypto.randomBytes(12).toString('hex')}`, '--admin_email=admin@example.com', '--skip-email'));
  await retry('Website', async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`status ${res.status}`);
  });
  const instance = {
    url,
    wpPath: WP_PATH,
    site: { host: '127.0.0.1', port: ports.ssh, user: 'web', password, keyFile },
    dockerHost: { host: '127.0.0.1', port: ports.host, user: 'admin', keyFile, container: SITE },
  };
  fs.writeFileSync(path.join(state, 'instance.json'), JSON.stringify(instance, null, 2), { mode: 0o600 });
  return instance;
}

export async function down() {
  await compose(['down', '--volumes', '--remove-orphans', '--timeout', '1']);
  fs.rmSync(state, { recursive: true, force: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === 'up') console.log(JSON.stringify(await up(), null, 2));
  else if (command === 'down') await down();
  else {
    console.error('usage: instance.mjs up | down');
    process.exit(2);
  }
}
