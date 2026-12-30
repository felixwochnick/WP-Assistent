/** How this program is started again: as the built executable or as a script with Node. */
import path from 'node:path';
import * as sea from 'node:sea';

export function self(): string[] {
  return sea.isSea() ? [process.execPath] : [process.execPath, path.resolve(process.argv[1] ?? '')];
}

/**
 * What other programs (Claude, the start of the computer) are told to start. Inside the desktop app that is the app: it
 * passes "mcp-stdio" and "serve" on to this program, whose own place may change with every start (AppImage).
 */
export function launcher(env: NodeJS.ProcessEnv = process.env): string[] {
  return env.WP_ASSISTANT_APP ? [env.WP_ASSISTANT_APP] : self();
}
