/**
 * Turns a list of arguments into one line for the login shell of a server, so that every argument arrives unchanged and
 * nothing in it is run.
 *
 * ssh always hands the command to the user's login shell, and that is not always a POSIX shell. In fish a backslash
 * inside '…' escapes the next character, so the usual '\'' would let an argument like \' break out. Therefore quotes and
 * backslashes never stand inside '…': they are written as "'" and "\\", which sh, bash, zsh and fish read alike. For
 * shells that differ further (csh) the connection check compares a sample (see WordPress.check).
 */
import { UserError } from './errors.js';

/** "=" and "%" at the beginning mean something in zsh (=ls) and fish (%self). */
const SAFE = /^(?![=%])[A-Za-z0-9_@%+=:,./-]+$/;

export function quoteArg(arg: string): string {
  if (arg.includes('\0')) throw new UserError('An argument contains a NUL character.', 'Der Befehl enthält ein ungültiges Zeichen.');
  if (arg === '') return "''";
  if (SAFE.test(arg)) return arg;
  return arg.replace(/'+|\\+|[^'\\]+/g, (part) => {
    if (part[0] === "'") return `"${part}"`;
    if (part[0] === '\\') return `"${part.replaceAll('\\', '\\\\')}"`;
    return `'${part}'`;
  });
}

export function quote(args: readonly string[]): string {
  return args.map(quoteArg).join(' ');
}

/** Characters that shells treat specially; a server must return them unchanged. */
export const QUOTE_SAMPLE = `a'b\\c\\'d"$HOME \`x\` $(x) !! {a,b} * ~ \n ü;&|<>#`;
