'use strict';

const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

// The mascot and the title move on their own, so their rows never tell whether the screen has settled.
const brandRows = 6;
// What selects text while the dashboard uses the mouse, as in a terminal.
const selecting = process.platform === 'darwin' ? 'Alt' : 'Shift';

async function launchBrowser(t) {
  const { chromium } = require('playwright');
  const { KITIA_BROWSER_CHANNEL: channel } = process.env;
  // A user's browser blocks the pages that open on their own.
  const browser = await chromium.launch({ channel, ignoreDefaultArgs: ['--disable-popup-blocking'] });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  return context;
}

// A page that shows the dashboard, driven as a user does: by what it draws, its keys and its mouse.
async function openTerminal(context, url) {
  const page = await context.newPage();
  page.setDefaultTimeout(6_000);
  const failures = [];
  page.on('pageerror', (error) => failures.push(error.message));
  // Such as what the Content Security Policy refuses. The package has no icon, which browsers ask for on their own.
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) failures.push(message.text());
  });
  // The columns and rows of the dashboard, as the page tells the server.
  let size;
  page.on('request', (request) => {
    if (!/\/api\/terminal\/(attach|resize)$/.test(request.url())) return;
    const { columns, rows } = request.postDataJSON();
    size = { columns, rows };
  });
  await page.goto(url.href);
  const lines = async () => {
    const rows = await page.locator('.xterm-rows > div').allTextContents();
    return rows.map((row) => row.replaceAll('\u00a0', ' ').trimEnd());
  };
  const screen = async () => (await lines()).slice(brandRows).join('\n');

  // Waits until the screen shows every text, and holds still.
  async function wait(expected, without) {
    const texts = [expected].flat();
    const deadline = performance.now() + 10_000;
    let previous;
    while (performance.now() < deadline) {
      const shown = await screen();
      const accepted = texts.every((text) => shown.includes(text)) && !(without && shown.includes(without));
      if (accepted && shown === previous) return shown;
      previous = shown;
      await delay(80);
    }
    assert.fail(`Expected ${JSON.stringify(texts)} without ${JSON.stringify(without)}:\n${await screen()}`);
  }

  // Where the text is in the page. A leading border tells a button from the same words elsewhere.
  async function locate(text) {
    const box = await page.evaluate((wanted) => {
      for (const row of document.querySelectorAll('.xterm-rows > div')) {
        const start = row.textContent.replaceAll('\u00a0', ' ').indexOf(wanted);
        if (start < 0) continue;
        const range = document.createRange();
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        const place = (offset, set) => {
          walker.currentNode = row;
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (offset <= node.length) return range[set](node, offset);
            offset -= node.length;
          }
        };
        place(start + (wanted.startsWith('│ ') ? 2 : 0), 'setStart');
        place(start + wanted.length, 'setEnd');
        const { left, right, top, bottom } = range.getBoundingClientRect();
        return { left, right, y: (top + bottom) / 2 };
      }
      return null;
    }, text);
    assert.ok(box, `${JSON.stringify(text)} is not on screen:\n${await screen()}`);
    return box;
  }

  // Gives the window the size that shows exactly these columns and rows.
  async function resize(columns, rows) {
    const deadline = performance.now() + 10_000;
    while (performance.now() < deadline) {
      if (size?.columns === columns && size.rows === rows) return;
      const { width, height } = page.viewportSize();
      const cell = await page
        .locator('.xterm-screen')
        .evaluate(
          (screen, now) => ({ width: screen.clientWidth / now.columns, height: screen.clientHeight / now.rows }),
          size,
        );
      await page.setViewportSize({
        width: Math.ceil(width + (columns - size.columns) * cell.width),
        height: Math.ceil(height + (rows - size.rows) * cell.height),
      });
      await delay(200);
    }
    assert.fail(`The page shows ${JSON.stringify(size)} instead of ${columns} × ${rows}`);
  }

  return {
    page,
    failures,
    lines,
    resize,
    wait,
    locate,
    press: (...keys) => keys.reduce((done, key) => done.then(() => page.keyboard.press(key)), Promise.resolve()),
    async click(text) {
      const { left, y } = await locate(text);
      await page.mouse.click(left + 4, y);
    },
    async select(text) {
      const { left, right, y } = await locate(text);
      await page.keyboard.down(selecting);
      await page.mouse.move(left + 1, y);
      await page.mouse.down();
      await page.mouse.move(right - 1, y, { steps: 4 });
      await page.mouse.up();
      await page.keyboard.up(selecting);
    },
    notice: (text) => page.getByRole('alert').filter({ hasText: text }).waitFor(),
  };
}

module.exports = { launchBrowser, openTerminal };
