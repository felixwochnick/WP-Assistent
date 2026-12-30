/** An error whose message may be shown to the agent and to the person: it says what to do and contains no secrets. */
export class UserError extends Error {
  /** `german`: for the person, when the message itself is written for the agent. */
  constructor(message: string, readonly german: string = message) {
    super(message);
    this.name = 'UserError';
  }
}

/** WP-Assistent did not allow it: nothing was run. */
export class RefusedError extends UserError {
  constructor(message: string, german?: string) {
    super(message, german);
    this.name = 'RefusedError';
  }
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The message for the person. */
export function germanOf(err: unknown): string {
  return err instanceof UserError ? err.german : messageOf(err);
}
