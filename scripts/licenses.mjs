import fs from 'node:fs';
import path from 'node:path';

/** Packages that name their license, but do not contain its text. */
const MISSING = { '@iconify-json/lucide': new URL('licenses/lucide.txt', import.meta.url) };

/** The licenses of the npm packages that these files belong to, one text per package. */
export function licensesOf(files) {
  const folders = files.map((f) => /^(.*node_modules[/\\](?:@[^/\\]+[/\\])?[^/\\]+)[/\\]/.exec(f)?.[1]).filter(Boolean);
  return [...new Set(folders.map((f) => path.normalize(f)))].sort().map((dir) => {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying)([._-]|$)/i.test(f)).map((f) => path.join(dir, f));
    if (!files.length && MISSING[pkg.name]) files.push(MISSING[pkg.name]);
    const text = files.map((f) => fs.readFileSync(f, 'utf8').trim()).join('\n\n') || `License: ${pkg.license}`;
    return `${pkg.name} ${pkg.version} (${pkg.license ?? '?'})\n${'-'.repeat(60)}\n${text}\n`;
  });
}
