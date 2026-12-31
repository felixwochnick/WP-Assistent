#!/usr/bin/env node
/*
 * The throwaway WordPress on the macOS and Windows machines of GitHub, which cannot run instance.mjs as it is. Only for
 * machines that are thrown away afterwards: it installs programs, adds a user and starts servers, and never cleans up.
 *
 *   Windows  instance.mjs in a Linux of its own (WSL). Its ports are reachable from Windows.
 *   macOS    WordPress with ready-made PHP and MySQL, the SSH server of macOS. There is no Docker, so no `dockerHost`.
 *
 *   node dev/wordpress/runner.mjs up                 start it and print the access data as JSON
 *   node dev/wordpress/runner.mjs exec <command …>   Windows: run something in the WordPress container
 */
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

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
    # The mirror next to the machines of GitHub: from the usual one this can take ten minutes. The machine is thrown away, so nothing has to be safe on its disk.
    sed -i -E 's#http://(archive|security)\\.ubuntu\\.com#http://azure.archive.ubuntu.com#' /etc/apt/sources.list.d/ubuntu.sources
    echo force-unsafe-io > /etc/dpkg/dpkg.cfg.d/ci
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

/** Not from Homebrew, which has nothing ready-made for Macs with Intel any more. */
const PROGRAMS = {
  mysql: {
    arm64: ['https://cdn.mysql.com/archives/mysql-8.4/mysql-8.4.8-macos15-arm64.tar.gz', '76e4f531afd972a14fcd31a25fa6d6befa57e1ad17b9dbc710fc66da8cfa48f9'],
    x64: ['https://cdn.mysql.com/archives/mysql-8.4/mysql-8.4.8-macos15-x86_64.tar.gz', '29ddf2312e41cf8d3cbd39ca1fc2454b2722f217e09dfa7c562cebcd7f181768'],
  },
  php: {
    arm64: ['https://dl.static-php.dev/static-php-cli/bulk/php-8.4.23-cli-macos-aarch64.tar.gz', '4a5dca6df0211f7fb21425cf1c867968b2dfb7c079f98cf37770c5728e0bf709'],
    x64: ['https://dl.static-php.dev/static-php-cli/bulk/php-8.4.23-cli-macos-x86_64.tar.gz', 'be88a71134d43e8800946f8372da931ee1796c400a1fb4cf2afd718644251ffc'],
  },
  wp: ['https://github.com/wp-cli/wp-cli/releases/download/v3.0.1/wp-cli-3.0.1.phar', '9fa301a5a49818abc77f5a0c70656978487cefc53150c1abc3ac2562d733a161'],
};

async function download([url, sha256], to) {
  await promisify(execFile)('curl', ['-fsSL', '--retry', '3', '-o', to, url]);
  if (crypto.createHash('sha256').update(fs.readFileSync(to)).digest('hex') !== sha256) throw new Error(`${url} is not the file it was`);
  return to;
}

const PORTS = { http: 8089, ssh: 2289, kbd: 2291, db: 33306 };

async function mac() {
  const sudo = (...args) => execFileSync('sudo', args, { stdio: ['ignore', 'ignore', 'inherit'] });
  const background = (command, args) => spawn(command, args, { detached: true, stdio: 'ignore' }).unref();
  log('programs');
  const bin = path.join(state, 'bin'); // php and wp
  const mysql = path.join(state, 'mysql');
  for (const dir of [bin, mysql]) fs.mkdirSync(dir);
  await Promise.all([
    download(PROGRAMS.mysql[process.arch], `${mysql}.tar.gz`).then((f) => execFileSync('tar', ['-xzf', f, '-C', mysql, '--strip-components', '1', '*/bin/mysql', '*/bin/mysqld', '*/bin/mysqldump', '*/bin/*.dylib', '*/lib', '*/share'])),
    download(PROGRAMS.php[process.arch], path.join(state, 'php.tar.gz')).then((f) => execFileSync('tar', ['-xzf', f, '-C', bin])),
    download(PROGRAMS.wp, path.join(bin, 'wp')).then((f) => fs.chmodSync(f, 0o755)),
  ]);
  const PATH = `${bin}:${mysql}/bin:/usr/bin:/bin:/usr/sbin:/sbin`;

  log('database');
  const db = path.join(state, 'db');
  const socket = path.join(state, 'db.sock');
  const mysqld = path.join(mysql, 'bin', 'mysqld');
  const options = ['--no-defaults', `--basedir=${mysql}`, `--datadir=${db}`, `--log-error=${path.join(state, 'db.log')}`];
  execFileSync(mysqld, [...options, '--initialize-insecure'], { stdio: ['ignore', 'ignore', 'inherit'] });
  background(mysqld, [...options, `--socket=${socket}`, `--port=${PORTS.db}`, '--bind-address=127.0.0.1', '--mysqlx=OFF', '--skip-name-resolve']);
  const sql = "CREATE DATABASE wordpress; CREATE USER wordpress@'127.0.0.1' IDENTIFIED BY 'wordpress'; GRANT ALL ON wordpress.* TO wordpress@'127.0.0.1'";
  await retry('database', () => execFileSync(path.join(mysql, 'bin', 'mysql'), ['--no-defaults', `--socket=${socket}`, '-u', 'root', '-e', sql], { stdio: 'pipe' }));

  log('user and SSH server');
  const password = `Pw-${crypto.randomBytes(9).toString('base64url')} ä'"\\$x`;
  const home = '/Users/web';
  sudo('sysadminctl', '-addUser', 'web', '-password', password, '-home', home, '-shell', '/bin/zsh');
  sudo('createhomedir', '-c', '-u', 'web');
  sudo('dseditgroup', '-o', 'edit', '-a', 'web', '-t', 'user', 'com.apple.access_ssh'); // nobody else gets in
  const keyFile = path.join(state, 'id_ed25519');
  for (const name of [keyFile, path.join(state, 'host')]) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', name]);
  sudo('install', '-d', '-m', '700', '-o', 'web', '-g', 'staff', `${home}/.ssh`);
  sudo('install', '-m', '600', '-o', 'web', '-g', 'staff', `${keyFile}.pub`, `${home}/.ssh/authorized_keys`);
  // One way to ask for the password each: after a refused password, the sshd of macOS never answers the second way.
  for (const [port, plain, kbd] of [[PORTS.ssh, 'yes', 'no'], [PORTS.kbd, 'no', 'yes']]) {
    const config = path.join(state, `sshd-${port}`);
    // As in site/start.sh. On most servers wp and php are found without a login shell, here only with this PATH.
    fs.writeFileSync(config, [`Port ${port}`, 'ListenAddress 127.0.0.1', `HostKey ${path.join(state, 'host')}`, 'PidFile none', 'UsePAM yes', `KbdInteractiveAuthentication ${kbd}`, `PasswordAuthentication ${plain}`,
      'PerSourcePenalties no', 'AllowUsers web', 'MaxStartups 100', `SetEnv PATH=${PATH}`, ''].join('\n'));
    sudo('/usr/sbin/sshd', '-f', config, '-E', `/var/log/sshd-${port}.log`);
  }

  log('WordPress');
  const wpPath = `${home}/www`;
  const url = `http://localhost:${PORTS.http}`;
  const asWeb = (...args) => ['-u', 'web', '-H', 'env', `PATH=${PATH}`, ...args];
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
