import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Backups } from '../src/backup.js';
import type { Site } from '../src/config.js';
import type { WordPress } from '../src/wordpress.js';

const site = { id: 'shop', name: 'Shop' } as Site;

/** A server that answers "db export" at once. */
const server = {
  wp: async (_site: Site, _args: string[], opts: { sink: NodeJS.WritableStream }) => {
    opts.sink.end('CREATE TABLE a (b int);\n-- Dump completed on 2026-12-30  1:02:03\n');
    return { code: 0, stdout: Buffer.alloc(0), stderr: '', truncated: false, timedOut: false };
  },
} as unknown as WordPress;

test('backups of the same second keep their order, and the oldest ones go first', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpa-backup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const backups = new Backups(dir, server, () => 5);
  const made: string[] = [];
  for (let i = 0; i < 12; i++) made.push((await backups.create(site)).id);
  assert.deepEqual(backups.list(site.id).map((b) => b.id), made.reverse().slice(0, 5));
});
