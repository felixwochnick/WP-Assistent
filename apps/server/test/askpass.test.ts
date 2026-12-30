import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerFor, ASKPASS_ENV, runAskpass } from '../src/askpass.js';

const target = { site: 's', user: 'web', host: 'example.org' };

test('answers only the password question of its own server', () => {
  for (const yes of ["web@example.org's password: ", '(web@example.org) Password: ', '(web@example.org) Passwort: ', '(web@Example.org) web@host password:']) {
    assert.equal(answerFor(yes, target), true, yes);
  }
  for (const no of [
    "web@jump.example.org's password: ", "root@example.org's password: ", '(web@other.org) Password: ', "Enter passphrase for key '/home/x/.ssh/id': ",
    "The authenticity of host 'example.org' can't be established.\nAre you sure you want to continue connecting (yes/no/[fingerprint])? ",
    '(web@example.org) Verification code: ', '(web@example.org) New password: ', 'Password: ', '',
  ]) assert.equal(answerFor(no, target), false, no);
});

test('prints the password for ssh, or nothing', async () => {
  const keyring = { get: async (id: string) => (id === 's' ? 'geheim' : null), set: async () => {}, delete: async () => {} };
  const env = { [ASKPASS_ENV]: JSON.stringify(target) };
  assert.deepEqual(await runAskpass("web@example.org's password: ", env, keyring), { code: 0, out: 'geheim\n', error: '' });
  for (const [prompt, e] of [['x', env], ["web@example.org's password: ", {}], ["web@example.org's password: ", { [ASKPASS_ENV]: JSON.stringify({ ...target, site: 'z' }) }]] as const) {
    const r = await runAskpass(prompt, e, keyring);
    assert.equal(r.code, 1);
    assert.equal(r.out, '');
  }
});
