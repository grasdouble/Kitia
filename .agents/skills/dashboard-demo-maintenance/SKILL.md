---
name: dashboard-demo-maintenance
description: Maintain Kitia's browser terminal demo at /demo and the screenshots of the website, and keep them aligned with the real Ink TUI. Use when updating the demo or changing dashboard screens, keyboard controls, host actions, resource lifecycle, catalog management, previews, or terminal rendering that can affect it.
---

# Maintaining the dashboard demo

`/demo` runs the real dashboard of `packages/tui` in the browser. Only its host is simulated. The deployed site is static GitHub Pages: it must not require a backend or a local CLI process.

## Source map

Inspect the current files before editing; follow their imports if the structure has changed.

- `packages/tui/src/dashboard/session.js`: draws the dashboard on the streams and for the host that it is given. It does no I/O of its own. Every screen, key, and text of the demo comes from here.
- `packages/tui/src/dashboard/launch.js`: the host for Node. `packages/node-adapters/src/dashboard/index.js` lists the actions that a host supplies.
- `packages/web/src/client/terminal/terminal.js`: the xterm.js terminal that `kitia web` and the demo share, with its font, colors, links, and copy.
- `web/src/components/demo/demoHost.ts`: the host of the demo. It runs the use cases of `packages/application` over the ports in `demoCatalogs.ts`, `demoFiles.ts`, `demoClients.ts`, and `demoContributions.ts`. The samples are in `demoData.ts`.
- `web/src/components/demo/browserTerminal.ts`: connects the terminal, the dashboard, and the host.
- `web/src/components/demo/TuiDemo.tsx` and its CSS module: the page, its notice, reset and end states, on-screen keys, and the screenshot for small screens.
- `web/browserInkPlugin.mts` and `terminalRuntime/`: what Ink needs from Node, for the terminal modules only.
- `web/scripts/screenshots-generator/`: captures the screenshots from the built Kitia package over the same samples.
- `web/src/router.tsx`, `main.tsx`, `App.tsx`, `web/demo/index.html`, and `web/vite.config.mts`: routes, persistent layout, lazy demo, metadata, and static entrypoints.

## Maintenance workflow

1. A change of a screen, a key, or a text of the TUI reaches the demo without other work. Do not copy it into the website.
2. When the TUI asks its host something new, add it to the Node host and to `demoHost.ts`. Use the same use case of `packages/application` where there is one, and simulate only its ports. Return complete results: the TUI must not end in an error.
3. When a screen changes visibly, run `pnpm web:screenshots:update`, look at each image, and update the alternative texts and captions that describe it.
4. When the TUI needs another terminal size, update `packages/web/src/client/terminal/fit.js`, the width in `TuiDemo.tsx`, and the texts that give the size.
5. Use TanStack Router links for internal navigation. Preserve the static HTML entrypoints, keep the terminal lazy, and release it when the user leaves the page.

## Invariants

- **Nothing real:** no handler reaches GitHub, a file, an installed client, or a credential. The clipboard is the only exception, after the user copies.
- **Truthful:** the page says that everything is simulated. No audit is reported as run. Where the TUI says that Kitia audits or verifies something, `demoHost.ts` supplies its own `statements`: add one there for each new text of that kind. A repository that only exists in the samples is never a link. The results of plugin changes and pull requests say that they are a demo. A repository that has no sample is listed as not read.
- **Isolated sessions:** each one starts from the same samples. Reset, quit, and reload restore them.
- **Small samples:** add one only when a screen or a journey needs it.
- **No Node adapter in the browser:** nothing that `session.js` reaches may import `node-adapters`. Keep the Node compatibility modules out of the page's own React code, and do not patch `process`, `Buffer`, or timers globally.
- **One terminal:** do not build a second xterm.js setup or palette in the website.
- **Small screens:** below 768 pixels wide the page shows a screenshot and why, and does not download the terminal. A session survives a window that is narrow for a moment.

## Verification

```sh
pnpm web:test
pnpm web:test:site
```

The first needs no browser: it covers the samples, the page around the terminal, and the content of the bundle. The second builds the site and drives it in Chromium, or in Google Chrome with `KITIA_BROWSER_CHANNEL=chrome`. Extend it when a journey of the demo changes. Do not repeat the tests of `packages/tui`: test what the website adds or could break.

If `packages/*` changed, run the tests of the changed packages and `pnpm architecture:check`. After a change of `browserInkPlugin.mts`, also open `/demo` through `pnpm dev --force`.

In a browser test, wait for the text of the next screen and for the end of the previous one before the next key. The page behind a dialog stays on screen, so its text proves nothing.

## Documentation and delivery

Update `CONTRIBUTING.md` when the maintenance steps or the limits of the demo change. Follow the changeset-management and changeset-authoring skills, and never edit `CHANGELOG.md` manually.

Report the affected journeys, the limits of the simulation, and only the checks that you ran. The demo proves nothing about real files, clients, or GitHub.
