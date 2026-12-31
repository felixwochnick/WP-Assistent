import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkArgs, maskSecrets, tooLong } from '../src/policy.js';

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
    ['Plugin', 'list'], ['plugin list'], ['db', 'export'], ['db', 'search', 'x'], ['cli', 'update'],
  ]) refused(args, 'read', /wp_write/);
});

test('reading refuses options that run code or change how arguments are read', () => {
  for (const option of ['--exec=echo 1;', '--exec', '--require=x.php', '--prompt', '--prompt=name', '--']) {
    refused(['plugin', 'list', option], 'read', /not allowed/);
    refused([option, 'plugin', 'list'], 'read', /not allowed/);
  }
});

test('reading shows no password hashes, sessions or application passwords', () => {
  for (const args of [
    ['user', 'list', '--fields=user_login,user_pass'], ['user', 'list', '--fields=login, pass'], ['user', 'get', '1', '--field=pass'], ['user', 'get', '1', '--field=user_activation_key'],
    ['user', 'get', '1', '--fields=data'], ['user', 'get', '1', '--field'],
  ]) refused(args, 'read', /does not show/);
  for (const args of [['user', 'meta', 'list', '1'], ['user', 'meta', 'list', '1', '--fields=meta_value']]) refused(args, 'read', /Name the values/);
  for (const args of [['user', 'meta', 'list', '1', '--keys=nickname,session_tokens'], ['user', 'meta', 'get', '1', '_application_passwords'], ['user', 'meta', 'get', '1', 'session_tokens']]) refused(args, 'read', /passwords, keys or sessions/);
  for (const args of [
    ['user', 'list'], ['user', 'list', '--role=editor', '--fields=ID,user_login,display_name,user_email,roles'], ['user', 'get', 'eva', '--field=email'], ['user', 'meta', 'get', '1', 'nickname'],
    ['user', 'meta', 'list', '1', '--keys=nickname,description'], ['user', 'list-caps', '1'],
  ]) checkArgs(args, 'read');
});

test('writing allows everything else, but needs a command', () => {
  checkArgs(['eval', 'echo 1;'], 'write');
  checkArgs(['plugin', 'install', 'hello-dolly', '--activate'], 'write');
  refused([], 'write', /command/);
  refused(['--quiet'], 'write', /command/);
  refused(['post', 'create', `--post_content=${'x'.repeat(120_000)}`], 'write', /stdin/);
  assert.deepEqual([tooLong('ü'.repeat(60_000), 'linux'), tooLong('ü'.repeat(60_001), 'linux')], [false, true]);
  assert.deepEqual([tooLong('ü'.repeat(30_000), 'win32'), tooLong('"'.repeat(15_001), 'win32')], [false, true]);
  refused(['post', 'create', `--post_content=${'ä'.repeat(70_000)}`], 'write', /stdin/);
  refused(['post', 'create', ...Array.from({ length: 30 }, () => 'x'.repeat(5000))], 'write', /stdin/);
});

test('secrets do not reach the log', () => {
  assert.deepEqual(maskSecrets(['user', 'create', 'eva', '--user_pass=geheim', '--role=editor']), ['user', 'create', 'eva', '--user_pass=***', '--role=editor']);
  assert.deepEqual(maskSecrets(['option', 'update', 'stripe_secret_key', 'sk_live_1']), ['option', 'update', 'stripe_secret_key', '***']);
  assert.deepEqual(maskSecrets(['option', 'patch', 'update', 'smtp', 'password', 'geheim']), ['option', 'patch', 'update', 'smtp', 'password', '***']);
  assert.deepEqual(maskSecrets(['config', 'set', 'DB_PASSWORD', 'geheim', '--raw']), ['config', 'set', 'DB_PASSWORD', '***', '--raw']);
  for (const name of ['NONCE_KEY', 'AUTH_SALT', 'mailchimp_key', 'apiKey', 'smtp_pwd']) assert.deepEqual(maskSecrets(['config', 'set', name, 'geheim']), ['config', 'set', name, '***']);
  assert.deepEqual(maskSecrets(['option', 'update', 'wp_mail_smtp', '{"mail":{"from":"a@b.de"},"smtp":{"pass":"geheim","port":25}}', '--format=json']), [
    'option', 'update', 'wp_mail_smtp', '{"mail":{"from":"a@b.de"},"smtp":{"pass":"***","port":25}}', '--format=json',
  ]);
  assert.deepEqual(maskSecrets(['x', 'y', '--data={"token":"geheim"}', '{"pass":"gehei']), ['x', 'y', '--data={"token":"***"}', '***']);
  for (const args of [['option', 'update', 'blogname', 'Mein Blog'], ['post', 'create', '--post_author=3', '--post_title=Monkey']]) assert.deepEqual(maskSecrets(args), args);
});
