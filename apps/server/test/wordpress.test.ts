import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Site } from '../src/config.js';
import { SshError, type Ssh } from '../src/ssh.js';
import { WordPress } from '../src/wordpress.js';

const site = { id: 'shop', name: 'Shop', ssh: { host: 'shop.invalid', auth: 'password' }, wp: { path: '/x', command: ['wp'] } } as Site;

test('when the login is refused, it is not tried once per command: hosting providers lock out addresses after a few', async () => {
  let logins = 0;
  const ssh = {
    exec: async () => {
      logins++;
      throw new SshError('login', 'refused');
    },
  } as unknown as Ssh;
  const wordpress = new WordPress(ssh);
  for (const look of [() => wordpress.check(site), () => wordpress.extensions(site)]) {
    logins = 0;
    await assert.rejects(look(), /refused/);
    assert.equal(logins, 1);
  }
});
