# Public website on the new Kitia

The public website in `web/` showed the legacy dashboard of `app/`: in its demo, its screenshots, and its tests. It now uses `packages/*` only, so that `app/` can be deleted. Progress and evidence are in the [tracker](tracker.md).

**Starting SHA:** `4625cde`.

## Goal and boundary

No file under `web/` depends on `app/` or on `@grasdouble/kitia-legacy`. The user asked for this change, which lifts the read-only rule of `web/` for it.

In scope: `web/`, a seam in `packages/tui` for its host, the terminal of `packages/web`, the CI steps and the documents that name what changed.

Out of scope: `app/`, which stays untouched, its deletion, any deployment, and any change of what `kitia` or `kitia web` does.

## Design

```mermaid
flowchart LR
  Session["tui: dashboard session"]
  Node["tui: Node host"] -->|"real workspace"| Session
  Demo["web: demo host"] -->|"samples in memory"| Session
  Demo --> UseCases["application: use cases"]
  Page["web: /demo page"] --> Demo
  Page --> Terminal["packages/web: xterm.js terminal"]
  LocalWeb["kitia web page"] --> Terminal
```

- **Seam:** `drawDashboard(io, host)` draws the dashboard on given streams. The `host` supplies the actions of the workspace, the ports of the plugin clients, and the contributions. It can also supply `statements`, for the texts that say what Kitia audits or verifies. `launch.js` builds the real one from `node-adapters`; the demo builds its own.
- **Demo:** the use cases of `packages/application` run over ports that hold sample data. The rules are therefore the real ones: destinations, conflicts, updates, registrations, and proposals.
- **Terminal:** `kitia web` and the demo open the same terminal, so there is one font rule, one palette, and one way to copy or to follow a link.

## Decisions

| ID | Subject | Decision |
| --- | --- | --- |
| S1 | Size | The font shrinks to fit 140 × 50, down to 8 pixels, as in `kitia web`. |
| S2 | Small screens | Below 768 pixels wide, the page shows a screenshot of the dashboard and says why. It does not download the terminal. A session that has started stays alive while the window is narrow. |
| S3 | Audit | The demo runs no audit, and its report and its install dialogs say so. Real audit rules live in `node-adapters`, which must not reach a browser. Kitia blocks an installation whose audit is incomplete; the demo does not, so that its journeys can end. |
| S4 | Repositories without a sample | Any GitHub address can be added. The demo lists one sample skill whose description says that the repository was not read. |
| S5 | Clipboard | Export and the copy of selected text write to the real clipboard. This is the only real effect, and the page says it. |
| S6 | On-screen keys | Only the keys that the keyboard of a tablet lacks. The dashboard already lists its shortcuts, and takes the mouse. |
| S7 | Screenshots | All three come from the built package, as `kitia web` shows it, over the samples of the demo. This replaces Termless, its renderer, and a second generator. |
| S8 | First run | The demo does not open the guide by itself. `?` opens it. |
| S9 | Links to the samples | Decided by the user: the address of a repository that only exists in the samples is text, not a link. |
