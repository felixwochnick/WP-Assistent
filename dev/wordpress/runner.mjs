#!/usr/bin/env node
/*
 * The throwaway WordPress on the macOS and Windows machines of GitHub, which cannot run instance.mjs as it is. Only for
 * machines that are thrown away afterwards: it installs programs, adds a user and starts servers, and never cleans up.
 *
 *   Windows  instance.mjs in a Linux of its own (WSL). Its ports are reachable from Windows.
 *   macOS    WordPress, PHP and MariaDB from Homebrew, the SSH server of macOS. There is no Docker, so no `dockerHost`.
 *
 *   node dev/wordpress/runner.mjs up                 start it and print the access data as JSON
 *   node dev/wordpress/runner.mjs exec <command …>   Windows: run something in the WordPress container
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.env.CI) throw new Error('runner.mjs changes the machine for good and is only for CI. Here: node dev/wordpress/instance.mjs up');

const self = fileURLToPath(import.meta.url);
const WINDOWS = process.platform === 'win32';
const state = WINDOWS ? path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'wordpress') : '/tmp/wordpress-ci'; // short: a socket lies in it
const file = path.join(state, 'instance.json');
const log = (text) => process.stderr.write(`${new Date().toISOString().slice(11, 19)} ${text}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function retry(what, fn, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; ; await sleep(300)) {
    try {
      return await fn();
    } catch (err) {
      if (Date.now() > end) throw new Error(`${what}: ${err.stderr || err.message}`);
    }
  }
}

const answers = (url) =>
  retry('website', async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`status ${res.status}`);
  });

// ---------------------------------------------------------------------------------------------------------- Windows

const LINUX = 'Ubuntu-24.04';
const SITE = 'wp-assistant-dev-site';
const NODE = 'v24.23.0';

/** Runs a script as root. It travels as base64: wsl.exe treats quotes and dollar signs in its own way. */
const linux = (script, opts = {}) =>
  execFileSync('wsl.exe', ['-d', LINUX, '-u', 'root', '--exec', 'sh', '-c', `echo ${Buffer.from(script).toString('base64')} | base64 -d | sh`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
const quote = (args) => args.map((a) => `'${a.replaceAll("'", `'\\''`)}'`).join(' ');

async function windows() {
  log('Linux');
  execFileSync('wsl.exe', ['--install', '-d', LINUX, '--web-download', '--no-launch'], { stdio: ['ignore', 'inherit', 'inherit'] });
  // It would be switched off as soon as nothing from Windows uses it.
  spawn('wsl.exe', ['-d', LINUX, '-u', 'root', '--exec', 'sleep', 'infinity'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  log('Docker');
  linux(`set -e
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq --no-install-recommends docker.io docker-compose-v2 docker-buildx openssh-client curl xz-utils >/dev/null
    curl -fsSL https://nodejs.org/dist/${NODE}/node-${NODE}-linux-x64.tar.xz | tar -xJ -C /usr/local --strip-components=1
    docker version >/dev/null 2>&1 || (nohup dockerd >/var/log/dockerd.log 2>&1 &)
    for i in $(seq 60); do docker version >/dev/null 2>&1 && exit; sleep 0.5; done
    tail -n 30 /var/log/dockerd.log >&2; exit 1`, { stdio: ['ignore', 'pipe', 'inherit'] });
  log('WordPress');
  const instance = JSON.parse(linux('node dev/wordpress/instance.mjs up', { cwd: path.resolve(path.dirname(self), '../..'), stdio: ['ignore', 'pipe', 'inherit'] }));
  // ssh refuses a key that others may read.
  const keyFile = path.join(state, 'id_ed25519');
  fs.writeFileSync(keyFile, linux(`cat ${instance.site.keyFile}`));
  execFileSync('icacls.exe', [keyFile, '/inheritance:r', '/grant:r', `${os.userInfo().username}:F`], { stdio: 'ignore' });
  instance.site.keyFile = instance.dockerHost.keyFile = keyFile;
  return { ...instance, exec: [process.execPath, self, 'exec'] };
}

// ------------------------------------------------------------------------------------------------------------ macOS

const PORTS = { http: 8089, ssh: 2289, kbd: 2291, db: 33306 };

async function mac() {
  const sudo = (...args) => execFileSync('sudo', args, { stdio: ['ignore', 'ignore', 'inherit'] });
  const background = (command, args) => spawn(command, args, { detached: true, stdio: 'ignore' }).unref();
  log('Homebrew');
  execFileSync('brew', ['install', '--quiet', 'mariadb', 'wp-cli'], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, HOMEBREW_NO_AUTO_UPDATE: '1', HOMEBREW_NO_INSTALL_CLEANUP: '1', HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK: '1' } });
  const bin = path.join(execFileSync('brew', ['--prefix'], { encoding: 'utf8' }).trim(), 'bin');

  log('database');
  const db = path.join(state, 'db');
  const socket = path.join(state, 'db.sock');
  execFileSync(path.join(bin, 'mariadb-install-db'), ['--no-defaults', `--datadir=${db}`, '--auth-root-authentication-method=normal', '--skip-test-db'], { stdio: ['ignore', 'ignore', 'inherit'] });
  background(path.join(bin, 'mariadbd'), ['--no-defaults', `--datadir=${db}`, `--socket=${socket}`, `--port=${PORTS.db}`, '--bind-address=127.0.0.1', '--skip-name-resolve']);
  const sql = "CREATE DATABASE wordpress; CREATE USER wordpress@'127.0.0.1' IDENTIFIED BY 'wordpress'; GRANT ALL ON wordpress.* TO wordpress@'127.0.0.1'";
  await retry('database', () => execFileSync(path.join(bin, 'mariadb'), ['--no-defaults', `--socket=${socket}`, '-u', 'root', '-e', sql], { stdio: 'pipe' }));

  log('user and SSH server');
  const password = `Pw-${crypto.randomBytes(9).toString('base64url')} ä'"\\$x`;
  const home = '/Users/web';
  sudo('sysadminctl', '-addUser', 'web', '-password', password, '-home', home, '-shell', '/bin/zsh');
  sudo('createhomedir', '-c', '-u', 'web');
  const keyFile = path.join(state, 'id_ed25519');
  for (const name of [keyFile, path.join(state, 'host')]) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', name]);
  sudo('install', '-d', '-m', '700', '-o', 'web', '-g', 'staff', `${home}/.ssh`);
  sudo('install', '-m', '600', '-o', 'web', '-g', 'staff', `${keyFile}.pub`, `${home}/.ssh/authorized_keys`);
  for (const [port, plain] of [[PORTS.ssh, 'yes'], [PORTS.kbd, 'no']]) {
    const config = path.join(state, `sshd-${port}`);
    // As in site/start.sh. On most servers wp and php are found without a login shell, here only with this PATH.
    fs.writeFileSync(config, [`Port ${port}`, 'ListenAddress 127.0.0.1', `HostKey ${path.join(state, 'host')}`, 'PidFile none', 'UsePAM yes', 'KbdInteractiveAuthentication yes', `PasswordAuthentication ${plain}`,
      'PerSourcePenalties no', 'AllowUsers web', 'MaxStartups 100', `SetEnv PATH=${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, ''].join('\n'));
    sudo('/usr/sbin/sshd', '-f', config, '-E', `/var/log/sshd-${port}.log`);
  }

  log('WordPress');
  const wpPath = `${home}/www`;
  const url = `http://localhost:${PORTS.http}`;
  const asWeb = (...args) => ['-u', 'web', '-H', 'env', `PATH=${bin}:/usr/bin:/bin`, ...args];
  const wp = (...args) => sudo(...asWeb('wp', `--path=${wpPath}`, ...args));
  wp('core', 'download');
  wp('config', 'create', `--dbhost=127.0.0.1:${PORTS.db}`, '--dbname=wordpress', '--dbuser=wordpress', '--dbpass=wordpress');
  wp('core', 'install', `--url=${url}`, '--title=WP-Assistent Test', '--admin_user=admin', `--admin_password=${crypto.randomBytes(12).toString('hex')}`, '--admin_email=admin@example.com', '--skip-email');
  background('sudo', asWeb('PHP_CLI_SERVER_WORKERS=4', 'php', '-S', `127.0.0.1:${PORTS.http}`, '-t', wpPath));
  return {
    url, wpPath, exec: ['sudo'],
    site: { host: '127.0.0.1', port: PORTS.ssh, kbdPort: PORTS.kbd, user: 'web', owner: 'web', wp: path.join(bin, 'wp'), password, keyFile },
  };
}

// ------------------------------------------------------------------------------------------------------------------

export async function up() {
  fs.mkdirSync(state, { mode: 0o700 });
  if (!WINDOWS) fs.chmodSync(state, 0o755); // sshd reads its host key, the database its folder
  const instance = WINDOWS ? await windows() : await mac();
  await answers(instance.url);
  fs.writeFileSync(file, JSON.stringify(instance, null, 2), { mode: 0o600 });
  log('ready');
  return instance;
}

export async function running() {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

export async function down() {} // the machine is thrown away

if (process.argv[1] === self) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'up') console.log(JSON.stringify(await up(), null, 2));
  else if (command === 'exec' && WINDOWS) {
    const script = Buffer.from(quote(['docker', 'exec', SITE, ...args])).toString('base64');
    process.exit(spawnSync('wsl.exe', ['-d', LINUX, '-u', 'root', '--exec', 'sh', '-c', `echo ${script} | base64 -d | sh`], { stdio: 'inherit' }).status ?? 1);
  } else process.exit(2);
}
