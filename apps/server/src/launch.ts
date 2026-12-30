/** How this program is started again: as the built executable or as a script with Node. */
import path from 'node:path';
import * as sea from 'node:sea';

export function self(): string[] {
  return sea.isSea() ? [process.execPath] : [process.execPath, path.resolve(process.argv[1] ?? '')];
}
