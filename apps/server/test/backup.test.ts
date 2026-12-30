import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { Backups } from '../src/backup.js';
import type { Site } from '../src/config.js';
import type { WordPress } from '../src/wordpress.js';
import { tempDir } from './helpers.js';

const site = { id: 'shop', name: 'Shop' } as Site;

const DUMP = '/*M!999999\\- enable the sandbox mode */ \n-- MariaDB dump 10.19\nCREATE TABLE a (b int);\n-- Dump completed on 2026-12-30  1:02:03\n';

/** A server that answers "db export" at once. */
const server = (...output: string[]) =>
  ({
    wp: async (_site: Site, _args: string[], opts: { sink: NodeJS.WritableStream }) => {
      for (const part of output) opts.sink.write(part);
      opts.sink.end();
      return { code: 0, stdout: Buffer.alloc(0), stderr: '', truncated: false, timedOut: false };
    },
  }) as unknown as WordPress;

test('backups of the same second keep their order, and the oldest ones go first', async (t) => {
  const dir = tempDir(t);
  const backups = new Backups(dir, server(DUMP), () => 5);
  const made: string[] = [];
  for (let i = 0; i < 12; i++) made.push((await backups.create(site)).id);
  assert.deepEqual(backups.list(site.id).map((b) => b.id), made.reverse().slice(0, 5));
});

test('warnings of PHP before the dump are cut off, anything else is no backup', async (t) => {
  const dir = tempDir(t);
  const warning = '\nWarning: Constant DB_CHARSET already defined in /var/www/html/wp-config.php on line 90\n';
  const saved = async (...output: string[]) => {
    const backups = new Backups(dir, server(...output), () => 5);
    const { id } = await backups.create(site);
    return zlib.gunzipSync(fs.readFileSync(path.join(dir, site.id, `${id}.sql.gz`))).toString('utf8');
  };
  assert.equal(await saved(DUMP), DUMP);
  assert.equal(await saved(warning, DUMP), DUMP);
  assert.equal(await saved(...`${warning}${DUMP}`), DUMP, 'also when it arrives one character at a time');
  await assert.rejects(saved('Error: nope\n'), /unvollständig/);
  await assert.rejects(saved(DUMP.slice(0, -30)), /unvollständig/);
  await assert.rejects(saved(DUMP, warning), /unvollständig/);
});
