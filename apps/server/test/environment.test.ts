import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { completeEnvironment, type Session } from '../src/environment.js';
import { resolvePaths } from '../src/paths.js';
import { tempDir } from './helpers.js';

const uid = process.getuid?.() ?? 0;
const sshAgent = () => assert.fail('not asked');

test('started by Claude Desktop, the program finds what a terminal has', () => {
  const runtimeRoot = tempDir();
  const runtime = path.join(runtimeRoot, String(uid));
  fs.mkdirSync(runtime);
  fs.writeFileSync(path.join(runtime, 'bus'), '');
  const variables = "HOME=/x\nSSH_AUTH_SOCK=/run/agent\nPATH=/evil\nWAYLAND_DISPLAY=wayland-0\nDISPLAY=$'a\\nb'\nXDG_DATA_HOME=\n";
  const session: Session = { platform: 'linux', uid, runtimeRoot, variables: () => variables, sshAgent };
  const env: NodeJS.ProcessEnv = { HOME: '/home/eva', PATH: '/usr/bin' };
  completeEnvironment(env, session);
  assert.deepEqual(env, {
    HOME: '/home/eva', PATH: '/usr/bin', XDG_RUNTIME_DIR: runtime, DBUS_SESSION_BUS_ADDRESS: `unix:path=${path.join(runtime, 'bus')}`, SSH_AUTH_SOCK: '/run/agent', WAYLAND_DISPLAY: 'wayland-0',
  });
  // the same folder as in a terminal: otherwise there are two services, and locks do not hold
  assert.equal(resolvePaths(env, '/home/eva', 'linux').runtime, resolvePaths({ XDG_RUNTIME_DIR: runtime }, '/home/eva', 'linux').runtime);
});

test('nothing that is set is changed, and nothing is needed', () => {
  const runtimeRoot = tempDir();
  const full = { XDG_RUNTIME_DIR: '/r', DBUS_SESSION_BUS_ADDRESS: 'x', SSH_AUTH_SOCK: 'y' };
  const env = { ...full };
  const session: Session = { platform: 'linux', uid, runtimeRoot, variables: () => assert.fail('not asked'), sshAgent };
  completeEnvironment(env, session);
  assert.deepEqual(env, full);
  const empty = {};
  completeEnvironment(empty, session);
  completeEnvironment(empty, { ...session, uid: uid + 1 });
  completeEnvironment(empty, { ...session, platform: 'win32' });
  completeEnvironment(empty, { ...session, platform: 'darwin', sshAgent: () => '\n' });
  assert.deepEqual(empty, {});
  const noSystemd: NodeJS.ProcessEnv = { XDG_RUNTIME_DIR: runtimeRoot };
  completeEnvironment(noSystemd, { ...session, variables: () => { throw new Error('systemctl: not found'); } });
  assert.deepEqual(noSystemd, { XDG_RUNTIME_DIR: runtimeRoot });
});

test('macOS: the SSH agent and the programs of Homebrew are found again', () => {
  const session: Session = { platform: 'darwin', uid, runtimeRoot: '/none', variables: () => assert.fail('not asked'), sshAgent: () => '/private/tmp/agent\n' };
  const env: NodeJS.ProcessEnv = { PATH: '/usr/local/bin:/usr/bin' };
  completeEnvironment(env, session);
  assert.deepEqual(env, { PATH: '/usr/local/bin:/usr/bin:/opt/homebrew/bin', SSH_AUTH_SOCK: '/private/tmp/agent' });
  completeEnvironment(env, { ...session, sshAgent }); // set already
  const none = {};
  completeEnvironment(none, { ...session, sshAgent: () => { throw new Error('launchctl'); } });
  assert.deepEqual(none, {});
});

test('macOS and Windows keep everything in one folder of the person', () => {
  const home = path.join(path.sep, 'home', 'eva');
  assert.equal(resolvePaths({ XDG_CONFIG_HOME: '/x' }, home, 'darwin').config, path.join(home, 'Library/Application Support/wp-assistant'));
  // not in AppData, which looks different for programs that Claude Desktop has started
  const windows = resolvePaths({ APPDATA: 'x', LOCALAPPDATA: 'y' }, home, 'win32');
  assert.deepEqual(windows, { config: path.join(home, '.wp-assistant'), data: path.join(home, '.wp-assistant'), runtime: path.join(home, '.wp-assistant/run') });
});
