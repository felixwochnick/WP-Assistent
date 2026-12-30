/**
 * `ssh` starts this program (SSH_ASKPASS) when it needs a password and reads the answer from its output. So the password
 * goes from the keyring straight to ssh and never through the service.
 */
import { messageOf } from './errors.js';
import type { Keyring } from './keyring.js';

/** Which question may be answered; passed in the environment of ssh. */
export interface AskpassTarget {
  site: string;
  user: string;
  host: string;
}
export const ASKPASS_ENV = 'WP_ASSISTANT_ASKPASS';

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

export async function runAskpass(prompt: string, env: NodeJS.ProcessEnv, keyring: Keyring): Promise<{ code: number; out: string; error: string }> {
  try {
    const target = JSON.parse(env[ASKPASS_ENV] ?? '') as AskpassTarget;
    if (!answerFor(prompt, target)) return { code: 1, out: '', error: 'wp-assistant: this question is not answered automatically' };
    const password = await keyring.get(target.site);
    if (password === null) return { code: 1, out: '', error: 'wp-assistant: no password stored' };
    return { code: 0, out: `${password}\n`, error: '' };
  } catch (err) {
    return { code: 1, out: '', error: `wp-assistant: ${messageOf(err)}` };
  }
}
