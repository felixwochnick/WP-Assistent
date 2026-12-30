import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkArgs, maskSecrets } from '../src/policy.js';

const refused = (args: string[], mode: 'read' | 'write', why: RegExp) => assert.throws(() => checkArgs(args, mode), why, `${mode}: ${args.join(' ')}`);

test('options that lead to another site are refused everywhere', () => {
  for (const name of ['ssh', 'ssh-args', 'http', 'path', 'url', 'blog', 'alias']) {
    for (const option of [`--${name}`, `--${name}=x`, `--no-${name}`, `--${name}\n`]) {
      for (const mode of ['read', 'write'] as const) {
        refused([option, 'plugin', 'list'], mode, /not allowed/);
        refused(['plugin', 'list', option], mode, /not allowed/);
      }
      refused(['plugin', 'list', '--', option], 'write', /not allowed/);
    }
  }
});

test('aliases are refused as the first argument', () => {
  refused(['@all', 'plugin', 'list'], 'read', /alias/);
  refused(['--quiet', '@prod', 'plugin', 'list'], 'write', /alias/);
  checkArgs(['user', 'create', 'eva', '@home'], 'write');
});

test('reading allows only the listed commands', () => {
  for (const args of [
    ['plugin', 'list', '--format=json'], ['option', 'get', 'blogname'], ['post', 'meta', 'get', '1', 'k'], ['--skip-plugins', 'theme', 'list'],
    ['core', 'version'], ['help', 'post', 'create'], ['menu', 'item', 'list', 'main'], ['post', 'list', '--post_type=page', '--fields=ID,post_title'],
  ]) checkArgs(args, 'read');
  for (const args of [
    ['plugin', 'install', 'x'], ['config', 'get'], ['eval', 'echo 1;'], ['db', 'query', 'SELECT 1'], ['option'], ['post', 'meta', 'update', '1', 'a', 'b'],
    ['Plugin', 'list'], ['plugin list'], ['db', 'export'], ['cli', 'update'],
  ]) refused(args, 'read', /wp_write/);
});

test('reading refuses options that run code or change how arguments are read', () => {
  for (const option of ['--exec=echo 1;', '--exec', '--require=x.php', '--prompt', '--prompt=name', '--']) {
    refused(['plugin', 'list', option], 'read', /not allowed/);
    refused([option, 'plugin', 'list'], 'read', /not allowed/);
  }
  refused(['user', 'list', '--fields=user_login,user_pass'], 'read', /password/);
});

test('writing allows everything else, but needs a command', () => {
  checkArgs(['eval', 'echo 1;'], 'write');
  checkArgs(['plugin', 'install', 'hello-dolly', '--activate'], 'write');
  refused([], 'write', /command/);
  refused(['--quiet'], 'write', /command/);
  refused(['post', 'create', `--post_content=${'x'.repeat(120_000)}`], 'write', /stdin/);
});

test('secrets do not reach the log', () => {
  assert.deepEqual(maskSecrets(['user', 'create', 'eva', '--user_pass=geheim', '--role=editor']), ['user', 'create', 'eva', '--user_pass=***', '--role=editor']);
  assert.deepEqual(maskSecrets(['option', 'update', 'stripe_secret_key', 'sk_live_1']), ['option', 'update', 'stripe_secret_key', '***']);
  assert.deepEqual(maskSecrets(['option', 'patch', 'update', 'smtp', 'password', 'geheim']), ['option', 'patch', 'update', 'smtp', 'password', '***']);
  assert.deepEqual(maskSecrets(['config', 'set', 'DB_PASSWORD', 'geheim', '--raw']), ['config', 'set', 'DB_PASSWORD', '***', '--raw']);
  assert.deepEqual(maskSecrets(['option', 'update', 'blogname', 'Mein Blog']), ['option', 'update', 'blogname', 'Mein Blog']);
});
