import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { Backups } from '../src/backup.js';
import type { Site } from '../src/config.js';
import { SshError } from '../src/ssh.js';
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

test('when putting back fails, the message leads to the state before', async (t) => {
  const working = server(DUMP);
  const lost = () => { throw new SshError('lost', 'Die Verbindung ist abgebrochen.'); };
  for (const fail of [() => ({ code: 1, stdout: Buffer.alloc(0), stderr: 'Die Verbindung ist abgebrochen', truncated: false, timedOut: false }), lost]) {
    const wordpress = { wp: async (s: Site, args: string[], opts: never) => (args[1] === 'import' ? fail() : working.wp(s, args, opts)) } as unknown as WordPress;
    const backups = new Backups(tempDir(t), wordpress, () => 5);
    const { id } = await backups.create(site);
    await assert.rejects(backups.restore(site, id), (err: Error) => {
      const [before] = backups.list(site.id);
      assert.notEqual(before!.id, id);
      const time = new Date(before!.createdAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      assert.match(err.message, new RegExp(`^Das Zurückspielen ist fehlgeschlagen: Die Verbindung ist abgebrochen\\. Der Stand davor .* ${time} Uhr \\(„${before!.id}“\\)\\.$`));
      return true;
    });
  }
});

test('when the server prints why it cannot save, the message says it', async (t) => {
  const broken = {
    wp: async (_s: Site, _a: string[], opts: { sink: NodeJS.WritableStream }) => {
      opts.sink.end('\nParse error: syntax error in /srv/www/wp-config.php on line 3\n');
      return { code: 255, stdout: Buffer.alloc(0), stderr: '', truncated: false, timedOut: false };
    },
  } as unknown as WordPress;
  await assert.rejects(new Backups(tempDir(t), broken, () => 5).create(site), /„Shop“ ist fehlgeschlagen: Parse error: syntax error in \/srv\/www\/wp-config\.php on line 3$/);
});
