#!/usr/bin/env node
/*
 * Builds the local service as one executable for this platform (Node.js single executable application):
 *
 *   node scripts/build-companion.mjs   ->  dist/companion/wp-assistant(.exe), THIRD-PARTY-LICENSES.txt
 *
 * The executable is the Node binary that runs this script plus the bundled program. Therefore only an official
 * Node 24 LTS from nodejs.org will do: distribution builds (Arch, Fedora, Homebrew …) need their system's libraries, and
 * the official Linux builds from Node 25 on need libatomic. On Macs with Intel not 24.24.0: there is no room left in its
 * header for the added part (https://github.com/nodejs/node/issues/68460).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', 'companion');
const exe = path.join(out, process.platform === 'win32' ? 'wp-assistant.exe' : 'wp-assistant');

const major = Number(process.versions.node.split('.')[0]);
const shared = Object.entries(process.config.variables).filter(([k, v]) => k.startsWith('node_shared_') && v === true).map(([k]) => k.slice(12));
if (major !== 24 || shared.length) {
  console.error(`An official Node 24 LTS from nodejs.org is needed. This is Node ${process.versions.node} (${process.execPath})${shared.length ? `, which uses system libraries: ${shared.join(', ')}` : ''}.`);
  process.exit(1);
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

console.log('==> Bundle');
const bundle = path.join(out, 'companion.cjs');
const result = await esbuild.build({
  metafile: true,
  absWorkingDir: root,
  entryPoints: ['scripts/companion-entry.mjs'],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  mainFields: ['module', 'main'], // jsonc-parser: its other variant loads its own files in a way that cannot be bundled
  legalComments: 'none', // the complete license texts are in THIRD-PARTY-LICENSES.txt
  logLevel: 'warning',
});

console.log('==> Licenses');
const packages = new Set();
for (const input of Object.keys(result.metafile.inputs)) {
  const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (m) packages.add(path.resolve(root, m[1]));
}
const notices = [...packages].sort().map((dir) => {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  return `${pkg.name} ${pkg.version} (${pkg.license ?? '?'})\n${'-'.repeat(60)}\n${file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : `License: ${pkg.license}`}\n`;
});
const nodeLicense = ['..', '.'].map((d) => path.join(path.dirname(process.execPath), d, 'LICENSE')).find((f) => fs.existsSync(f)); // Windows: next to node.exe
if (!nodeLicense) throw new Error(`The license of Node.js is not where it belongs, near ${process.execPath}`);
notices.push(`Node.js ${process.version} – contained in the executable\n${'-'.repeat(60)}\n${fs.readFileSync(nodeLicense, 'utf8').trim()}\n`);
fs.writeFileSync(path.join(out, 'THIRD-PARTY-LICENSES.txt'), `WP-Assistent – software of others that it contains\n\n${notices.join('\n')}`);
console.log(`    ${packages.size} npm packages and Node.js`);

console.log('==> Executable');
const blob = path.join(out, 'sea.blob');
const config = path.join(out, 'sea.json');
fs.writeFileSync(config, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false }));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });
fs.copyFileSync(process.execPath, exe);
fs.chmodSync(exe, 0o755);
if (process.platform === 'darwin') execFileSync('codesign', ['--remove-signature', exe], { stdio: 'inherit' });
if (process.platform === 'win32') removeSignature(exe);
execFileSync(
  process.execPath,
  [
    path.join(root, 'node_modules/postject/dist/cli.js'), exe, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
    ...(process.platform === 'darwin' ? ['--macho-segment-name', 'NODE_SEA'] : []),
  ],
  { stdio: 'inherit' },
);
if (process.platform === 'darwin') execFileSync('codesign', ['--sign', '-', '--force', exe], { stdio: 'inherit' });
for (const f of [blob, config, bundle]) fs.rmSync(f);

// A program that does not start must never be published.
const version = execFileSync(exe, ['version'], { encoding: 'utf8' }).trim();
const expected = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (version !== expected) throw new Error(`The program says version ${version}, package.json says ${expected}`);
console.log(`    ${path.relative(root, exe)} ${version} (${(fs.statSync(exe).size / 1048576).toFixed(0)} MB)`);

/** Windows: takes away the signature of Node.js, which is no longer right for the changed file. It lies at the end of it. */
function removeSignature(file) {
  const bytes = fs.readFileSync(file);
  const optional = bytes.readUInt32LE(0x3c) + 24; // after "PE\0\0" and the file header
  if (bytes.readUInt16LE(optional) !== 0x20b) throw new Error(`${file} is not a 64-bit program`);
  const entry = optional + 112 + 4 * 8; // the fifth of the data directories
  const [start, size] = [bytes.readUInt32LE(entry), bytes.readUInt32LE(entry + 4)];
  if (!size) return;
  if (start + size !== bytes.length) throw new Error(`The signature of ${file} does not lie at its end`);
  bytes.fill(0, entry, entry + 8);
  fs.writeFileSync(file, bytes.subarray(0, start));
}
