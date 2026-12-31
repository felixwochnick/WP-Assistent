/** Puts the database back, so it must not run next to the other tests ("alone-", see dev/wordpress/e2e.mjs). */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { permissions } from '../test/helpers.js';
import { keySite, setup } from './setup.js';

test('changes on a live site: backup first, one after the other, and back again', async (t) => {
  const { assistant, add, paths } = setup(t);
  const site = await add(keySite('live-write', 'live'));
  assistant.config.update((c) => {
    c.sites[0]!.access = 'write';
    c.keepBackups = 3;
  });
  const option = `wpa_${crypto.randomBytes(4).toString('hex')}`;
  const get = async () => (await assistant.read(site.id, ['option', 'get', option])).stdout.trim();
  // at once: every backup must contain exactly the changes before it
  const results = await Promise.all(['eins', 'zwei', 'drei'].map((v) => assistant.write(site.id, ['option', 'update', option, v])));
  assert.equal(await get(), 'drei');
  const files = results.map((r) => path.join(paths.data, 'backups', site.id, `${r.backup}.sql.gz`));
  const inBackup = files.map((f) => new RegExp(`'${option}','(\\w+)'`).exec(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8'))?.[1]);
  assert.deepEqual(inBackup, [undefined, 'eins', 'zwei']);
  assert.equal(permissions(files[0]!), 0o600);

  // back to the oldest one; its own rotation must not delete it
  const before = await assistant.restore(site.id, results[1]!.backup!);
  assert.equal(await get(), 'eins');
  await assistant.restore(site.id, before.id);
  assert.equal(await get(), 'drei');
  await assistant.write(site.id, ['option', 'delete', option]);
  assert.equal(assistant.backups.list(site.id).length, 3, 'only the newest ones stay');
  assert.equal(assistant.journal.list(1)[0]?.backup, assistant.backups.list(site.id)[0]?.id);
});
