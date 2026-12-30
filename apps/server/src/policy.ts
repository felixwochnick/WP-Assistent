/** Which WP-CLI arguments are allowed for reading and for changing a site. */
import { UserError } from './errors.js';

/** Global options that lead WP-CLI to another site or server ("blog" is an old name of "url"). */
const REDIRECTS = new Set(['ssh', 'ssh-args', 'http', 'path', 'url', 'blog', 'alias']);
/** Options that run code or ask for input. */
const NOT_FOR_READING = new Set(['exec', 'require', 'prompt']);

/** Commands that only read. `config get` is missing on purpose: it prints the database password and the secret keys. */
const READ_COMMANDS = new Set(
  `
  cli info, cli version, cli cmd-dump,
  comment count, comment get, comment list, comment status, comment meta get, comment meta list,
  core check-update, core is-installed, core verify-checksums, core version,
  cron event list, cron schedule list,
  db prefix, db search, db size, db tables,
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

/** One argument has to fit into the 128 KB that Linux allows. */
const MAX_ARG = 100_000;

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
  for (const arg of args) {
    if (arg.length > MAX_ARG) throw new UserError('An argument is too long. Pass long content through stdin (wp_write) and use "-" in its place.');
    const name = optionName(arg);
    if (name === null) continue;
    if (REDIRECTS.has(name)) throw new UserError(`The option --${name} is not allowed: the site is chosen with the "site" parameter.`);
    if (mode === 'read' && (NOT_FOR_READING.has(name) || arg === '--')) throw new UserError(`The option ${arg.split('=')[0]} is not allowed in wp_read.`);
  }
  const command = positionals(args);
  if (!command.length) throw new UserError('The command is missing, e.g. ["plugin", "list"].');
  if (command[0]!.startsWith('@')) throw new UserError('WP-CLI aliases (@name) are not allowed: the site is chosen with the "site" parameter.');
  if (mode === 'write') return;
  if (!isReadCommand(args)) throw new UserError(`"wp ${command.slice(0, 3).join(' ')}" is not one of the reading commands. Use wp_write if the user wants it.`);
  if (args.some((a) => /user_pass|user_activation_key|session_tokens/.test(a))) throw new UserError('wp_read does not return password hashes or sessions.');
}

const SECRET = /pass|secret|token|api_?key|private|license|auth|credential|salt/i;

/** The arguments as they may stand in the log. */
export function maskSecrets(args: readonly string[]): string[] {
  let secretBefore = false;
  return args.map((arg) => {
    const option = /^(--[^=]+)=/s.exec(arg);
    if (option) return SECRET.test(option[1]!) ? `${option[1]}=***` : arg;
    if (/^--/.test(arg)) return arg;
    if (secretBefore) return '***';
    secretBefore = SECRET.test(arg);
    return arg;
  });
}
