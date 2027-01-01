# Local Web as the terminal dashboard

`kitia web` serves the terminal dashboard itself in the browser: the same Ink screens, drawn by [xterm.js](https://xtermjs.org). It replaces the separate browser interface and the [work left to align it](../web-follow-up.md). Progress and evidence are in the [tracker](tracker.md).

**Starting SHA:** `f1a354d`.

## Goal and boundary

One interface to build and to test. A screen, key or text that changes in the TUI changes in the browser without other work.

In scope: `packages/tui` (options of its host), `packages/web`, the entry point, build and metadata of `packages/kitia`, the installed-package tests, and the documents that describe the browser interface.

Out of scope: `app/`, the public website in `web/` and its `/demo` page, and any new feature of the dashboard. The previous browser client, its routes and the shared code that only it used stayed until the user had validated the new interface. They are gone since, as the [tracker](tracker.md#6-validation-and-removal) records.

## Decisions of the user

| ID | Subject | Decision |
| --- | --- | --- |
| T1 | Phones, responsive layout, screen readers | Not supported any more in the browser |
| T2 | Behaviors that only the browser had | Dropped: installation in several clients at once, one review before Update all, and the others listed in the [follow-up](../web-follow-up.md) |
| T3 | Several tabs | One session. The latest tab takes over, and the previous one says so |
| T4 | Content Security Policy | `style-src 'unsafe-inline'` is allowed, because xterm.js creates its styles. Scripts stay restricted to the package |
| T5 | Title animation | Slower in the browser, not removed |
| T6 | `Escape` then a key, in a real terminal | A key with Alt answers no question and starts no action. Text fields keep their behavior |
| T7 | `F5` and `Ctrl+R` | They reload the page |
| T8 | Links | A short question with the full address replaces the warning of xterm.js |

T1 and T2 reverse the [first plan of the local Web](../../local-web-implementation-plan.md), which excluded embedding Ink.

## Design

```mermaid
flowchart LR
  Entry["kitia: package entry"] -->|"runs a session on given streams"| TUI["tui: Ink dashboard"]
  Entry -->|"injects that function"| Server["web/server: HTTP and session"]
  Server <-->|"output stream, input requests"| Client["web/client: xterm.js"]
```

- **Boundaries:** `packages/web` does not import the TUI. `packages/kitia`, the composition point, gives the server a function that runs a dashboard on the streams it receives. The architecture check is unchanged.
- **No pseudo terminal:** Ink accepts its streams, so there is no native dependency.
- **Transport:** every request is a `POST` with the session token. The page reads the output as a stream of JSON lines, and sends keys and sizes in order, one request at a time. A WebSocket cannot send the `Authorization` header from a browser, and needs a dependency.
- **Redraw:** Ink writes whole frames. The server keeps the last one and the terminal modes, which is all a page needs to show the screen at any moment: after a reload, a takeover, or output dropped because the page was too slow.
- **End:** the TUI hands a requested update back to its host. The host closes the server first, then updates and restarts `kitia web`.

## Acceptance criteria

| ID | Criterion |
| --- | --- |
| C1 | Every route refuses a wrong token, origin or host, and a write without an origin |
| C2 | Keys arrive in the order they were typed, also when requests are slow |
| C3 | A slow page does not make the server keep output without limit, and shows the current screen when it catches up |
| C4 | Closing or losing the page keeps the session. A reload shows the same screen, and keys and mouse still work |
| C5 | The latest tab takes over. The previous one says so, and its keys are refused |
| C6 | The browser window can be resized. The font shrinks to keep 140 × 50, and below that the TUI says that the terminal is too small, then restores the screen |
| C7 | Quitting in the dashboard stops the server with code 0, and the page says so |
| C8 | `Ctrl+C` in the launch terminal closes the dashboard and the server with code 0, and the page says so |
| C9 | `Ctrl+C` in the page copies when text is selected, and goes to the dashboard otherwise |
| C10 | An update restarts `kitia web`, with its `--no-open`, and a failed one is reported with code 1 |
| C11 | Colors are drawn when the server has no terminal |
| C12 | A session leaves `console` and `process.env` as it found them |
| C13 | The idle dashboard uses much less CPU and output in the browser than with the animation of the terminal |
| C14 | Wide characters keep the columns aligned |
| C15 | `kitia dashboard` does not change |

## Iterations

1. **Host options of the TUI:** run a session that hands the update back, stop it from outside, choose the pace of the title, and leave no global change.
2. **Server:** screen, viewer, session and routes.
3. **Client:** connection, font, copy, messages.
4. **Composition:** entry point, build, metadata, and the installed-package tests in a real browser.
5. **Documents:** feature matrix, CLI contract, README, CONTRIBUTING, rules that became wrong, follow-up, changeset.
6. **Validation by the user**, three corrections that came with it, then the removal of the code that became unreachable.
