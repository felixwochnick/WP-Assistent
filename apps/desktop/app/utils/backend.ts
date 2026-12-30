/**
 * Calls into the Rust side of the app (src-tauri/src/lib.rs). Outside of Tauri (`nuxt dev` in a browser, UI tests) a
 * simulated backend answers instead, so the window can be developed and checked without the app.
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { ActionInput, ActionName, ActionOutput, Answer } from '../../../server/src/api'

export type SshProblem = NonNullable<Extract<Answer<unknown>, { ok: false }>['problem']>

export interface ServerStatus {
  state: 'starting' | 'running' | 'error' | 'stopped'
  url: string | null
  code: string | null
  message: string | null
}

export interface AppInfo {
  version: string
  log_dir: string | null
  /** There is an icon in the tray; otherwise closing the window only minimizes it. */
  tray: boolean
}

/** What src-tauri/src/lib.rs offers. */
export interface Commands {
  server_status: { args?: undefined, result: ServerStatus }
  restart_server: { args?: undefined, result: null }
  app_info: { args?: undefined, result: AppInfo }
  open_external: { args: { url: string }, result: null }
  open_folder: { args: { path: string }, result: null }
  pick_folder: { args: { title: string }, result: string | null }
  pick_key: { args: { title: string }, result: string | null }
  quit_app: { args?: undefined, result: null }
  api: { args: { action: string, input: unknown }, result: Answer<unknown> }
}

export const inTauri = () => '__TAURI_INTERNALS__' in window

export async function call<K extends keyof Commands>(command: K, ...[args]: undefined extends Commands[K]['args'] ? [] : [Commands[K]['args']]): Promise<Commands[K]['result']> {
  if (inTauri()) return invoke(command, args)
  const { mockCall } = await import('./mock-backend')
  return mockCall(command, args)
}

export async function onServerStatus(handler: (status: ServerStatus) => void): Promise<void> {
  if (inTauri()) await listen<ServerStatus>('server-status', e => handler(e.payload))
  else (await import('./mock-backend')).mockListen(handler)
}

/** An answer of the service that something did not work. Its message is for the person. */
export class ServiceError extends Error {
  constructor(message: string, readonly problem?: SshProblem) {
    super(message)
  }
}

/** Asks the local service, see apps/server/src/api.ts. */
export async function ask<K extends ActionName>(action: K, ...[input]: undefined extends ActionInput<K> ? [] : [ActionInput<K>]): Promise<ActionOutput<K>> {
  const answer = await call('api', { action, input: input ?? null })
  if (!answer.ok) throw new ServiceError(answer.error, answer.problem)
  return answer.value as ActionOutput<K>
}

/** Text of a failed call (Tauri rejects with a string). */
export const errorText = (err: unknown) => (typeof err === 'string' ? err : err instanceof Error ? err.message : String(err))
