/** How this program is started again: as the built executable or as a script with Node. */
import path from 'node:path';
import * as sea from 'node:sea';

export function self(): string[] {
  return sea.isSea() ? [process.execPath] : [process.execPath, path.resolve(process.argv[1] ?? '')];
}

/**
 * What agents are told to start. On Linux that is the desktop app, when this program belongs to one: the app passes
 * "mcp-stdio" and "serve" on to this program, whose own place changes with every start of an AppImage. On macOS and Windows
 * this program stays where the app was installed.
 */
export function launcher(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string[] {
  return platform === 'linux' && env.WP_ASSISTANT_APP ? [env.WP_ASSISTANT_APP] : self();
}
