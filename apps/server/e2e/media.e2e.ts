import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { openLocal } from '../src/media.js';
import { WINDOWS } from '../test/helpers.js';
import { dockerSite, keySite, nextToWordPress, noDocker, setup } from './setup.js';

/** A real PNG with random colours, so every upload has its own content. */
function png(size: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0]);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  const rows = Buffer.concat(Array.from({ length: size }, () => Buffer.concat([Buffer.from([0]), crypto.randomBytes(size * 3)])));
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const leftovers = () => nextToWordPress('sh', '-c', 'ls -d /tmp/wp-assistant.* 2>/dev/null; true').trim();

for (const [name, make] of [['directly', keySite], ['in a container', dockerSite]] as const) {
  test(`a local picture becomes the featured image of a page: ${name}`, { skip: make === dockerSite && noDocker }, async (t) => {
    const { assistant, add, home } = setup(t);
    const site = await add(make(`m-${crypto.randomBytes(3).toString('hex')}`));
    const folder = path.join(home, 'Bilder');
    fs.mkdirSync(folder);
    const file = path.join(folder, `-Über uns ${WINDOWS ? "'Team'" : '"Team"'} ${name}.PNG`);
    const picture = png(400);
    fs.writeFileSync(file, picture);
    await assert.rejects(assistant.upload(site.id, { file }), /approve/);
    assistant.config.update((c) => c.mediaFolders.push(folder));
    assert.deepEqual((await assistant.media('über')).files.map((f) => f.file), [file]);

    const page = (await assistant.write(site.id, ['post', 'create', '--post_type=page', '--post_title=Über uns', '--porcelain'])).stdout.trim();
    const alt = `Drei Leute lachen; "Team" 'wir' $HOME`;
    const up = await assistant.upload(site.id, { file, title: 'Unser Team', alt, caption: 'Sommer', post_id: Number(page), featured: true });
    assert.match(up.name, /^ueber-uns-team-.*\.png$/);
    const res = await fetch(up.url);
    assert.equal(res.status, 200, up.url);
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(picture), 'same bytes');
    const get = async (...a: string[]) => (await assistant.read(site.id, a)).stdout.trim();
    assert.equal(await get('post', 'get', String(up.id), '--field=post_title'), 'Unser Team');
    assert.equal(await get('post', 'meta', 'get', String(up.id), '_wp_attachment_image_alt'), alt);
    assert.equal(await get('post', 'meta', 'get', page, '_thumbnail_id'), String(up.id));
    assert.equal(leftovers(), '');
  });
}

test('a file from the web is loaded and uploaded', async (t) => {
  const { assistant, add } = setup(t);
  const site = await add(keySite('m-web'));
  const up = await assistant.upload(site.id, { url: 'https://s.w.org/style/images/about/WordPress-logotype-wmark.png?token=geheim', title: 'Logo Übersicht' });
  assert.deepEqual([up.name, up.mime], ['logo-uebersicht.png', 'image/png']);
  assert.equal((await fetch(up.url)).status, 200);
  assert.ok(!JSON.stringify(assistant.journal.list()).includes('geheim'), 'keys in links are not logged');
});

test('half a file is never imported', async (t) => {
  const { assistant, add, home } = setup(t);
  const site = await add(keySite('m-half'));
  const folder = path.join(home, 'Bilder');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'halb.png'), png(200));
  const count = async () => (await assistant.read(site.id, ['post', 'list', '--post_type=attachment', '--name=halb', '--format=count'])).stdout.trim();
  const media = await openLocal([folder], path.join(folder, 'halb.png'));
  const cut = { ...media, stream: () => Readable.from([Buffer.from('nur der Anfang')]) as fs.ReadStream };
  await assert.rejects((assistant as unknown as { import(s: unknown, m: unknown, i: unknown): Promise<unknown> }).import(site, cut, {}), /completely/);
  await media.close();
  assert.equal(await count(), '0');
  assert.equal(leftovers(), '');
});
