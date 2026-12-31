import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { approvableFolder, listMedia, mediaType, openLocal, openRemote, safeName } from '../src/media.js';
import { isBlockedAddress } from '../src/safe-fetch.js';
import { tempDir, WINDOWS } from './helpers.js';

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('types are recognised by content', () => {
  const pad = (s: string) => Buffer.concat([Buffer.from(s, 'latin1'), Buffer.alloc(40)]);
  const cases: [string, string][] = [
    ['\xff\xd8\xff\xe0', 'jpg'], ['GIF89a', 'gif'], ['RIFF\0\0\0\0WEBP', 'webp'], ['RIFF\0\0\0\0WAVE', 'wav'], ['%PDF-1.7', 'pdf'], ['OggS', 'ogg'], ['ID3\x04', 'mp3'],
    ['\xff\xfb\x90\x64', 'mp3'], ['\0\0\0\x20ftypavif', 'avif'], ['\0\0\0\x20ftypisom', 'mp4'], ['\0\0\0\x20ftypqt  ', 'mov'], ['\0\0\0\x20ftypM4A ', 'm4a'],
    ['\x1a\x45\xdf\xa3\x01\0\0\0\0\0\0\x1f\x42\x82\x84webm', 'webm'],
  ];
  for (const [head, ext] of cases) assert.equal(mediaType(pad(head))?.ext, ext, ext);
  assert.deepEqual(mediaType(PNG), { ext: 'png', mime: 'image/png' });
  for (const no of ['<?php echo 1;', '<svg xmlns="http://www.w3.org/2000/svg">', '-----BEGIN OPENSSH PRIVATE KEY-----', '<html>', 'RIFF\0\0\0\0AVI ', '\0\0\0\x20ftypheic', '']) {
    assert.equal(mediaType(pad(no)), null, no);
  }
});

test('names are safe', () => {
  assert.equal(safeName('Über uns – "Team".PNG', 'png'), 'ueber-uns-team.png');
  assert.equal(safeName('-rf.png', 'png'), 'rf.png');
  assert.equal(safeName('bild.php.jpg', 'jpg'), 'bild-php.jpg');
  assert.equal(safeName('../../etc/passwd', 'pdf'), 'etc-passwd.pdf');
  assert.equal(safeName('写真', 'webp'), 'datei.webp');
  assert.equal(safeName(`${'a'.repeat(300)}.png`, 'png').length, 84);
});

test('only files in approved folders can be opened', async (t) => {
  const root = tempDir(t);
  const folder = path.join(root, 'Bilder');
  fs.mkdirSync(path.join(folder, 'Urlaub'), { recursive: true });
  fs.mkdirSync(path.join(folder, '.versteckt'));
  fs.mkdirSync(path.join(root, 'Bilder-privat'));
  for (const f of ['Bilder/Über uns.png', 'Bilder/Urlaub/a.png', 'Bilder/.b.png', 'Bilder/.versteckt/c.png', 'geheim.png', 'Bilder-privat/d.png']) fs.writeFileSync(path.join(root, f), PNG);
  fs.writeFileSync(path.join(folder, 'schluessel.png'), '-----BEGIN OPENSSH PRIVATE KEY-----\nabc');
  fs.symlinkSync(path.join(root, 'geheim.png'), path.join(folder, 'link.png'));
  fs.symlinkSync(root, path.join(folder, 'ordner'));
  fs.symlinkSync(path.join(folder, '.b.png'), path.join(folder, 'link-versteckt.png'));
  if (!WINDOWS) execFileSync('mkfifo', [path.join(folder, 'pipe.png')]);

  const media = await openLocal([folder], path.join(folder, 'Über uns.png'));
  assert.deepEqual([media.name, media.mime, media.bytes], ['ueber-uns.png', 'image/png', PNG.length]);
  assert.deepEqual(Buffer.concat(await media.stream().toArray()), PNG);
  await media.close();

  for (const [file, why] of [
    [path.join(root, 'geheim.png'), /approved/], [`${folder}/../geheim.png`, /approved/], [path.join(root, 'Bilder-privat/d.png'), /approved/],
    [path.join(folder, 'link.png'), /approved/], [path.join(folder, 'ordner/geheim.png'), /approved/], [path.join(folder, '.b.png'), /approved/],
    [path.join(folder, '.versteckt/c.png'), /approved/], [path.join(folder, 'link-versteckt.png'), /approved/], [path.join(root, 'gibt-es-nicht.png'), /approved/],
    ['Über uns.png', /complete path/], [path.join(folder, 'fehlt.png'), /does not exist/], [path.join(folder, 'schluessel.png'), /not a supported/],
    ...(WINDOWS ? [] : [[path.join(folder, 'pipe.png'), /not a file/] as const]), [path.join(folder, 'Urlaub'), /not a file/],
  ] as const) await assert.rejects(openLocal([folder], file), why, file);
  await assert.rejects(openLocal([], path.join(folder, 'Urlaub/a.png')), /approve/);

  const names = async (q?: string) => (await listMedia([folder], q)).files.map((f) => path.relative(folder, f.file)).sort();
  assert.deepEqual(await names(), ['schluessel.png', path.join('Urlaub', 'a.png'), 'Über uns.png'].sort());
  assert.deepEqual(await names('über'), ['Über uns.png']);
});

test('whole home folders and hidden folders cannot be approved', (t) => {
  const home = tempDir(t);
  for (const d of ['Bilder', '.ssh', '.config/x']) fs.mkdirSync(path.join(home, d), { recursive: true });
  assert.equal(approvableFolder('~/Bilder', home), path.join(home, 'Bilder'));
  for (const no of [path.parse(home).root, home, path.dirname(home), path.join(home, '.ssh'), path.join(home, '.config/x'), path.join(home, 'fehlt')]) assert.throws(() => approvableFolder(no, home), Error, no);
});

test('folders in which programs keep their data cannot be approved, what a cloud puts there can', (t) => {
  const home = tempDir(t);
  const folder = (platform: NodeJS.Platform, name: string) => {
    fs.mkdirSync(path.join(home, name), { recursive: true });
    return () => approvableFolder(path.join(home, name), home, platform);
  };
  for (const no of ['Library', 'Library/Application Support/x', 'Library/Mobile Documents']) if (!WINDOWS) assert.throws(folder('darwin', no), /Versteckte Ordner/, no);
  for (const yes of ['Library/Mobile Documents/com~apple~CloudDocs/Bilder', 'Library/CloudStorage/OneDrive-Firma', 'Library-Bilder']) if (!WINDOWS) assert.doesNotThrow(folder('darwin', yes), yes);
  if (WINDOWS) for (const no of ['AppData', 'AppData\\Local\\x']) assert.throws(folder('win32', no), /Versteckte Ordner/, no);
  assert.doesNotThrow(folder('linux', 'Library/x'));
});

test('capital letters matter only where the system tells them apart', async (t) => {
  const folder = path.join(tempDir(t), 'Bilder');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'Team.png'), PNG);
  const opened = openLocal([folder], path.join(folder.toUpperCase(), 'TEAM.PNG'));
  if (process.platform === 'linux') return assert.rejects(opened, /approved/);
  await (await opened).close();
  assert.equal(approvableFolder(folder.toUpperCase(), os.homedir(), 'linux'), folder, 'the folder is remembered as it is called');
});

test('addresses in the own network are blocked', () => {
  for (const no of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', 'x', 'fe80::1%eth0']) {
    assert.equal(isBlockedAddress(no), true, no);
  }
  for (const yes of ['1.1.1.1', '93.184.216.34', '2606:4700::1111']) assert.equal(isBlockedAddress(yes), false, yes);
  // Devices at home have public addresses, too, with IPv6: the network of this computer counts.
  const own = {
    eth0: [
      { address: '2003:db:1:2::10', cidr: '2003:db:1:2::10/64', family: 'IPv6' },
      { address: '93.184.216.40', cidr: '93.184.216.40/29', family: 'IPv4' },
      { address: '2003:db::1', cidr: null, family: 'IPv6' },
    ],
  } as unknown as ReturnType<typeof os.networkInterfaces>;
  for (const no of ['2003:db:1:2::10', '2003:db:1:2:aaaa::1', '2003:db::1', '93.184.216.41', '10.0.0.1']) assert.equal(isBlockedAddress(no, own), true, no);
  for (const yes of ['2003:db:1:3::1', '93.184.216.34']) assert.equal(isBlockedAddress(yes, own), false, yes);
});

async function server(t: TestContext): Promise<string> {
  const dir = tempDir(t);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', `${dir}/k`, '-out', `${dir}/c`], { stdio: 'ignore' });
  const s = https.createServer({ key: fs.readFileSync(`${dir}/k`), cert: fs.readFileSync(`${dir}/c`) }, (req, res) => {
    const to = (location: string) => res.writeHead(302, { location }).end();
    switch (req.url?.split('?')[0]) {
      case '/bild%20eins.png': return void res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
      case '/weiter': return void to('/bild%20eins.png');
      case '/intern': return void to('http://169.254.169.254/latest/meta-data/');
      case '/intern-https': return void to('https://169.254.169.254/latest/meta-data/');
      case '/kreis': return void to('/kreis');
      case '/seite': return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<html></html>'.padEnd(100));
      case '/gross': return void res.writeHead(200).end(Buffer.alloc(3000));
      case '/gross-ehrlich': return void res.writeHead(200, { 'content-length': 3000 }).end(Buffer.alloc(3000));
      case '/haengt': return void res.writeHead(200).write('x');
      default: return void res.writeHead(403).end();
    }
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return `https://localhost:${(s.address() as AddressInfo).port}`;
}

test('downloads only from public https addresses, also after a redirect', async (t) => {
  const base = await server(t);
  const temp = tempDir(t);
  const local = { isBlocked: (a: string) => a !== '127.0.0.1' && isBlockedAddress(a), tls: { rejectUnauthorized: false }, maxBytes: 2000 };

  const media = await openRemote(`${base}/weiter?token=x`, temp, undefined, local);
  assert.deepEqual([media.name, media.mime, media.bytes], ['bild-eins.png', 'image/png', PNG.length]);
  await media.close();

  for (const [url, why] of [
    [`${base}/intern`, /https/], [`${base}/intern-https`, /own network/], [`${base}/kreis`, /redirects/], [`${base}/seite`, /web page/], [`${base}/gross`, /larger/],
    [`${base}/gross-ehrlich`, /larger/], [`${base}/weg`, /403/], ['http://example.org/a.png', /https/], ['file:///etc/passwd', /https/], ['https://u:p@example.org/', /user name/], ['bild.png', /complete/],
  ] as const) await assert.rejects(openRemote(url, temp, undefined, local), why, url);
  await assert.rejects(openRemote(`${base}/haengt`, temp, undefined, { ...local, timeoutMs: 400 }), /too long/);
  // the real rules, without the exception for the test server
  for (const url of [`${base}/bild%20eins.png`, 'https://127.0.0.1/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/', 'https://2130706433/']) await assert.rejects(openRemote(url, temp), /own network/, url);
  assert.deepEqual(fs.readdirSync(temp), []);
});

test('macOS: a folder that the system refuses does not hide the others', async (t) => {
  const [allowed, refused] = [tempDir(t), tempDir(t)];
  fs.writeFileSync(path.join(allowed, 'team.jpg'), 'x');
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' });
  t.after(() => Object.defineProperty(process, 'platform', platform));
  const readdir = fsp.readdir as (dir: string, opts: object) => Promise<unknown>;
  t.mock.method(fsp, 'readdir', (dir: string, opts: object) => (dir === refused ? Promise.reject(Object.assign(new Error('no'), { code: 'EPERM' })) : readdir(dir, opts)));
  const found = await listMedia([refused, allowed]);
  assert.deepEqual(found.files.map((f) => path.basename(f.file)), ['team.jpg']);
  assert.match(found.problems!.join(), /Files & Folders/);
  await assert.rejects(listMedia([refused]), /macOS does not let/);
});
