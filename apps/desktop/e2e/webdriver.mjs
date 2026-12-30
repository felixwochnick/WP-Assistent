/** Just enough of the WebDriver protocol to use the real window of the app: WebKitWebDriver (Debian/Ubuntu: webkit2gtk-driver). */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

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

  /** Runs a function in the window. */
  const js = (fn, ...args) => send('POST', `${at}/execute/sync`, { script: `return (${fn}).apply(null, arguments)`, args });
  /** Waits until it gives something. */
  const until = async (what, fn, ...args) => {
    for (const end = Date.now() + 30_000; Date.now() < end; await sleep(100)) {
      const value = await js(fn, ...args);
      if (value) return value;
    }
    throw new Error(`not found: ${what}\n${await js(() => document.body.innerText)}`);
  };
  /** A visible button, link, radio button … with this name. */
  const control = (name) =>
    until(name, (name) => {
      const text = (e) => (e.getAttribute('aria-label') ?? (e.labels?.length ? e.labels[0].innerText : e.innerText)).trim();
      const all = [...document.querySelectorAll('[role=dialog] button, main button, main a, main input, nav a')];
      return all.filter((e) => e.getClientRects().length && !e.disabled).find((e) => text(e) === name || text(e).replace(/\*$/, '').trim() === name);
    }, name);
  const element = async (name, action, body) => send('POST', `${at}/element/${(await control(name))[ELEMENT]}/${action}`, body ?? {});

  return {
    js,
    until,
    click: (name) => element(name, 'click'),
    type: async (name, text) => {
      await element(name, 'clear');
      await element(name, 'value', { text });
    },
    see: (text) => until(text, (text) => document.body.innerText.includes(text), text),
    screenshot: async (file) => fs.writeFileSync(file, Buffer.from(await send('GET', `${at}/screenshot`), 'base64')),
    stop: async () => {
      await send('DELETE', at).catch(() => {});
      driver.kill();
    },
  };
}
