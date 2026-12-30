import { runAskpass } from './askpass.js';
import { systemKeyring } from './keyring.js';

const [command, ...rest] = process.argv.slice(2);
if (command === 'askpass') {
  const r = await runAskpass(rest[0] ?? '', process.env, systemKeyring());
  if (r.error) process.stderr.write(`${r.error}\n`);
  process.stdout.write(r.out);
  process.exitCode = r.code;
}
