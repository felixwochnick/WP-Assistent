/** Windows: the real window of the app. Its WebView2 is an Edge, which can be driven like a browser. */
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { usable } from './window.mjs';

const PORT = 4489;
/** For the whole computer: a program with the rights of an administrator, as in CI, ignores WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS and the settings of the user. */
const ARGUMENTS = 'HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments';

export async function startApp(binary, env = process.env) {
  execFileSync('reg', ['add', ARGUMENTS, '/v', path.basename(binary), '/d', `--remote-debugging-port=${PORT}`, '/f'], { stdio: 'ignore' });
  const app = spawn(binary, { env, stdio: 'ignore' });
  let page;
  for (const end = Date.now() + 60_000; !page; await new Promise((r) => setTimeout(r, 200))) {
    if (app.exitCode !== null) throw new Error(`the app has ended with code ${app.exitCode}`);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch((err) => {
      if (Date.now() > end) throw err;
    });
    page = browser?.contexts()[0]?.pages()[0];
    if (!page) await browser?.close();
  }
  await page.waitForURL((url) => url.protocol !== 'about:'); // the window starts empty
  // As with WebDriver: an element comes back as something that can be used, everything else as its value. The text of the
  // function, because `args` are its arguments one by one.
  const js = async (fn, ...args) => {
    const handle = await page.evaluateHandle(`(${fn}).apply(null, ${JSON.stringify(args)})`);
    return handle.asElement() ?? handle.jsonValue();
  };
  return {
    app,
    ...usable({ js, click: (element) => element.click(), type: (element, text) => element.fill(text) }),
    screenshot: (file) => page.screenshot({ path: file }),
    stop: async () => void app.kill(),
  };
}
