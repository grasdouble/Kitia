# Public website on the new Kitia: tracker

Progress of the [plan](plan.md). Starting SHA: `4625cde`, branch `noofreuuuh/refactor-code-with-rules-pro`. Worker: `SitePort`.

**Status:** done and [reviewed](#independent-review). The user [decided two points](#points-decided-by-the-user) of the review, then asked for one local commit of the whole port. Nothing is pushed or deployed.

| Step | Status |
| --- | --- |
| 1. Host seam of the TUI, shared terminal | Done |
| 2. Demo on the new dashboard | Done |
| 3. Screenshots and texts | Done |
| 4. Mascot, tests, CI, documents | Done |

## Evidence

All runs are on macOS 27.2.1 arm64, Node 26.13.0, pnpm 12.23.0, and headless Google Chrome, with a temporary home and fake plugin clients.

### 1. Host seam of the TUI, shared terminal

`openDashboard` mixed the drawing with the workspace of Node. It is now `drawDashboard` in `packages/tui/src/dashboard/session.js`, and `launch.js` supplies the workspace. The clipboard became an action of the host, `copyText`. The install action that `packages/tui/src/catalogs/` built from Node when it was given a source is given by its caller, which only its test did. `packages/web` exports the terminal of its page, and `packages/tui` its session.

| Behavior | RED | GREEN |
| --- | --- | --- |
| The host copies an exported configuration | `node --test src/dashboard/__tests__/dashboard.test.js` in `packages/react-ui`: `onCopyConfiguration is not a function` | Same command |
| The mascot moves where a timer is a number, as in a browser | `node --test src/dashboard/__tests__/mascot.test.js` in `packages/tui`: `next.unref is not a function` | Same command |
| A hidden terminal, or one that has left the page, keeps its size | `pnpm web:test:site`, "leaving the dashboard…": `This API only accepts integers` | Same command |

The split itself changes no behavior: the existing suites of `packages/tui` and the installed-package tests cover it.

### 2. Demo

| Behavior | RED | GREEN |
| --- | --- | --- |
| The bundle holds the new dashboard, no module of `app/`, and no adapter for Node | `node --test test/demo-bundle.test.mjs` in `web`: the list of the modules of `app/` instead of `[]` | Same command |
| An unmanaged copy is removed after both questions | Removal in a browser: `Cannot read properties of undefined (reading 'map')`. The host did not return the reviewed paths | `pnpm web:test:site`, "the demo installs…" |
| The dashboard is aligned, and takes clicks, for a visitor who prefers reduced motion | `pnpm web:test:site` with reduced motion: 3 of 8 failed, on clicks that reached another column | Same command |

The last one was a defect of the website: with reduced motion, a transition of 0.01 ms on every element made xterm.js measure its characters in the previous font size. `web/src/global.css` now has no transition there.

One test compares the actions and ports of the demo with those of the host for Node, so that a new one cannot be forgotten.

The host of the demo is new code, so its other tests have no valid RED: they could only fail on a missing module.

### 3. Screenshots

`pnpm web:screenshots:update` wrote the three images of `web/assets/`, 1200 × 940. Each one was looked at before it was accepted.

| Image | Shows | Used by |
| --- | --- | --- |
| `terminal-inventory.webp` | Installed resources, with a skill that has an update | Home page, small screens of `/demo` |
| `terminal-add.webp` | Add, with the resources of two catalogs | Home page, Terminal |
| `local-web.webp` | Preview and audit of an installed skill | Home page, Local web |

### 4. Website without `app/`

- **Search:** in `web/`, `app/` is only named by the test that refuses it in the bundle.
- **Copy of the repository without `app/`:** `pnpm web:build`, `pnpm web:test`, `pnpm web:screenshots:update`, and `pnpm web:test:site` pass there.

### Final gates

After the last change of code:

| Command | Result |
| --- | --- |
| `pnpm web:build` | Passed |
| `pnpm web:test` | 26 of 26 |
| `pnpm web:test:site`, with `KITIA_BROWSER_CHANNEL=chrome` | 8 of 8 |
| `pnpm coverage:packages`, which runs the suites of the seven private packages | 785 of 785, thresholds met |
| `pnpm --filter @grasdouble/kitia run test:contract` | 11 of 11 |
| `pnpm --filter @grasdouble/kitia run test:cutover`, with `KITIA_BROWSER_CHANNEL=chrome` | 70 of 70 |
| `pnpm --filter @grasdouble/kitia run validate` and `run test:package-smoke` | Passed |
| `pnpm architecture:check`, `pnpm architecture:test` | Passed, 19 of 19 |
| `pnpm format:check`, `pnpm docs:test`, `pnpm changeset:format` | Passed |

With the Python of Xcode first on the `PATH`, 15 tests of `test:cutover` fail: it writes its cache in the temporary home that they compare. The run above used the Python of Homebrew.

## Coverage that was dropped

`web/test/termless-dashboard.test.mjs` tested the legacy dashboard through Termless, and `tuiDemoSession.test.mjs` the legacy handlers of the demo. The website now tests what it adds.

| Dropped | Covered by |
| --- | --- |
| Inventory and Catalog: table, details and shortcuts across sizes | `packages/tui`: `dashboard/__tests__/fit`, `size-gate`, `workspace`; `catalogs/__tests__/catalog-viewport` |
| Catalog management across sizes | `packages/tui`: `catalog-management/__tests__/`, `dashboard/__tests__/fit` |
| Catalog without resources | `packages/tui`: the empty results of `catalogs/__tests__/`. No test there opens Add on an empty catalog |
| Actions inside the details at 120 × 24 | Not applicable: the smallest dashboard is 140 × 50. `fit` covers that size |
| Revision tables and their pages | `packages/tui`: `source-inspection/__tests__/revisions`, `source-inspection` |
| Preview: tree, audit, pages, Markdown colors, one-file resources | `packages/tui`: `source-inspection/__tests__/preview`, `highlight`, `installed-inspection` |
| Filters match the visible candidates | `packages/tui`: `catalogs/__tests__/catalog-input`, `add` |
| Uninstall, and two confirmations for unmanaged files | `packages/tui`: `installations/__tests__/changes` |
| Handlers of the demo: scopes, destinations, conflicts, imports, private sessions | `web`: `demoHost.test.mjs` and `site.test.mjs`. The rules are those of `packages/application`, tested there |
| Start, failure, reset and release of the terminal | `web`: `TuiDemo.test.mjs` and `site.test.mjs` |

## What still needs `app/`

**Update of 2026-12-29:** nothing any more. The user approved its removal, recorded in [ADR 0002](../../adr/0002-remove-legacy-application.md). The list below is the state before it.

Nothing under `web/`. In the rest of the repository, deleting `app/` also means changing:

- `pnpm-workspace.yaml`, the `app` importer of `pnpm-lock.yaml`, and the `format` globs and legacy `app:*` scripts of the root `package.json`;
- `docs/test/documentation.test.js`, which reads its manifest, changelog, and migration documents;
- the rules and descriptions in `AGENTS.md`, `CONTRIBUTING.md`, `docs/development-rules.md`, `docs/change-safety.md`, and `docs/ai-agent-rules.md`, which also still call `web/` read-only;
- `web/test/demo-bundle.test.mjs`, whose check of `app/` then has no object.

The architecture check and its tests only name `app/` to refuse it.

## Independent review

Worker: `SiteReview`, who wrote none of the above.

### Defects fixed

| Severity | Defect | RED | GREEN |
| --- | --- | --- | --- |
| High | `test:site` failed on Linux, so CI would have failed: its fonts push the first rows that the tests click below the window | `pnpm web:test:site` in a Linux container, before any change of the review: 7 of 8 | Same command: 9 of 9, twice. The tests now scroll to the terminal |
| Medium | On macOS, text could not be selected in the demo, so it could not be copied, and Ctrl+C closed the dashboard. The `process` shim had a title, which made xterm.js take the browser for Node | `node --test --test-name-pattern "copies the selected" test/site.test.mjs` in `web` | Same command |
| Medium | A marketplace in a directory or on another host: a Copilot installation for the project showed `Cannot read properties of undefined`, a second source was reported as registered but was not, its description named a repository that the visitor never gave, and a proposal was accepted where Kitia refuses it | `node --conditions=development --test src/components/demo/demoHost.test.mjs` in `web`, "a marketplace that GitHub does not host…" | Same command |
| Medium | The install dialog says that an incomplete audit blocks an installation, then the demo installs with none. The page only said that no audit runs | No test: wording | The notice of the page now says that Kitia blocks it and that the demo does not |

### Verified by running

- **Production build:** `vite preview`, and a server with the rules of GitHub Pages, both at `/`, the base path of `kitia.grasdouble.fr`. Assets, icon, direct visits, and reloads work. An unknown path gives the 404 page of GitHub, as at the starting SHA.
- **Journeys:** inventory, guide, filters, add, install, update, revisions, rollback, conflict, removal, catalogs, import, export, plugins, marketplaces, contributions, preview, quit, and restart, then thousands of random keys and clicks. No console error, and no request except the analytics that the site already had. No storage or cookie is written.
- **Lifecycle:** after 12 visits of `/demo`, no timer, observer, or terminal of the demo is left, and the number of DOM nodes is stable. Resizing from 700 to 1920 pixels never scrolls sideways.
- **Browsers:** Chrome, and the Firefox and WebKit of Playwright, also as an iPad and an iPhone.
- **Other pages:** compared with a build of the starting SHA. The changelog is identical, and the other pages only have the intended texts and images. The three images match the texts beside them.
- **Workflows:** in a Linux container (Debian 12, arm64, Node.js 26) without `node_modules`: every step of `pages.yml` up to the build, and from `ci.yml` the checks of format, website, architecture, `validate`, package smoke, `test:cutover`, and `test:site`.
- **Website without `app/`:** build, both sets of tests, and screenshots pass in a copy without it.

### Decisions for the user

The audit sentence of the install dialog and the links to the samples were decided: see [below](#points-decided-by-the-user). One is left:

| Subject | Now | Alternatives |
| --- | --- | --- |
| Unknown paths | GitHub shows its own 404 page, as before the port | Publish a `404.html` that shows the page of the site |

### Gates after the review

On macOS, with a temporary home, headless Google Chrome, and the Python of Homebrew:

| Command | Result |
| --- | --- |
| `pnpm web:build` | Passed |
| `pnpm web:test` | 27 of 27 |
| `pnpm web:test:site` | 9 of 9 |
| `pnpm coverage:packages` | 785 of 785, thresholds met |
| `test:contract`, `validate`, and `test:package-smoke` of `@grasdouble/kitia` | 11 of 11, passed, passed |
| `test:cutover` of `@grasdouble/kitia` | Passed, no failure |
| `pnpm architecture:check`, `pnpm architecture:test` | Passed, 19 of 19 |
| `pnpm format:check`, `pnpm docs:test`, `pnpm changeset:format` | Passed |

## Points decided by the user

Worker: `SiteFinish`. The user asked for both changes, in the demo only.

| Point | Decision | Change |
| --- | --- | --- |
| Audit (S3) | The dialogs of the demo tell the truth, and no audit is imitated | The host of the dashboard can supply `statements`. Without them, as in the terminal and `kitia web`, the texts are those of before |
| Links to the samples (S9) | No link leads to a repository that does not exist | The host of the demo marks the sources of its samples. Their address stays as text. A source in a real repository, such as `anthropics/skills`, is still a link |

| Behavior | RED | GREEN |
| --- | --- | --- |
| The install options and the install question say that no audit runs | `pnpm web:test:site`, "the demo installs…": the options still said that Kitia audits the pinned source | Same command |
| The preview of a marketplace plugin does not say that its sources are verified | `node --conditions=development --test src/components/demo/demoHost.test.mjs` in `web`: `Verifying plugin sources…` | Same command |
| The source of a sample is not a link, on any screen that the tests visit | `pnpm web:test:site`, "the demo copies…": the address was a link | Same command |

### Statements of the demo about safety

| Screen | Before | Now |
| --- | --- | --- |
| Install options, also for a chosen revision | Kitia audits the pinned source before every dashboard install, and findings block it | This demo runs no audit, and installs without one. Kitia itself audits the source first |
| Install question | Normal CLI safeguards apply | This demo runs no audit, and only changes this page |
| Wait before the preview of a marketplace plugin | Verifying plugin sources… | Loading sample plugin sources… |
| Notice above the terminal | No audit runs, "whatever the dashboard says" | The same without these words, which are no longer needed |

Left as they are, because they are true in the demo:

- **Preview and install result:** the audit report says that the demo runs none and that no file was analyzed.
- **Update and uninstall questions:** the check of local changes is the real use case, and it runs.
- **Plugin review:** it says that it is not a security audit.
- **Contributions:** no screen says that files were searched for secrets, and the digest reads "not computed in the demo".

The remaining texts about verified plugins, a package choice and an empty list of revisions, cannot appear with the samples.

### Links

The source of an installed resource is the only link that the dashboard draws. The catalog, marketplace, and contribution screens show addresses as text. The site itself names no sample repository, and its own links to GitHub answer.

### Gates before the commit

After the last change of code, on macOS, with a temporary home, headless Google Chrome, and the Python of Homebrew. All passed on the first run:

| Command | Result |
| --- | --- |
| `pnpm web:build` | Passed |
| `pnpm web:test` | 28 of 28 |
| `pnpm web:test:site` | 9 of 9 |
| `test` of every package | 785 of 785 in the seven private packages, 11 of 11 in `@grasdouble/kitia` |
| `test:cutover` of `@grasdouble/kitia` | 70 of 70 |
| `pnpm coverage:packages` | 785 of 785, thresholds met |
| `validate` and `test:package-smoke` of `@grasdouble/kitia` | Passed |
| `pnpm architecture:check`, `pnpm architecture:test` | Passed, 19 of 19 |
| `pnpm format:check`, `pnpm docs:test`, `pnpm changeset:format` | Passed |

## Not verified

- A real Safari, phone, or tablet, and Windows. The review covered the engines of Firefox and Safari, and Linux.
- The workflows on GitHub itself. The review ran the steps of `pages.yml` and the main ones of `ci.yml` in a Linux container.
- The deployed site.
