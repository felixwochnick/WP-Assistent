import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { answerFor, ASKPASS_ENV, runAskpass } from '../src/askpass.js';
import { tempDir } from './helpers.js';

const target = { site: 's', user: 'web', host: 'example.org' };
const question = "web@example.org's password: ";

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

test('prints the password for ssh once, or nothing', async (t) => {
  const ticket = path.join(tempDir(t), 'ticket');
  const keyring = { get: async (id: string) => (id === 's' ? 'geheim' : null), set: async () => {}, delete: async () => {} };
  const env = (change = {}) => ({ [ASKPASS_ENV]: JSON.stringify({ ...target, ticket, ...change }) });
  fs.writeFileSync(ticket, '');
  for (const [prompt, e] of [['x', env()], [question, {}], [question, env({ site: 'z' })], [question, env({ ticket: `${ticket}2` })]] as const) {
    const r = await runAskpass(prompt, e, keyring);
    assert.deepEqual([r.code, r.out], [1, '']);
  }
  assert.deepEqual(await runAskpass(question, env(), keyring), { code: 0, out: 'geheim\n', error: '' });
  assert.deepEqual(await runAskpass('(web@example.org) Password: ', env(), keyring), { code: 1, out: '', error: 'wp-assistant: password refused' });
});
