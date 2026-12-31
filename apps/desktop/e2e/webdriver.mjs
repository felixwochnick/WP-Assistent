/** Linux: the real window of the app, with just enough of the WebDriver protocol (Debian/Ubuntu: webkit2gtk-driver). */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { usable } from './window.mjs';

const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const PORT = 4488;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startApp(binary, env = process.env) {
  // What the driver does not say itself: the app opens its webview for it only with these (see tauri-driver).
  const driver = spawn('WebKitWebDriver', [`--port=${PORT}`], { env: { ...env, TAURI_AUTOMATION: 'true', TAURI_WEBVIEW_AUTOMATION: 'true' }, stdio: ['ignore', 'inherit', 'inherit'] });
  const send = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    const { value } = await res.json();
    if (value?.error) throw new Error(`${value.error}: ${value.message}`);
    return value;
  };
  for (let i = 0; ; i++) {
    try {
      await send('GET', '/status');
      break;
    } catch (err) {
      if (i > 100) throw err;
      await sleep(50);
    }
  }
  const { sessionId } = await send('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary, args: [] } } } });
  const at = `/session/${sessionId}`;

  return {
    ...usable({
      js: (fn, ...args) => send('POST', `${at}/execute/sync`, { script: `return (${fn}).apply(null, arguments)`, args }),
      click: (element) => send('POST', `${at}/element/${element[ELEMENT]}/click`, {}),
      type: (element, text) => send('POST', `${at}/element/${element[ELEMENT]}/value`, { text }),
    }),
    screenshot: async (file) => fs.writeFileSync(file, Buffer.from(await send('GET', `${at}/screenshot`), 'base64')),
    stop: async () => {
      await send('DELETE', at).catch(() => {});
      driver.kill();
    },
  };
}
