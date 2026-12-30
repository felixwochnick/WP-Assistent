#!/usr/bin/env node
/*
 * End-to-end tests against a real WordPress over real SSH.
 *
 *   node dev/wordpress/e2e.mjs [--keep] [--fresh] [name …]
 *
 * A running instance is used again, otherwise one is started and removed at the end (--keep: it stays, --fresh: always a
 * new one). Names choose test files, e.g. "ssh media". The tests run with their own D-Bus session, keyring and home folder.
 * Files run at the same time; those named "alone-…" put the database back and therefore run after the others, one by one.
 * The tests in apps/desktop/e2e run only when they are named: "window" needs a browser and the built window (pnpm
 * build:window), "packaged" the installed app and a screen (dev/desktop/test.sh).
 * WPA_INSTANCE (JSON) is a WordPress that somebody else has started: then no Docker is needed here.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { down, running, up } from './instance.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(dir, '../../apps/server');
const args = process.argv.slice(2);
const names = args.filter((a) => !a.startsWith('--'));
const desktop = path.resolve(dir, '../../apps/desktop/e2e');
const given = process.env.WPA_INSTANCE ? JSON.parse(process.env.WPA_INSTANCE) : null;
const chosen = (file) => names.some((n) => path.basename(file).replace(/^alone-/, '').startsWith(n));

for (const tool of [...(given ? [] : ['docker']), 'ssh', 'ssh-keygen', 'secret-tool', 'gnome-keyring-daemon', 'dbus-run-session', 'openssl']) {
  if (spawnSync('sh', ['-c', `command -v ${tool}`]).status !== 0) {
    console.error(`${tool} is missing (Debian/Ubuntu: openssh-client libsecret-tools gnome-keyring dbus openssl)`);
    process.exit(2);
  }
}

const old = given ?? (args.includes('--fresh') ? null : await running());
if (!old) console.log('starting WordPress …');
const instance = old ?? (await up());

// Short path: Unix sockets allow about 100 characters.
const session = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wpa-')));
let status = 1;
try {
  for (const d of ['home', 'run', 'data']) fs.mkdirSync(path.join(session, d), { mode: 0o700 });
  execFileSync(process.execPath, [path.join(server, 'node_modules/typescript/bin/tsc'), '-p', server], { stdio: 'inherit' });
  const all = fs.readdirSync(path.join(server, 'build/e2e')).filter((f) => f.endsWith('.e2e.js') && fs.existsSync(path.join(server, 'e2e', f.replace(/js$/, 'ts'))));
  const files = all.map((f) => path.join(server, 'build/e2e', f)).filter((f) => !names.length || chosen(f));
  files.push(...fs.readdirSync(desktop).filter((f) => f.endsWith('.e2e.mjs') && chosen(f)).map((f) => path.join(desktop, f)));
  // The bus lies where the one of a person lies. It starts nothing by itself: only the test keyring is on it.
  const bus = path.join(session, 'bus.conf');
  fs.writeFileSync(bus, `<busconfig><type>session</type><listen>unix:path=${session}/run/bus</listen><policy context="default">
    <allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>`);
  const env = {
    PATH: process.env.PATH, LANG: process.env.LANG ?? 'C.UTF-8', HOME: path.join(session, 'home'), XDG_RUNTIME_DIR: path.join(session, 'run'),
    XDG_DATA_HOME: path.join(session, 'data'), TMPDIR: session, WPA_SESSION: session, WPA_INSTANCE: JSON.stringify(instance),
    ...Object.fromEntries(['WPA_PROGRAM', 'CHROMIUM', 'DISPLAY', 'XAUTHORITY', 'WPA_APPIMAGE', 'WPA_SHOTS'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
  };
  const alone = (f) => path.basename(f).startsWith('alone-');
  const groups = [files.filter((f) => !alone(f)), files.filter(alone)].filter((g) => g.length);
  const codes = groups.map((g) => spawnSync('dbus-run-session', ['--config-file', bus, '--', path.join(dir, 'session.sh'), process.execPath, '--test', '--test-timeout=120000', ...(g.every(alone) ? ['--test-concurrency=1'] : []), ...g], { env, stdio: 'inherit' }).status);
  status = codes.length && codes.every((c) => c === 0) ? 0 : 1;
} finally {
  fs.rmSync(session, { recursive: true, force: true });
  if (!old && !args.includes('--keep')) await down();
}
process.exit(status);
