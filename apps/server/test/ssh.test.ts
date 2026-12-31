import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { keychainPassword } from '../src/keyring.js';
import { checkAskpass, problemIn, Ssh, type Login } from '../src/ssh.js';
import { WINDOWS } from './helpers.js';

const login = (user = 'web'): Login => ({ id: 's', ssh: { host: 'example.org', user, auth: 'key' } });
const option = (runtime: string, name: string, l = login()) => {
  const ssh = new Ssh({ paths: { config: '/c', data: '/d', runtime }, askpass: [] });
  return ssh.options(l).find((o) => o.startsWith(`${name}=`))?.slice(name.length + 1);
};

test('a connection is shared as long as the name of its socket is not too long', () => {
  if (WINDOWS) return assert.deepEqual([option('C:\\Users\\eva\\.wp-assistant\\run', 'ControlMaster'), option('C:\\x', 'ControlPath')], ['no', 'none']);
  assert.equal(option('/run/user/1000/wp-assistant', 'ControlPath'), '"/run/user/1000/wp-assistant/%C"');
  const mac = '/Users/eva.beispiel/Library/Application Support/wp-assistant/run';
  const own = option(mac, 'ControlPath')!;
  assert.match(own, /^"\/Users\/eva\.beispiel\/Library\/Application Support\/wp-assistant\/run\/[0-9a-f]{12}"$/);
  assert.ok(own.length - 2 + 18 <= 104);
  assert.equal(option(mac, 'ControlPath'), own);
  assert.notEqual(option(mac, 'ControlPath', login('root')), own, 'every user has a connection of their own');
  for (const no of [`/${'x'.repeat(90)}`, '/100%/run']) assert.deepEqual([option(no, 'ControlMaster'), option(no, 'ControlPath')], ['no', 'none'], no);
});

test('Windows: an ssh that is too old for a password is named, one of an unknown kind is tried', () => {
  assert.throws(() => checkAskpass('OpenSSH_for_Windows_8.1p1, LibreSSL 3.0.2'), /zu alt .*8\.1.*8\.4/);
  for (const fine of ['OpenSSH_for_Windows_9.5p1, LibreSSL 3.8.2', 'OpenSSH_8.4p1', 'OpenSSH_10.0p2', '']) checkAskpass(fine);
});

test('paths in options of ssh', () => {
  const file = path.join('/c', 'known_hosts').replaceAll('\\', '/');
  assert.equal(option('/run', 'UserKnownHostsFile'), `"${file}" ~/.ssh/known_hosts`);
});

test('messages of ssh are recognised, also with the line ends of Windows', () => {
  for (const eol of ['\n', '\r\n']) {
    assert.equal(problemIn(`web@example.org: Permission denied (publickey).${eol}`), 'login');
    assert.equal(problemIn(`No ED25519 host key is known for x${eol}Host key verification failed.${eol}`), 'host-unknown');
    assert.equal(problemIn(`ssh: connect to host x port 1: Connection refused${eol}`), 'unreachable');
  }
});

// As macOS 15 prints them.
test('macOS: a password is read as it was stored', () => {
  assert.equal(keychainPassword('password: "simple"\n'), 'simple');
  assert.equal(keychainPassword('password: "quote"in"\n'), 'quote"in');
  assert.equal(keychainPassword('password: "0xABCD"\n'), '0xABCD');
  assert.equal(keychainPassword('password: 0x20C3A4225C782428792960257320  " \\303\\244"\\134x$(y)`%s "\n'), ' ä"\\x$(y)`%s ');
  assert.equal(keychainPassword('password: 0xC3BC \n'), 'ü');
  assert.equal(keychainPassword('security: SecKeychainSearchCopyNext: …\n'), null);
});
