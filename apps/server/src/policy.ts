/** Which WP-CLI arguments are allowed for reading and for changing a site. */
import { RefusedError } from './errors.js';
import { quote } from './quote.js';

/** Global options that lead WP-CLI to another site or server ("blog" is an old name of "url"). */
const REDIRECTS = new Set(['ssh', 'ssh-args', 'http', 'path', 'url', 'blog', 'alias']);
/** Options that run code or ask for input. */
const NOT_FOR_READING = new Set(['exec', 'require', 'prompt']);

/**
 * Commands that only read. Missing on purpose: `config get` prints the database password and the secret keys, `db search`
 * finds password hashes and sessions in the tables of the users.
 */
const READ_COMMANDS = new Set(
  `
  cli info, cli version, cli cmd-dump,
  comment count, comment get, comment list, comment status, comment meta get, comment meta list,
  core check-update, core is-installed, core verify-checksums, core version,
  cron event list, cron schedule list,
  db prefix, db size, db tables,
  help,
  language core list, language plugin list, language theme list,
  maintenance-mode is-active, maintenance-mode status,
  media image-size,
  menu list, menu item list, menu location list,
  option get, option list, option pluck,
  plugin get, plugin is-active, plugin is-installed, plugin list, plugin path, plugin search, plugin status, plugin verify-checksums,
  post exists, post get, post list, post meta get, post meta list, post meta pluck, post term list,
  post-type get, post-type list,
  rewrite list,
  role exists, role list, cap list,
  sidebar list, site list,
  taxonomy get, taxonomy list, term get, term list, term meta get, term meta list,
  theme get, theme is-active, theme is-installed, theme list, theme mod get, theme mod list, theme path, theme search, theme status,
  transient get, transient list, transient type,
  user get, user list, user list-caps, user meta get, user meta list, user term list,
  widget list
  `
    .split(',')
    .map((s) => s.trim()),
);

/**
 * The whole command is one argument for ssh. Linux allows 128 KB for that; Windows 32,767 characters for the complete line,
 * where a quotation mark and a backslash can count twice. The rest is for the options of ssh and the way to WP-CLI on the server.
 */
export function tooLong(line: string, platform = process.platform): boolean {
  return platform === 'win32' ? line.length + (line.match(/["\\]/g)?.length ?? 0) > 30_000 : Buffer.byteLength(line) > 120_000;
}

/** What `user get` and `user list` may show: not the password hash and the key for a new password. */
const USER_FIELDS = new Set('id login nicename email url registered status display_name roles first_name last_name nickname locale spam deleted'.split(' '));

/** Name of an option as WP-CLI reads it ("--no-url" also sets "url"), null for a plain argument. */
function optionName(arg: string): string | null {
  const m = /^--(?:no-)?([^=]*)/s.exec(arg);
  return m ? m[1]!.trim() : null;
}

/** The arguments without options, e.g. ["post", "meta", "get", "1"]. */
export function positionals(args: readonly string[]): string[] {
  return args.filter((a) => a !== '--' && !/^--./s.test(a));
}

export function isReadCommand(args: readonly string[]): boolean {
  const p = positionals(args);
  // Word by word: ["plugin list"] is not the command ["plugin", "list"].
  return [1, 2, 3].some((n) => p.length >= n && p.slice(0, n).every((w) => /^[a-z-]+$/.test(w)) && READ_COMMANDS.has(p.slice(0, n).join(' ')));
}

/** Throws a UserError when the arguments are not allowed. */
export function checkArgs(args: readonly string[], mode: 'read' | 'write'): void {
  if (tooLong(quote(args))) throw new RefusedError('The command is too long. Pass long content through stdin (wp_write) and use "-" in its place.', 'Der Befehl ist zu lang.');
  for (const arg of args) {
    const name = optionName(arg);
    if (name === null) continue;
    if (REDIRECTS.has(name)) throw new RefusedError(`The option --${name} is not allowed: the site is chosen with the "site" parameter.`, `Die Option --${name} ist nicht erlaubt.`);
    if (mode === 'read' && (NOT_FOR_READING.has(name) || arg === '--')) throw new RefusedError(`The option ${arg.split('=')[0]} is not allowed in wp_read.`, `Die Option ${arg.split('=')[0]} ist beim Lesen nicht erlaubt.`);
  }
  const command = positionals(args);
  if (!command.length) throw new RefusedError('The command is missing, e.g. ["plugin", "list"].', 'Der Befehl fehlt.');
  if (command[0]!.startsWith('@')) throw new RefusedError('WP-CLI aliases (@name) are not allowed: the site is chosen with the "site" parameter.', 'Kurznamen von WP-CLI (@name) sind nicht erlaubt.');
  if (mode === 'write') return;
  if (!isReadCommand(args)) throw new RefusedError(`"wp ${command.slice(0, 3).join(' ')}" is not one of the reading commands. Use wp_write if the user wants it.`, 'Dieser Befehl gehört nicht zu denen, die nur lesen.');
  if (command[0] === 'user') checkUserFields(args, command);
}

function checkUserFields(args: readonly string[], command: readonly string[]): void {
  const values = (...names: string[]) => args.flatMap((a) => (names.includes(optionName(a) ?? '') ? a.slice(a.indexOf('=') + 1).split(',') : [])).map((v) => v.trim());
  const fields = values('field', 'fields');
  if (command[1] === 'get' || command[1] === 'list') {
    const other = fields.filter((f) => !USER_FIELDS.has(f.toLowerCase().replace(/^user_/, '')));
    if (other.length) throw new RefusedError(`wp_read does not show ${other.join(', ')} of users. Allowed: ${[...USER_FIELDS].join(', ')}.`, `Diese Angaben zu Benutzern gibt es beim Lesen nicht: ${other.join(', ')}.`);
  }
  if (command[1] === 'meta') {
    const keys = command[2] === 'list' ? values('keys') : command.slice(4);
    if (!keys.length) throw new RefusedError('Name the values that you need: ["user", "meta", "list", "1", "--keys=nickname,description"]. The complete list contains sessions and application passwords.', 'Die ganze Liste zu einem Benutzer enthält auch Zugänge und gibt es deshalb nicht.');
    if (keys.some((k) => SECRET.test(k))) throw new RefusedError('wp_read does not show passwords, keys or sessions of users.', 'Passwörter, Schlüssel und Sitzungen von Benutzern gibt es beim Lesen nicht.');
  }
}

/** Names of values that nobody should see. */
const SECRET = /pass|pwd|secret|token|session|private|licen[cs]e|auth(?!or)|credential|salt|nonce|api_?key|(^|[^a-z])key$|[a-z]Key$/i;

/** Settings of plugins are often one JSON value: the names in it stay, secret values do not. */
function maskJson(text: string): string {
  if (!/^\s*[[{]/.test(text)) return text;
  try {
    return JSON.stringify(JSON.parse(text), (name, value: unknown) => (SECRET.test(name) && value !== null && typeof value !== 'object' ? '***' : value));
  } catch {
    return SECRET.test(text) ? '***' : text;
  }
}

/** The arguments as they may stand in the log. */
export function maskSecrets(args: readonly string[]): string[] {
  let secretBefore = false;
  return args.map((arg) => {
    const option = /^(--[^=]+)=/s.exec(arg);
    if (option) return SECRET.test(option[1]!) ? `${option[1]}=***` : `${option[1]}=${maskJson(arg.slice(option[1]!.length + 1))}`;
    if (/^--/.test(arg)) return arg;
    if (secretBefore) return '***';
    const masked = maskJson(arg);
    secretBefore = masked === arg && SECRET.test(arg);
    return masked;
  });
}
