# Local Web as the terminal dashboard: tracker

Progress of the [plan](plan.md). Starting SHA: `f1a354d`, branch `noofreuuuh/refactor-code-with-rules-pro`. Worker: `WebTerminalStudy`. The whole change is one commit on this branch, right after the starting SHA.

**Status:** every iteration is done. The user validated the interface on 2026-12-29, and the previous browser code was removed the same day.

| Iteration | Status |
| --- | --- |
| 1. Host options of the TUI | Done |
| 2. Server | Done |
| 3. Client | Done |
| 4. Composition and installed-package tests | Done |
| 5. Documents | Done |
| 6. Validation by the user, corrections, then removal | Done |

## Evidence

All runs are on macOS 27.2.1 arm64. The tests of the installed package use a temporary home and fake `gh`, `claude`, `copilot`, and `omp`. The other suites ran with the home of the user until the last run of iteration 6, which used a temporary home and fake clients for everything. The browser is headless Google Chrome.

### 1. Host options of the TUI

- **Command:** `node --test src/dashboard/__tests__/session.integration.test.js` in `packages/tui`.
- **RED:** `'still running' !== undefined` for a session stopped from outside, before and after its first frame, and `the dashboard is not drawn on the terminal of the console` for the console. The fourth test, on the pace of the title, first failed for a wrong reason: it drew nothing, because the test process had no colors. It has no valid RED.
- **GREEN:** 4 of 4.

### 2 and 3. Server and client

These modules are new, so a test written first could only fail on a missing import, which does not count. Instead, each guarantee was removed from the finished code, one at a time, and a test had to fail.

| Removed | Test that failed |
| --- | --- |
| Limit on unread output | a page that stops reading costs a bounded amount of memory… |
| Message to the previous page | the latest page takes over… |
| Refusal of the keys of the previous page | the latest page takes over… |
| Terminal modes in the redraw | the dashboard survives its page… |
| Redraw when a page attaches | the dashboard survives its page… |
| Empty screen after another size | a page shows the dashboard at its size… |
| One request at a time | keys and sizes leave one request at a time… |
| Wait until the output is drawn | output is drawn in order… |

- **Commands:** `node --test src/server/terminal/__tests__/` and `node --test src/client/terminal/__tests__/` in `packages/web`.
- **GREEN:** 11 of 11, and 10 of 10, before the review.

### 4. Composition

- **Command:** `KITIA_BROWSER_CHANNEL=chrome pnpm exec node --test --test-name-pattern="installed Web" scripts/package-cutover.test.js` in `packages/kitia`.
- **RED:** with the entry point and the build of `f1a354d`, 7 of 7 failed. Six failed on what they check, such as `Expected ["1/3 · CATALOG",…]` on the previous interface. The seventh, the update through pnpm, failed on a mistake of the test.
- **GREEN:** 7 of 7.
- **Defects that these tests found in the new code,** all fixed: `Ctrl+C` in the launch terminal ended the process before the page was told, and `Ctrl+C` did not copy with Caps Lock.

| Criterion | Installed-package test | Other test |
| --- | --- | --- |
| C1 Access | serves only its assets… | every request of the page needs the token… |
| C2 Order of the keys | is the terminal dashboard… | keys and sizes leave one request at a time… |
| C3 Slow page | | a page that stops reading… |
| C4 Reload | keeps its dashboard through a reload… | the dashboard survives its page… |
| C5 Takeover | keeps its dashboard through a reload… | the latest page takes over… |
| C6 Size and font | keeps its dashboard through a reload… | the font is the largest… |
| C7 Quit | copies with Ctrl+C, and stops… | leaving the dashboard closes the server… |
| C8 Launch terminal | stops with Ctrl+C in the launch terminal… | a session without a page ends… |
| C9 Copy | copies with Ctrl+C, and stops… | Ctrl+C copies the selected text once… |
| C10 Update | updates through its global npm / pnpm… and reports a failed global npm / pnpm update… | an update is applied once the server is closed… |
| C11 Colors | is the terminal dashboard… | |
| C12 No global change | | a session leaves the console and the environment… |
| C13 Idle cost | | [Measures](#measures) |
| C14 Wide characters | is the terminal dashboard… | |
| C15 Terminal unchanged | the "installed Ink" tests | the `packages/tui` suite |

One change outside `console` and `process.env` remains: Ink shows the cursor again on the standard error of the process when it ends, as it does for `kitia dashboard`. A log of `kitia web` that keeps its errors ends with that sequence.

The installed-package tests of the previous browser interface are gone with it. The dashboard they repeated is tested in the terminal by the "installed Ink" tests. One CLI test used the browser for a proposal that deletes a file: it uses the terminal now.

### 6. Validation and removal

The user tested `kitia web`, validated it on 2026-12-29, and asked for three corrections, then for the removal of the previous browser code. Worker: `WebCutover`.

| Correction | RED | GREEN |
| --- | --- | --- |
| A key with Alt answers no question (T6) | 9 tests of `packages/tui`, such as `"\u001by"` on CONFIRM UPDATE, which it accepted. In the installed terminal, `Escape` and `Y` in one write opened CONFIRM PERMANENT REMOVAL | The same tests. `dashboard/dialog-keys.js` holds the rule |
| `F5` and `Ctrl+R` reload the page (T7) | "installed Web keeps its dashboard through a reload…": no `load` event after `F5` | Same test, and `reload.test.js` |
| Question of a link (T8) | "installed Web asks before it opens the source…": `WARNING: This link could potentially be dangerous` | Same test, and `link.test.js` |

- **Where the rule on Alt applies:** the confirmations, the version offer, the choices and texts of the plugin and marketplace dialogs, the install options, the revisions, the contribution, and every step of Manage Catalog. It also applies to what a page starts without a question: its actions, by their key or their button, and the refresh of a catalog. `Alt+U` updated every resource, and `Alt+R` refreshed a catalog: two more RED tests. Alt with an arrow, which some terminals send as `Escape` before the sequence, stays one key: `dashboard/pointer.js` split it, and on a busy machine the `Escape` could close the dialog.
- **`Ctrl+R` in the dashboard:** no screen offers `F5` or `Ctrl+R`. Where a page does not look at Ctrl, `Ctrl+R` acted as `R`, by accident. `R` itself is unchanged.
- **Why a link has a question of the page and not of `confirm`:** Chrome blocks the new page when the answer comes more than about 5 seconds after the click, which reading an address can take. The user clicks a real link instead.
- **What the question shows:** the host first, then the whole address as `URL` writes it, in ASCII. An address that starts with `https://github.com@` names the host it really goes to.

**Removed from `packages/`,** against the state that the user validated:

| | Files | Lines |
| --- | ---: | ---: |
| Production files of `web` | 26 | 2,665 |
| Production files of `react-ui` | 8 | 1,788 |
| Production files of `tui` | 2 | 166 |
| Test files | 33 | 5,053 |
| **Whole files** | **69** | **9,672** |

In the production files that stay, 1,188 lines were removed and 310 added, which includes the corrections.

- **Every item of the previous list of unreachable code** is gone, except `describeInspectionSource` in `domain`: `packages/cli/src/source-inspection/` uses it.
- **Also removed, because only the previous browser code used it:** `react-ui/onboarding`; the components that `react-ui` drew when the host gave none; in `application`, adding, editing and removing a catalog without its index, and changing one catalog plugin at a time; in `node-adapters`, the review of several updates together, the inspection of one marketplace offer, and the messages about catalogs meant for the browser.
- **Tests that were the only ones for a behavior that stays** were moved to it: the two confirmations of an unmanaged removal, the first run and the scopes in `node-adapters/dashboard`; the size limit of an installed inspection in `node-adapters/source-inspection`; the checks of a marketplace offer, now on the function that the dashboard calls; the search, the late previews and a failed update in `react-ui/dashboard`.
- **Unreachable before this work too, and left:** the `index.js` of five capabilities of `packages/cli`, with `scanInventory`, `toInventoryItems` and `createInventoryDirectory`; three functions in `application/catalogs` and nine in `application/installations`; the review drawn by `tui/installations/index.js` when `renderCatalogList` runs outside the dashboard. Only tests use them.

**Module graph:** compared between the build entry points, before and after. No file or function became unreachable, and no import is missing.

## Measures

The idle dashboard, on the Catalog page with 12 resources, in a window of 1440 × 900 pixels, over 20 seconds. Same build, only the pace of the title differs.

| | One color every 60 ms, as in the terminal | One color every 500 ms |
| --- | ---: | ---: |
| CPU of the server, of one core | 32.8% | 7.2% |
| Output to the page | 417 kB/s | 65 kB/s |

| Tarball | Bytes |
| --- | ---: |
| `f1a354d` | 495,226 |
| Validated by the user | 492,206 |
| After the corrections and the removal | 485,312 |

It has 48 entries. The removed code was not in the package, except a few parts of files that stay.

## Checks

Run on 2026-12-29 after the last change of iteration 6, with a temporary home and fake clients. Only documents changed afterwards, followed by `docs:test`, `format:check` and `changeset:format` again.

| Command | Result |
| --- | --- |
| `pnpm run architecture:check`, `architecture:test`, `format:check`, `docs:test`, `changeset:format` | Passed |
| `pnpm -r --filter "./packages/*" run test` | 794 of 794 |
| `pnpm run coverage:packages` | Passed on the fifth run in the temporary home, every threshold met and unchanged |
| `pnpm run app:test:contract`, `app:validate`, `app:test:package-smoke` | Passed |
| `KITIA_BROWSER_CHANNEL=chrome pnpm --filter @grasdouble/kitia run test:cutover` | 70 of 70, 0 skipped |

There were 885 tests before the removal.

**Failed runs of iteration 6:**

- **`coverage:packages`, last code, 4 of 5 runs:** "Installed inventory lists its rows as one Tab stop…" failed three times with "the process is busy and does not draw". Other programs kept the machine loaded, at 15 to 21 for 12 cores. Alone, the test takes 20 to 22 seconds with and without the last changes. In the other run, "native CLI inventory uses actual clients…" did not list the package of its fake `omp`. It passes 5 of 5 alone, and its cause was not looked for further.
- **`coverage:packages`, before the last changes:** "a native command that never returns is stopped at the timeout…" in `node-adapters/plugins`, once. Its fake client had not answered within its limit of one second. Neither the test nor the code it runs changed.
- **First frame:** "the page is first drawn under LOADING…" failed in two full runs, and in 8 of 48 runs in parallel on the code from before this iteration, against 11 of 48 after it. The workspace could be read before the first frame. The test now holds the catalogs until that frame: 0 of 48, and it fails when LOADING is never drawn or comes a frame late.
- **New tests on Alt:** they failed in three runs, because the mascot moved, a name was missing after a change of the tests, and `Escape` with an arrow was split in two. The first two were errors of the tests. The third was a defect, now corrected.
- **`test:cutover`:** 69 of 70 once. The new step in the terminal waited for a screen that must not change.
- **All checks, once:** the launcher of pnpm does not start in a temporary home. The binary itself was used after that.

## Independent review

By `WebReview`, on the same uncommitted change. Each defect has a test that failed before its correction and passes after it, except where the table says otherwise.

| ID | Defect | Where | Correction |
| --- | --- | --- | --- |
| R1 | A contribution started again from its first step each time the dashboard drew itself again behind it, for example when the check of the version answered. The review and its texts were lost, and the next `Escape` left the page. This is in `f1a354d` too. | Terminal and browser | `contributions/flow.js` keeps its state when it only gets another function to leave with |
| R2 | A key typed while the page was loading was sent as soon as it attached, before it showed anything. After a reload over CONFIRM REMOVE, a `Y` accepted it. | Browser | The page ignores keys until it has drawn the screen |
| R3 | `Escape` then `Y`, sent together because the server was busy, was read as `Alt+Y`: the question was accepted instead of closed | Browser | The server gives a whole `Escape`, `CSI 27 u`, which cannot be the start of another key |
| R4 | Keys that waited were sent as one text: `Enter` right after a search was added to the query | Browser | Keys are sent as a list, and written one by one |
| R5 | After a request that failed, the keys typed after the lost ones were still sent | Browser | They are dropped. The size is kept |
| R6 | An emoji made of several, such as a family, was wider for xterm.js than for Ink. The line wrapped and pushed the title out of the window, so the text of a skill could move the screen. | Browser | `@xterm/addon-unicode-graphemes` replaces `@xterm/addon-unicode11`, and lines do not wrap |
| R7 | `Ctrl+V` did not paste on Linux and Windows. The test that pastes would have failed in the Linux CI. | Browser | The key is left to the browser. Confirmed in a Linux container, before and after, with Chromium, Firefox, and WebKit |
| R8 | The name of a file in the audit report or in the excluded files of a contribution, and a license shown as a filter, could add a link or hide text. Ink removes every other sequence. | Terminal and browser | These texts go through `safeText`, as the others do. The title of the preview does too, without a test of its own |
| R9 | An empty paste sent a request that the server refused | Browser | Nothing is sent |

R1 was reproduced by drawing the dashboard again during a contribution, not by repeating the failure of the installed test, which stays rare. It explains what was seen: the version check answers later on a busy machine.

**Verified without a defect:**

- **Access:** 19 raw requests, with another host, origin, path form, method, token, or body, and the token of another running session. Only the valid ones are accepted.
- **Untrusted text:** a catalog description with OSC 8, OSC 52, title, and query sequences is shown as text, and no answer of xterm.js reaches the dashboard. Ink alone also removes OSC 4, 11, and 52, titles, DA, DSR, and DCS from a text.
- **Links:** the source of a resource opens after a question of the browser, without a referrer.
- **Life of the session:** two servers at once, `SIGINT`, `SIGTERM`, leaving while the fake clients hang, sizes from 1 × 1 to 1000 × 1000, and 900 kB of keys in one request.
- **Browsers:** Chromium, Firefox, and WebKit of Playwright, headless on macOS: drawing at 1440 × 900 and 1280 × 720, accents, removal with two confirmations, takeover during a question, reload, paste of several lines, and `Ctrl+C`.
- **Same text as the terminal,** at 170 × 56, on the Catalog page.

**Left to the user, who decided:** T6, T7 and T8 in the [plan](plan.md#decisions-of-the-user). See [iteration 6](#6-validation-and-removal).

## Not verified

- Safari itself, Windows, and the whole `test:cutover` on Linux: only the paste was run there. Every browser was headless.
- Real Claude Code, Copilot CLI, Oh My Pi, and GitHub.
- A real global update, through npm or pnpm: the update command is faked.
- Keys that the browser keeps for itself, such as `Ctrl+W`, in a window with a visible browser.
- Keyboards that compose characters, such as Japanese or Chinese input.
- The question of a link and the reload keys in Firefox and WebKit.
