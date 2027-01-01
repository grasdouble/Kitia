import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

import { createComponentRouter } from '../../../test/router-fixture.mjs';

// What the page does around the terminal. `test/site.test.mjs` runs the dashboard itself in a browser.

const fake = '\0fake-terminal';
const vite = await createServer({
  configFile: fileURLToPath(new URL('../../../vite.config.mts', import.meta.url)),
  logLevel: 'silent',
  server: { middlewareMode: true },
  appType: 'custom',
  plugins: [
    {
      name: 'kitia-fake-terminal',
      enforce: 'pre',
      resolveId: (id) => (id === './browserTerminal' ? fake : undefined),
      load: (id) =>
        id === fake ? 'export const openDemo = (...args) => globalThis.openFakeDemo(...args);' : undefined,
    },
  ],
});
after(() => vite.close());

async function page(t, { roomy = true } = {}) {
  const { window } = new JSDOM('<div id="root"></div>', { url: 'https://kitia.test/demo' });
  const terminals = [];
  const query = Object.assign(new window.EventTarget(), { matches: roomy });
  window.matchMedia = () => query;
  window.scrollTo = () => {};
  const globals = {
    window,
    self: window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    history: window.history,
    sessionStorage: window.sessionStorage,
    addEventListener: window.addEventListener.bind(window),
    removeEventListener: window.removeEventListener.bind(window),
    scrollTo: window.scrollTo,
    IS_REACT_ACT_ENVIRONMENT: true,
    openFakeDemo: (_container, signal) => {
      const [opened, ended] = [Promise.withResolvers(), Promise.withResolvers()];
      terminals.push({ signal, opened, ended, typed: [] });
      return opened.promise;
    },
  };
  const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { TuiDemo } = await vite.ssrLoadModule('/src/components/demo/TuiDemo.tsx');
  const router = await createComponentRouter(createElement(TuiDemo), { initialEntries: ['/demo'] });
  const element = window.document.querySelector('#root');
  const root = createRoot(element);
  const settle = (change) =>
    act(async () => {
      change();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  await settle(() => root.render(createElement(RouterProvider, { router })));
  t.after(async () => {
    await settle(() => root.unmount());
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    window.close();
  });
  // The page loads the terminal on its own.
  while (roomy && !terminals.length) await settle(() => {});
  const button = (label) =>
    [...element.querySelectorAll('button')].find(
      (entry) => entry.textContent === label || entry.getAttribute('aria-label') === label,
    );
  return {
    element,
    terminals,
    settle,
    button,
    click: (label) => settle(() => button(label).click()),
    open: (terminal) =>
      settle(() =>
        terminal.opened.resolve({
          type: (keys) => terminal.typed.push(keys),
          focus: () => terminal.typed.push('focus'),
          ended: terminal.ended.promise,
        }),
      ),
    resize: (matches) =>
      settle(() => {
        query.matches = matches;
        query.dispatchEvent(new window.Event('change'));
      }),
  };
}

test('a terminal that was reset can no longer change the page', async (t) => {
  const { element, terminals, settle, open, click, button } = await page(t);
  assert.match(element.textContent, /Starting terminal/);
  await click('Reset demo');
  const [first, second] = terminals;
  assert.equal(first.signal.aborted, true);
  await open(first);
  await settle(() => first.ended.reject(new Error('stale')));
  assert.match(element.textContent, /Starting terminal/);
  assert.equal(button('Focus terminal').disabled, true);
  await open(second);
  assert.doesNotMatch(element.textContent, /Starting terminal/);
  await click('Send Escape to terminal');
  assert.deepEqual([first.typed, second.typed], [[], ['\x1b', 'focus']]);
});

test('the page tells why a terminal stopped, and starts another one', async (t) => {
  const { element, terminals, settle, open, click, button } = await page(t);
  await open(terminals[0]);
  await settle(() => terminals[0].ended.reject(new Error('the renderer failed')));
  assert.match(element.querySelector('[role="alert"]').textContent, /The terminal stopped.*the renderer failed/);
  assert.equal(button('Send Enter to terminal').disabled, true);
  await click('Try again');
  await settle(() => terminals[1].opened.reject(new Error('no terminal')));
  assert.match(element.querySelector('[role="alert"]').textContent, /no terminal/);
  await click('Try again');
  await open(terminals[2]);
  await settle(() => terminals[2].ended.resolve());
  assert.match(element.querySelector('[role="status"]').textContent, /Session ended/);
});

test('a small screen starts no terminal, and a session survives a window that is narrow for a moment', async (t) => {
  const { element, terminals, open, resize } = await page(t, { roomy: false });
  assert.match(element.textContent, /too small for the live demo/);
  assert.equal(terminals.length, 0);
  await resize(true);
  await open(terminals[0]);
  assert.doesNotMatch(element.textContent, /too small/);
  await resize(false);
  assert.match(element.textContent, /too small for the live demo/);
  assert.equal(terminals[0].signal.aborted, false);
  await resize(true);
  assert.equal(terminals.length, 1);
});
