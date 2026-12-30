import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Assistant } from '../src/assistant.js';
import { newSite, type SiteInput } from '../src/config.js';
import { Connector } from '../src/connector.js';
import type { Keyring } from '../src/keyring.js';
import { createFolders, resolvePaths } from '../src/paths.js';
import type { Found, SiteCheck } from '../src/wordpress.js';
import { tempDir } from './helpers.js';

const input = (id: string, more: Partial<SiteInput> = {}): SiteInput => ({ id, name: id, kind: 'test', ssh: { host: 'example.org', auth: 'key' }, wp: { path: '/var/www/html', command: ['wp'] }, ...more });

/** A connector whose server always finds this and never uses the network. */
function setup(t: TestContext, found: Found['installations'] = []) {
  const paths = createFolders(resolvePaths({ WP_ASSISTANT_HOME: tempDir(t) }));
  const assistant = new Assistant({ paths, askpass: ['false'] });
  assistant.wordpress.find = async () => ({ wp: ['wp'], docker: [], installations: found });
  assistant.wordpress.check = async () => ({}) as SiteCheck;
  const keyring: Keyring = { get: () => assert.fail(), set: () => assert.fail(), delete: () => assert.fail() };
  return { paths, assistant, connector: new Connector(assistant, keyring) };
}

test('a new site never gets the backups or the history of a removed one', (t) => {
  const { paths, assistant, connector } = setup(t);
  assert.equal(connector.freeId('Müllers  Bäckerei!'), 'muellers-baeckerei');
  assert.equal(connector.freeId('日本'), 'seite');
  assistant.config.update((c) => c.sites.push(newSite(input('laden'))));
  assert.equal(connector.freeId('Laden'), 'laden-2');
  const old = path.join(paths.data, 'backups/laden-2');
  fs.mkdirSync(old, { recursive: true });
  assert.equal(connector.freeId('Laden'), 'laden-2', 'an empty folder is no backup');
  fs.writeFileSync(path.join(old, '20261230-020027-123.sql.gz'), '');
  assert.equal(connector.freeId('Laden'), 'laden-3');
  assistant.journal.add({ site: 'laden-3', action: 'wp_read', args: [], ok: true, ms: 1 });
  assert.equal(connector.freeId('Laden'), 'laden-4', 'nor its history');
});

test('what was typed is checked before ssh sees it, and the message names it', async (t) => {
  const { connector } = setup(t);
  const scan = (ssh: object) => connector.scan({ id: 'x', ssh: { host: 'example.org', auth: 'key', ...ssh } });
  await assert.rejects(scan({ port: Number('abc') }), /Nicht gültig: der Port\./);
  await assert.rejects(scan({ port: 0 }), /der Port/);
  await assert.rejects(scan({ host: 'eva@example.org' }), /der Server \(nur sein Name/);
  await assert.rejects(scan({ host: '-oProxyCommand=id', user: '-x' }), /der Server .*, der Benutzer\./);
});

test('classified as live, a site is read-only again', (t) => {
  const { assistant, connector } = setup(t);
  assistant.config.update((c) => c.sites.push(newSite(input('laden'))));
  assert.equal(assistant.config.site('laden').access, 'write');
  assert.deepEqual([connector.setKind('laden', 'live').access, connector.setKind('laden', 'live').kind], ['read', 'live']);
  assistant.config.update((c) => (c.sites[0]!.access = 'write'));
  assert.equal(connector.setKind('laden', 'live').access, 'write', 'nothing changes when it was live already');
  assert.deepEqual([connector.setKind('laden', 'test').access, connector.setKind('laden', 'test').kind], ['write', 'test']);
  assert.throws(() => connector.setKind('nope', 'live'), /nope/);
});

test('in a container the program works as the owner of the files', async (t) => {
  const { connector } = setup(t, [{ path: '/var/www/html', owner: 'www-data' }, { path: '/srv/b', owner: 'root' }]);
  const docker = { command: '/usr/bin/docker', container: 'wp' };
  const connect = async (id: string, folder: string, more: Partial<SiteInput> = { docker }) => {
    await connector.look({ id, ssh: { host: 'example.org', auth: 'key' } }, docker);
    return (await connector.finish(input(id, { ...more, wp: { path: folder, command: ['wp'] } }))).site;
  };
  const site = await connect('a', '/var/www/html//');
  assert.deepEqual([site.wp.path, site.docker?.user], ['/var/www/html', 'www-data']);
  assert.equal((await connect('b', '/srv/b')).docker?.user, undefined, 'WP-CLI refuses to run as root');
  assert.equal((await connect('c', '/var/www/html', { docker: { ...docker, user: 'eva' } })).docker?.user, 'eva');
  assert.equal((await connect('d', '/var/www/html', {})).docker, undefined);
  await assert.rejects(connect('e', 'html'), /der Ordner/);
});
