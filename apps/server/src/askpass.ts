/**
 * `ssh` starts this program (SSH_ASKPASS) when it needs a password and reads the answer from its output. So the password
 * goes from the keyring straight to ssh and never through the service.
 */
import fs from 'node:fs';
import { messageOf } from './errors.js';
import type { Keyring } from './keyring.js';

/** Which question may be answered; passed in the environment of ssh. */
export interface AskpassTarget {
  site: string;
  user: string;
  host: string;
  /** A file that is deleted with the answer: one connection gets the password once. */
  ticket: string;
}
export const ASKPASS_ENV = 'WP_ASSISTANT_ASKPASS';

/** Why ssh gets no answer; ssh.ts explains it. */
export const REASONS = { question: 'other question', missing: 'no password stored', refused: 'password refused' } as const;

/**
 * Is this the password question of exactly this server? ssh asks "user@host's password: " or, when the server words the
 * question itself, "(user@host) Password: ". Everything else gets no answer: the passphrase of a key, the question
 * whether an unknown server is trusted, and the password question of a jump host, which must not see this password.
 */
export function answerFor(prompt: string, target: Pick<AskpassTarget, 'user' | 'host'>): boolean {
  const login = `${target.user}@${target.host}`.toLowerCase();
  const text = prompt.trim().toLowerCase();
  if (text === `${login}'s password:`) return true;
  if (!text.startsWith(`(${login}) `)) return false;
  const question = text.slice(login.length + 3);
  return /password|passwort|kennwort/.test(question) && !/passphrase|new password|neues|yes\/no|code|token/.test(question);
}

function take(ticket: string): boolean {
  try {
    fs.unlinkSync(ticket);
    return true;
  } catch {
    return false;
  }
}

/**
 * Without an answer ssh has to be stopped (by main.ts), too: it would go on with an empty answer and with the next way to
 * log in, and every one of those is a failed login at the hosting provider, which locks the address after a few of them.
 */
export async function runAskpass(prompt: string, env: NodeJS.ProcessEnv, keyring: Keyring): Promise<{ code: number; out: string; error: string }> {
  try {
    const target = JSON.parse(env[ASKPASS_ENV] ?? '') as AskpassTarget;
    if (!answerFor(prompt, target)) return { code: 1, out: '', error: `wp-assistant: ${REASONS.question}` };
    const password = await keyring.get(target.site);
    if (password === null) return { code: 1, out: '', error: `wp-assistant: ${REASONS.missing}` };
    if (!take(target.ticket)) return { code: 1, out: '', error: `wp-assistant: ${REASONS.refused}` };
    return { code: 0, out: `${password}\n`, error: '' };
  } catch (err) {
    return { code: 1, out: '', error: `wp-assistant: ${messageOf(err)}` };
  }
}
