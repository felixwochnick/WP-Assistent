import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { dockerSite, inContainer, instance, keyring, keySite, passwordSite, setup } from './setup.js';

const unique = () => crypto.randomBytes(4).toString('hex');
const NASTY = `a'b\\'; touch /tmp/pwned; ' $(touch /tmp/pwned) \`touch /tmp/pwned\` "ü" \\ %s\nzweite Zeile`;

for (const [name, make, plugin] of [['directly, with a password', passwordSite, 'hello-dolly'], ['in a container, through a fish shell', dockerSite, 'classic-editor']] as const) {
  test(`installs a plugin and keeps special characters: ${name}`, async (t) => {
    const { assistant, add } = setup(t);
    const site = await add(make(`w-${unique()}`));
    if (site.ssh.auth === 'password') await keyring.set(site.id, instance.site.password);

    const install = await assistant.write(site.id, ['plugin', 'install', plugin, '--activate', '--force']);
    assert.equal(install.exitCode, 0, install.stderr);
    assert.equal(install.backup, undefined, 'no backup on test sites');
    const list = await assistant.read(site.id, ['plugin', 'list', '--status=active', '--field=name']);
    assert.ok(list.stdout.split('\n').includes(plugin), list.stdout);

    const option = `wpa_${unique()}`;
    assert.equal((await assistant.write(site.id, ['option', 'update', option, NASTY])).exitCode, 0);
    assert.equal((await assistant.read(site.id, ['option', 'get', option])).stdout, `${NASTY}\n`);
    assert.throws(() => inContainer('test', '-e', '/tmp/pwned'));

    const content = `<!-- wp:paragraph --><p>${'Ä$`\'"\\ '.repeat(30_000)}</p><!-- /wp:paragraph -->`;
    const post = await assistant.write(site.id, ['post', 'create', '-', '--post_title=Lang', '--post_status=publish', '--porcelain'], content);
    assert.equal(post.exitCode, 0, post.stderr);
    const saved = await assistant.read(site.id, ['post', 'get', post.stdout.trim(), '--field=content']);
    assert.ok(saved.truncated, 'long output is cut off');
    assert.ok(saved.stdout.startsWith('<!-- wp:paragraph --><p>Ä$`'));

    const found = await assistant.wordpress.check(site);
    assert.match(found.version, /^\d+\.\d+/);
    assert.equal(found.url, instance.url);
  });
}

test('finds WP-CLI, Docker and WordPress on its own', async (t) => {
  const { assistant, add } = setup(t);
  const site = await add(keySite('find'));
  const direct = await assistant.wordpress.find(site);
  assert.equal(direct.wp[0], '/usr/local/bin/wp');
  assert.deepEqual(direct.installations, [{ path: instance.wpPath, owner: 'www-data' }]);

  const host = dockerSite('find-host');
  const { docker, ...login } = await add(host);
  const onHost = await assistant.wordpress.find(login);
  assert.deepEqual(onHost.docker, ['/opt/homebrew/bin/docker']);
  assert.deepEqual(onHost.wp, []);
  const containers = await assistant.wordpress.containers(login, onHost.docker[0]!);
  assert.ok(containers.some((c) => c.name === instance.dockerHost.container));
  const inside = await assistant.wordpress.find({ ...login, docker: { command: onHost.docker[0]!, container: docker!.container } });
  assert.equal(inside.installations[0]?.path, instance.wpPath);
});

test('a live site starts read-only and refuses every change', async (t) => {
  const { assistant, add } = setup(t);
  const site = await add(keySite('live-read', 'live'));
  const option = `wpa_${unique()}`;
  await assert.rejects(assistant.write(site.id, ['option', 'update', option, '1']), /read-only/);
  await assert.rejects(assistant.upload(site.id, { url: 'https://example.org/a.png' }), /read-only/);
  assert.equal((await assistant.read(site.id, ['option', 'get', 'blogname'])).exitCode, 0);
  await assert.rejects(assistant.read(site.id, ['option', 'update', option, '1']), /wp_write/);
  assert.notEqual((await assistant.read(site.id, ['option', 'get', option])).exitCode, 0);
  assert.deepEqual(assistant.backups.list(site.id), []);
  assert.deepEqual(assistant.journal.list().map((e) => [e.action, e.ok]).reverse().slice(0, 2), [['wp_write', false], ['upload_media', false]]);
});

test('changes on a live site: backup first, one after the other, and back again', async (t) => {
  const { assistant, add, paths } = setup(t);
  const site = await add(keySite('live-write', 'live'));
  assistant.config.update((c) => {
    c.sites[0]!.access = 'write';
    c.keepBackups = 3;
  });
  const option = `wpa_${unique()}`;
  const get = async () => (await assistant.read(site.id, ['option', 'get', option])).stdout.trim();
  // at once: every backup must contain exactly the changes before it
  const results = await Promise.all(['eins', 'zwei', 'drei'].map((v) => assistant.write(site.id, ['option', 'update', option, v])));
  assert.equal(await get(), 'drei');
  const files = results.map((r) => path.join(paths.data, 'backups', site.id, `${r.backup}.sql.gz`));
  const inBackup = files.map((f) => new RegExp(`'${option}','(\\w+)'`).exec(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8'))?.[1]);
  assert.deepEqual(inBackup, [undefined, 'eins', 'zwei']);
  assert.equal(fs.statSync(files[0]!).mode & 0o777, 0o600);

  // back to the oldest one; its own rotation must not delete it
  const before = await assistant.restore(site.id, results[1]!.backup!);
  assert.equal(await get(), 'eins');
  await assistant.restore(site.id, before.id);
  assert.equal(await get(), 'drei');
  await assistant.write(site.id, ['option', 'delete', option]);
  assert.equal(assistant.backups.list(site.id).length, 3, 'only the newest ones stay');
  assert.equal(assistant.journal.list(1)[0]?.backup, assistant.backups.list(site.id)[0]?.id);
});

test('without a complete backup nothing changes on a live site', async (t) => {
  const { assistant, add, paths } = setup(t);
  const site = await add(keySite('live-fail', 'live'));
  const option = `wpa_${unique()}`;
  // a wp that fails, one that is cut off, one that prints nothing – but would run the change
  for (const [script, why] of [['exit 1', /fehlgeschlagen/], ['echo "CREATE TABLE x"', /unvollständig/], ['true', /unvollständig/]] as const) {
    const wp = `/tmp/wp-${unique()}`;
    inContainer('sh', '-c', `printf '%s\\n' '#!/bin/sh' 'case "$*" in *"db export"*) ${script}; exit ;; esac' 'exec wp "$@"' > ${wp} && chmod 755 ${wp}`);
    assistant.config.update((c) => {
      c.sites[0]!.access = 'write';
      c.sites[0]!.wp.command = [wp];
    });
    await assert.rejects(assistant.write(site.id, ['option', 'update', option, '1']), why);
    assert.notEqual((await assistant.read(site.id, ['option', 'get', option])).exitCode, 0);
    inContainer('rm', wp);
  }
  assert.deepEqual(fs.readdirSync(path.join(paths.data, 'backups', site.id)), [], 'no half backups');
});

test('a damaged backup never reaches the database', async (t) => {
  const { assistant, add, paths } = setup(t);
  const site = await add(keySite('live-damaged', 'live'));
  assistant.config.update((c) => (c.sites[0]!.access = 'write'));
  const { backup } = await assistant.write(site.id, ['option', 'update', `wpa_${unique()}`, '1']);
  const file = path.join(paths.data, 'backups', site.id, `${backup}.sql.gz`);
  fs.truncateSync(file, fs.statSync(file).size - 200);
  await assert.rejects(assistant.restore(site.id, backup!), /beschädigt/);
  await assert.rejects(assistant.restore(site.id, '../../x'), /keine Sicherung/);
  assert.equal(assistant.backups.list(site.id).length, 1);
});
