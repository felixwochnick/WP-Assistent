/** What a person does in the window of the app: finds things by their names, clicks and types. Used by the drivers of each system. */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BUTTONS = '[role=dialog] button, main button, main a, nav a';
const FIELDS = 'main input, [role=dialog] input';

/** js(fn, ...args) runs a function in the window; click(element) and type(element, text) take what it returned. */
export function usable({ js, click, type }) {
  /** Waits until it gives something. */
  const until = async (what, fn, ...args) => {
    for (const end = Date.now() + 20_000; Date.now() < end; await sleep(100)) {
      const value = await js(fn, ...args);
      if (value) return value;
    }
    throw new Error(`not found: ${what}\n${await js(() => document.body.innerText)}`);
  };
  /** What is visible and has this name. */
  const find = (kind, name) =>
    until(name, (kind, name) => {
      // The first line: a label can go on with an explanation.
      const text = (e) => (e.getAttribute('aria-label') ?? (e.labels?.length ? e.labels[0].innerText : e.innerText)).trim().split('\n')[0].replace(/\*$/, '').trim();
      return [...document.querySelectorAll(kind)].find((e) => e.getClientRects().length && !e.disabled && text(e) === name);
    }, kind, name);
  return {
    js,
    until,
    click: async (name) => click(await find(BUTTONS, name)),
    type: async (name, text) => type(await find(FIELDS, name), text),
    see: (text) => until(text, (text) => document.body.innerText.includes(text), text),
  };
}
