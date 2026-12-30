/* Entry of the single-file bundle (scripts/build-companion.mjs). */
import { main } from '../apps/server/src/main.ts';

main(process.argv.slice(2)).then((code) => {
  if (code >= 0) process.exit(code);
});
