#!/usr/bin/env node
/*
 * Builds the desktop app (Tauri and Nuxt UI, apps/desktop/) with the service as its hidden program.
 *
 *   node scripts/build-desktop.mjs                      # service executable, then the packages for this system
 *   node scripts/build-desktop.mjs --stub               # only placeholders for the program and the licenses: enough for
 *                                                       # cargo check, clippy and test
 *   node scripts/build-desktop.mjs --service <file>     # take this executable instead of building one
 *   node scripts/build-desktop.mjs -- --bundles deb     # arguments after -- go to `tauri build`
 *
 * Result: apps/desktop/src-tauri/target/release/bundle/
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { licensesOf } from './licenses.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktop = path.join(root, 'apps', 'desktop');
const tauriDir = path.join(desktop, 'src-tauri');
const argv = process.argv.slice(2);
const split = argv.indexOf('--');
const own = split < 0 ? argv : argv.slice(0, split);
const tauriArgs = split < 0 ? [] : argv.slice(split + 1);
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });

const exe = process.platform === 'win32' ? '.exe' : '';
const target = /^host: (\S+)$/m.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))?.[1];
if (!target) throw new Error('rustc -vV printed no host triple');
const sidecar = path.join(tauriDir, 'binaries', `wp-assistant-${target}${exe}`);
const resources = path.join(tauriDir, 'resources');
fs.mkdirSync(path.dirname(sidecar), { recursive: true });
fs.rmSync(resources, { recursive: true, force: true });
fs.mkdirSync(resources, { recursive: true });
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(resources, 'LICENSE.txt'));

if (own.includes('--stub')) {
  // Tauri checks at compile time that the program and the resources exist.
  if (!fs.existsSync(sidecar)) fs.writeFileSync(sidecar, '#!/bin/sh\necho "placeholder: node scripts/build-desktop.mjs" >&2\nexit 1\n', { mode: 0o755 });
  fs.mkdirSync(path.join(desktop, '.output', 'public'), { recursive: true });
  process.exit(0);
}

const given = own.includes('--service') ? path.resolve(own[own.indexOf('--service') + 1]) : null;
if (!given) run(process.execPath, ['scripts/build-companion.mjs']);
const companion = path.join(root, 'dist', 'companion');
fs.rmSync(sidecar, { force: true });
fs.copyFileSync(given ?? path.join(companion, `wp-assistant${exe}`), sidecar);
fs.chmodSync(sidecar, 0o755);

// The window first: which packages it consists of is only known then (nuxt.config.ts). Icons do not appear there as files.
const nuxt = path.join(desktop, 'node_modules', 'nuxt', 'bin', 'nuxt.mjs');
run(process.execPath, [nuxt, 'generate'], { cwd: desktop });
const files = JSON.parse(fs.readFileSync(path.join(desktop, '.nuxt', 'window-files.json'), 'utf8'));
const icons = fs.realpathSync(path.join(desktop, 'node_modules', '@iconify-json', 'lucide', 'icons.json'));
const ofWindow = licensesOf([...files, icons]);
if (!ofWindow.some((l) => l.includes('SIL OPEN FONT LICENSE'))) throw new Error('The licenses of the window are incomplete.');
console.log(`==> Licenses: ${ofWindow.length} npm packages in the window`);

const ofService = fs.readFileSync(path.join(given ? path.dirname(given) : companion, 'THIRD-PARTY-LICENSES.txt'), 'utf8');
const ofRust = execFileSync(process.execPath, [path.join(root, 'scripts', 'rust-licenses.mjs'), target], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
fs.writeFileSync(path.join(resources, 'THIRD-PARTY-LICENSES.txt'), [ofService, ofWindow.join('\n'), ofRust].join(`\n\n${'='.repeat(60)}\n`));

// linuxdeploy strips programs in an AppImage, which destroys the service (a Node.js executable with data attached).
const tauri = path.join(desktop, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
run(process.execPath, [tauri, 'build', '--config', '{"build":{"beforeBuildCommand":""}}', ...tauriArgs], { cwd: desktop, env: { ...process.env, NO_STRIP: '1' } });
console.log(`==> ${path.relative(root, path.join(tauriDir, 'target', 'release', 'bundle'))}`);
