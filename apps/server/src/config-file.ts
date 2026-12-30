/**
 * One entry in the configuration file of another program. Everything else in the file stays as it is, character by
 * character, with comments and formatting. The result is read again and compared: when anything besides our entry would
 * be different, or the file is not understood, both functions throw and nothing may be written.
 */
import { isDeepStrictEqual } from 'node:util';
import { createScanner, findNodeAtLocation, parse as parseJsonc, parseTree, type Node, type ParseError } from 'jsonc-parser';
import { parse as parseToml, stringify as stringifyToml } from 'smol-toml';

/** json: as the standard says · jsonc: with comments and trailing commas · toml */
export type Format = 'json' | 'jsonc' | 'toml';
export type Entry = Record<string, unknown>;

export const isObject = (v: unknown): v is Entry => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The TOML parser makes objects without a prototype, which never equal ordinary ones. */
function ordinary(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordinary);
  if (!isObject(value) || Object.getPrototypeOf(value) !== null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, ordinary(v)]));
}

function parse(text: string, format: Format): Entry {
  let data: unknown;
  if (format === 'toml') data = ordinary(parseToml(text));
  else if (!text.trim()) data = {};
  else if (format === 'json') data = JSON.parse(text);
  else {
    const errors: ParseError[] = [];
    data = parseJsonc(text, errors, { allowTrailingComma: true, allowEmptyContent: true }) ?? {};
    if (errors.length) throw new Error('not valid');
  }
  if (!isObject(data)) throw new Error('an object is needed');
  return data;
}

/** The object that holds the entry, undefined when it is not there. */
function holder(data: Entry, path: readonly string[], create = false): Entry | undefined {
  let at = data;
  for (const name of path.slice(0, -1)) {
    if (at[name] === undefined) {
      if (!create) return undefined;
      at[name] = {};
    }
    const next = at[name];
    if (!isObject(next)) throw new Error(`${name} is not an object`);
    at = next;
  }
  return at;
}

/** Without the objects around our entry that are empty: in TOML they vanish together with their last table. */
function withoutEmpty(data: Entry, path: readonly string[]): Entry {
  for (let depth = path.length - 1; depth > 0; depth--) {
    const parent = holder(data, path.slice(0, depth));
    const name = path[depth - 1]!;
    if (parent && isObject(parent[name]) && !Object.keys(parent[name]).length) delete parent[name];
  }
  return data;
}

export function readEntry(text: string, format: Format, path: readonly string[]): unknown {
  return holder(parse(text, format), path)?.[path.at(-1)!];
}

/** The text with the entry, or without it (`undefined`). */
export function writeEntry(text: string, format: Format, path: readonly string[], entry: Entry | undefined): string {
  if (readEntry(text, format, path) === undefined && entry === undefined) return text;
  const wanted = parse(text, format);
  if (entry) holder(wanted, path, true)![path.at(-1)!] = entry;
  else delete holder(wanted, path)![path.at(-1)!];
  const result = format === 'toml' ? editToml(text, path, entry) : editJson(text, path, entry);
  if (!isDeepStrictEqual(withoutEmpty(parse(result, format), path), withoutEmpty(wanted, path))) throw new Error('the entry is written in another way');
  return result;
}

const lineEnd = (text: string) => (/\r\n/.test(text) ? '\r\n' : '\n');

// ---------------------------------------------------------------------------------------------------------------- JSON

interface Edit {
  from: number;
  to: number;
  text: string;
}

function edited(text: string, edits: Edit[]): string {
  // From the end to the beginning, so that the places stay right; of two at the same place the first one comes first.
  return edits.reverse().sort((a, b) => b.from - a.from).reduce((t, e) => t.slice(0, e.from) + e.text + t.slice(e.to), text);
}

/** Where the comma behind a value is, -1 when there is none. */
function commaAfter(text: string, from: number): number {
  const scanner = createScanner(text, true);
  scanner.setPosition(from);
  scanner.scan();
  const at = scanner.getTokenOffset();
  return text[at] === ',' ? at : -1;
}

const end = (n: Node) => n.offset + n.length;

function editJson(text: string, path: readonly string[], entry: Entry | undefined): string {
  const eol = lineEnd(text);
  const unit = /^[ \t]*\{[ \t]*(?:\/\/[^\n]*)?\r?\n([ \t]+)\S/m.exec(text)?.[1] ?? '  ';
  const pretty = (value: unknown, indent: string) => JSON.stringify(value, null, unit).replaceAll('\n', eol + indent);
  const indentAt = (offset: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', offset - 1) + 1))![0];

  const root = parseTree(text, [], { allowTrailingComma: true, allowEmptyContent: true });
  if (!root) {
    const before = text.trim() ? text.replace(/\s*$/, eol) : '';
    return `${before}${pretty(path.reduceRight<unknown>((value, name) => ({ [name]: value }), entry), '')}${eol}`;
  }

  const old = findNodeAtLocation(root, [...path]);
  if (old && entry) {
    const compact = !text.slice(root.offset, end(root)).includes('\n');
    return edited(text, [{ from: old.offset, to: end(old), text: compact ? JSON.stringify(entry) : pretty(entry, indentAt(old.offset)) }]);
  }

  if (old) {
    const property = old.parent!;
    const siblings = property.parent!.children!;
    const before = text.slice(0, property.offset).search(/\s*$/);
    const comma = commaAfter(text, end(property));
    const edits = [{ from: before, to: comma < 0 ? end(property) : comma + 1, text: '' }];
    const previous = siblings[siblings.indexOf(property) - 1];
    if (comma < 0 && previous) {
      const at = commaAfter(text, end(previous));
      edits.push({ from: at, to: at + 1, text: '' });
    }
    return edited(text, edits);
  }

  // The deepest object that is there; what is missing below comes with the entry.
  let depth = path.length - 1;
  while (depth > 0 && !findNodeAtLocation(root, path.slice(0, depth))) depth--;
  const parent = depth ? findNodeAtLocation(root, path.slice(0, depth))! : root;
  const value = path.slice(depth + 1).reduceRight<unknown>((v, name) => ({ [name]: v }), entry);
  const name = JSON.stringify(path[depth]);
  const close = end(parent) - 1;
  const inside = text.slice(parent.offset + 1, close);
  const at = parent.offset + 1 + inside.trimEnd().length;
  const last = parent.children?.at(-1);
  const comma = last ? commaAfter(text, end(last)) : -1;
  if (last && !inside.includes('\n')) return edited(text, [{ from: at, to: at, text: `${comma < 0 ? ', ' : ' '}${name}: ${JSON.stringify(value)}${comma < 0 ? '' : ','}` }]);

  const outer = indentAt(parent.offset);
  const inner = last && text.slice(0, last.offset).endsWith(indentAt(last.offset)) ? indentAt(last.offset) : outer + unit;
  return edited(text, [
    ...(last && comma < 0 ? [{ from: end(last), to: end(last), text: ',' }] : []),
    { from: at, to: last ? at : close, text: `${eol}${inner}${name}: ${pretty(value, inner)}${comma < 0 ? '' : ','}${last ? '' : eol + outer}` },
  ]);
}

// ---------------------------------------------------------------------------------------------------------------- TOML

/** The name of a table from its header line, null when the line is none. */
function header(line: string): string[] | null {
  if (!/^\s*\[/.test(line)) return null;
  const names: string[] = [];
  try {
    let at: unknown = parseToml(line);
    while (isObject(at) || Array.isArray(at)) {
      const [name] = Object.keys(at);
      if (name === undefined) break;
      if (isObject(at)) names.push(name);
      at = (at as Entry)[name];
    }
    return names;
  } catch {
    return null;
  }
}

/**
 * Takes out our table with its sub tables and puts the new one where it stood, otherwise at the end. A table ends with its
 * last value: comments below it are not ours, for example a table that somebody has switched off that way.
 */
function editToml(text: string, path: readonly string[], entry: Entry | undefined): string {
  const eol = lineEnd(text);
  const table = entry ? stringifyToml(path.reduceRight<Entry>((value, name) => ({ [name]: value }), entry)).trim().replaceAll('\n', eol) + eol : '';
  const lines = text.split(/(?<=\n)/);
  const blank = (line: string) => !line.trim();
  const headers: { line: number; ours: boolean }[] = [];
  let quotes: string | null = null; // inside a string over several lines
  lines.forEach((line, i) => {
    const names = quotes ? null : header(line);
    if (names) headers.push({ line: i, ours: path.every((name, n) => names[n] === name) });
    if (!quotes && /^\s*#/.test(line)) return;
    for (const [mark] of line.matchAll(/"""|'''/g)) quotes = quotes === mark ? null : (quotes ?? mark);
  });

  const parts: string[] = [];
  let from = 0;
  let placed = false;
  headers.forEach(({ line, ours }, i) => {
    if (!ours) return;
    let to = headers[i + 1]?.line ?? lines.length;
    while (/^\s*(#|$)/.test(lines[to - 1]!)) to--;
    parts.push(...lines.slice(from, line));
    if (!placed && table) parts.push(table);
    else if (blank(parts.at(-1) ?? '') && blank(lines[to] ?? '')) {
      // Of the two empty lines around it only one stays, at the end of the file none.
      if (to < lines.length) to++;
      else parts.pop();
    }
    placed = true;
    from = to;
  });
  parts.push(...lines.slice(from));
  const result = parts.join('');
  if (placed) return result;
  return result ? `${result}${result.endsWith('\n') ? '' : eol}${eol}${table}` : table;
}
