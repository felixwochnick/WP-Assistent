/** Questions on the command line. */
import readline from 'node:readline';
import { agentShell } from './agents.js';
import { UserError } from './errors.js';

/** One reader for all questions, so that answers from a pipe are not lost between two questions. */
export class Terminal {
  private rl: readline.Interface | undefined;
  private lines: AsyncIterator<string> | undefined;
  private muted = false;

  private async next(question: string, hidden = false): Promise<string> {
    if (!this.rl) {
      const tty = process.stdin.isTTY === true;
      this.rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: tty });
      // Typed characters are echoed by readline itself: keep them back while a password is typed.
      const echo = this.rl as unknown as { _writeToOutput(s: string): void };
      const write = echo._writeToOutput.bind(this.rl);
      echo._writeToOutput = (s) => {
        if (!this.muted) write(s);
      };
      this.lines = this.rl[Symbol.asyncIterator]();
    }
    process.stderr.write(question);
    this.muted = hidden;
    const { value, done } = await this.lines!.next();
    this.muted = false;
    if (hidden) process.stderr.write('\n');
    if (done) throw new UserError('Abgebrochen.');
    return value;
  }

  async confirm(question: string): Promise<boolean> {
    return /^(j|ja|y|yes)$/i.test((await this.next(`${question} [j/N] `)).trim());
  }

  /**
   * For what only a person may decide, e.g. to allow changes on a live site: many agents can run commands themselves, and
   * they would also find a way to answer a question that comes through a pipe. This keeps it from happening in passing; an
   * agent with the rights of the user could still get around it on purpose.
   */
  async person(question: string): Promise<boolean> {
    this.needsPerson();
    return this.confirm(question);
  }

  /** Throws when nobody could answer `person`. `otherwise`: what is possible without a person. */
  needsPerson(otherwise = ''): void {
    const agent = agentShell(process.env);
    if (agent) throw new UserError(`Das entscheidet ein Mensch, nicht ein Agent (${agent}). Mach es in der App oder in einem eigenen Terminal.${otherwise}`);
    if (!process.stdin.isTTY || !process.stderr.isTTY) throw new UserError(`Das muss jemand in einem Terminal bestätigen. Über eine Pipe oder mit --yes geht es nicht.${otherwise}`);
  }

  password(question: string): Promise<string> {
    return this.next(question, true);
  }

  close(): void {
    this.rl?.close();
  }
}
