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
    for (const end = Date.now() + 15_000; Date.now() < end; await sleep(100)) {
      const value = await js(fn, ...args);
      if (value) return value;
    }
    throw new Error(`not found: ${what}\n${await js(() => document.body.innerText)}`);
  };
  const BUTTONS = '[role=dialog] button, main button, main a, nav a';
  const FIELDS = 'main input, [role=dialog] input';
  /** What is visible and has this name. */
  const act = async (kind, name, action, body = {}) => {
    const found = await until(name, (kind, name) => {
      // The first line: a label can go on with an explanation.
      const text = (e) => (e.getAttribute('aria-label') ?? (e.labels?.length ? e.labels[0].innerText : e.innerText)).trim().split('\n')[0].replace(/\*$/, '').trim();
      return [...document.querySelectorAll(kind)].find((e) => e.getClientRects().length && !e.disabled && text(e) === name);
    }, kind, name);
    return send('POST', `${at}/element/${found[ELEMENT]}/${action}`, body);
  };

  return {
    js,
    until,
    click: (name) => act(BUTTONS, name, 'click'),
    type: (name, text) => act(FIELDS, name, 'value', { text }),
    see: (text) => until(text, (text) => document.body.innerText.includes(text), text),
    screenshot: async (file) => fs.writeFileSync(file, Buffer.from(await send('GET', `${at}/screenshot`), 'base64')),
    stop: async () => {
      await send('DELETE', at).catch(() => {});
      driver.kill();
    },
  };
}
