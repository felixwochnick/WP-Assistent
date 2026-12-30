import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { completeEnvironment, type Session } from '../src/environment.js';
import { resolvePaths } from '../src/paths.js';
import { tempDir } from './helpers.js';

const uid = process.getuid!();

test('started by Claude Desktop, the program finds what a terminal has', (t) => {
  const runtimeRoot = tempDir(t);
  const runtime = path.join(runtimeRoot, String(uid));
  fs.mkdirSync(runtime);
  fs.writeFileSync(path.join(runtime, 'bus'), '');
  const variables = "HOME=/x\nSSH_AUTH_SOCK=/run/agent\nPATH=/evil\nWAYLAND_DISPLAY=wayland-0\nDISPLAY=$'a\\nb'\nXDG_DATA_HOME=\n";
  const session: Session = { platform: 'linux', uid, runtimeRoot, variables: () => variables };
  const env: NodeJS.ProcessEnv = { HOME: '/home/eva', PATH: '/usr/bin' };
  completeEnvironment(env, session);
  assert.deepEqual(env, {
    HOME: '/home/eva', PATH: '/usr/bin', XDG_RUNTIME_DIR: runtime, DBUS_SESSION_BUS_ADDRESS: `unix:path=${runtime}/bus`, SSH_AUTH_SOCK: '/run/agent', WAYLAND_DISPLAY: 'wayland-0',
  });
  // the same folder as in a terminal: otherwise there are two services, and locks do not hold
  assert.equal(resolvePaths(env, '/home/eva', 'linux').runtime, resolvePaths({ XDG_RUNTIME_DIR: runtime }, '/home/eva', 'linux').runtime);
});

test('nothing that is set is changed, and nothing is needed', (t) => {
  const runtimeRoot = tempDir(t);
  const full = { XDG_RUNTIME_DIR: '/r', DBUS_SESSION_BUS_ADDRESS: 'x', SSH_AUTH_SOCK: 'y' };
  const env = { ...full };
  const session: Session = { platform: 'linux', uid, runtimeRoot, variables: () => assert.fail('not asked') };
  completeEnvironment(env, session);
  assert.deepEqual(env, full);
  const empty = {};
  completeEnvironment(empty, session);
  completeEnvironment(empty, { ...session, uid: uid + 1 });
  completeEnvironment(empty, { ...session, platform: 'darwin' });
  assert.deepEqual(empty, {});
  const noSystemd: NodeJS.ProcessEnv = { XDG_RUNTIME_DIR: runtimeRoot };
  completeEnvironment(noSystemd, { ...session, variables: () => { throw new Error('systemctl: not found'); } });
  assert.deepEqual(noSystemd, { XDG_RUNTIME_DIR: runtimeRoot });
});
