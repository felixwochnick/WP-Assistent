import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { quote } from '../src/quote.js';
import { tempDir } from './helpers.js';

export const NASTY = [
  "a'b", '\\', "'\\'; touch pwned; '", "'; touch pwned; '", '$HOME', '$(touch pwned)', '`touch pwned`', '"', 'a\nb', 'ü – „x“', '', '-n', '*', '~',
  '!!', '{a,b}', '(x)', '\\n', "a\\'b", '%s', '&& touch pwned', '| touch pwned', '> pwned', '#x', 'a b', '\t', "\\'", "''", '\\\\', '=ls', '=nichtda', '%self', '%1', '--a==ls',
];

for (const shell of ['sh', 'bash', 'zsh', 'fish']) {
  // The shells of the servers, which are Unix systems. What Windows calls "bash" changes paths on its way to a program.
  const missing = process.platform === 'win32' ? 'not in Windows' : spawnSync(shell, ['-c', 'true']).error ? `${shell} is not installed` : false;
  test(`arguments arrive unchanged through ${shell}`, { skip: missing }, (t) => {
    const cwd = tempDir(t);
    const script = path.join(cwd, 'args.cjs');
    fs.writeFileSync(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))');
    const out = execFileSync(shell, ['-c', quote([process.execPath, script, ...NASTY])], { cwd, encoding: 'utf8' });
    assert.deepEqual(JSON.parse(out), NASTY);
    assert.deepEqual(fs.readdirSync(cwd), ['args.cjs']);
  });
}

test('a NUL character is refused', () => {
  assert.throws(() => quote(['wp', 'a\0b']), /NUL/);
});
