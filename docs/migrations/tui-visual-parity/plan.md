# TUI parity plan

**Status:** done, as the [tracker](tracker.md) records. The legacy dashboard in `app/` was removed afterwards, on 2026-12-29: see [ADR 0002](../../adr/0002-remove-legacy-application.md).

**Goal:** remove every difference between the new terminal dashboard and the legacy one. The [tracker](tracker.md) records progress.

**Sources:** [Add, inventory, modals and global chrome](review-add-and-modals.md) (A01 to A148) and [marketplace, Manage Catalog and contributions](review-marketplace-and-catalogs.md) (M001 to M143). Together: 291 entries, 43 high, 145 medium and 103 low. Sixteen more differences were found during the work (N01 to N16, in the [tracker](tracker.md#entries)), which makes 307: 44 high, 151 medium and 112 low. Baseline: commit `caf7bef`. Each entry there has the legacy behaviour, the new one, excerpts and a suggested fix. This plan does not repeat them.

## Rules

1. **Legacy is the target.** Every entry is changed to match it. This includes the new behaviour that a review called better or left open, such as the review before the confirmation, the review of “Update all”, the page after the guide, the `UNAVAILABLE` status and `Backspace` in Manage Catalog.
2. **Exceptions need the user.** They are listed in [Decisions](#decisions-for-the-user). An entry is only `kept` after the user agreed.
3. **Safety stays.** Matching a screen must not weaken G1 to G6 below.
4. **Texts must be true.** If a legacy text would be false in the new product, stop and add a decision.
5. **`app/` and root `web/` are read-only.** Read them for behaviour; do not import or copy their modules.
6. **No push.** Commits only when the user asks. Never edit `CHANGELOG.md`.

The [development rules](../../development-rules.md), [change-safety rules](../../change-safety.md), [AI agent rules](../../ai-agent-rules.md) and `AGENTS.md` apply to every lot.

### Guarantees that must stay

- **G1:** For skills, agents and instructions, a blocked or incomplete audit prevents every write. The refusal happens before the first file changes. Native plugins are not covered: their client installs them, and an audit informs but never blocks.
- **G2:** A file that changed locally is never overwritten without consent. If it changes again after LOCAL CONFLICT was shown, the operation stops and asks again. The test checks the content on disk.
- **G3:** The applied files are the ones that were prepared and audited in the same operation.
- **G4:** The native approval sends the exact digest that the client reported for the command on screen. A changed command asks again.
- **G5:** A contribution is checked again before it is submitted, cannot be submitted twice, and keeps its automatic exclusions.
- **G6:** A marketplace from another origin is refused, and every plugin command stays a `plugin` command.

## Decisions for the user

Matching the legacy exactly here would bring back a defect, weaken safety or show something false. The work on the other entries does not wait for these answers. The user has decided all of them; the last column gives the answer.

| ID | Entry | Difference | Why not match exactly | Answer |
| --- | --- | --- | --- | --- |
| D1 | A118 | Registration before the installation consent | Legacy registers the marketplace, then asks for the installation. Cancelling the second dialog leaves the marketplace registered. | Decided: Show both legacy dialogs in the legacy order, but change nothing until both are accepted. The screens match; only the side effect differs. |
| D2 | A107 | GH REQUESTS OVERWRITE | The new product does not call `gh` to install or update, so the state cannot occur. The dialog would never open. | Decided: not added. LOCAL CONFLICT covers every real conflict. |
| D3 | A57, A56 | Progress texts that name the GitHub CLI | `Invoking GitHub CLI to update …` would be false. | Decided: Match every other step text, and use `Updating code-review for standard...` for this one. |
| D4 | M127 | Fast wheel steps are lost | Legacy reads an outdated index, so three quick steps move one row. | Decided: Keep the new behaviour. |
| D5 | A142 | Commit date cut to `2026-...` | When one subject is long, the legacy column layout shrinks the date until it is unreadable. With short subjects it shows `2026-01-30`. | Decided: Use the legacy layout, but always keep the 10 characters of the date. |
| D6 | A41 | `Ctrl+C` while an operation runs | Legacy ignores it. A Git clone can take up to 120 seconds, and `Ctrl+C` is the only way out. | Decided: Match legacy everywhere else. During an operation keep `Ctrl+C` as the way to quit, without the extra text on screen (A61, M080). |
| D7 | M130 | `Enter` in CONFIRM CATALOG REMOVAL | Legacy highlights BACK, but `Enter` removes the catalog and no arrow moves the highlight. The highlight is false. | Decided: Keep BACK highlighted, let `Enter` take the highlighted button and the arrows move it, and keep `Y` to remove. |
| D8 | A101, A102 | Texts of two confirmations | Legacy says that an uninstall removes the entire skill folder and all of its contents, and that a chosen revision uses `gh skill install`. Neither is true here. | Decided: Keep the legacy dialogs, but say that only tracked files are removed, and that Kitia asks separately before it overwrites local conflicts. |
| D9 | A101, A102 | Files that the update and uninstall questions do not name | Legacy tracks only `SKILL.md` and lists it. Here every file of the skill is tracked and changed, scripts included, so the same list would be incomplete. | Decided: Keep the legacy list, and add `…and N more tracked file(s)` when a skill has other files. |
| D10 | A73 | Changelog link of the version notice | Legacy links to `app/CHANGELOG.md`. The new package has its changelog in `packages/kitia/CHANGELOG.md`, so the legacy link would not show the version on offer. | Decided: Keep the legacy line and anchor, with the path of the new package. |
| D11 | A105 | `(exit 1)` after `Action failed` | Legacy shows the exit code of the command it runs. Here no command ends, so the code would be invented. | Decided: Keep the legacy text without the exit code. |
| D12 | M055 | Source read before a catalog plugin installation | The new terminal read the pinned source first, as the Web still does. That read only stops an installation when the catalog repository cannot be opened or when it returns another commit. A missing commit or package, an external package that cannot be downloaded and any audit finding do not stop it. The client does not follow the pin, and legacy and the CLI never had the read. | Decided: Leave it out, as legacy does. |
| D13 | M057 | Dialog after a refused command, when a marketplace was just registered | Legacy says nothing. The user would not know that the marketplace stays registered although the plugin is not installed. | Decided: Keep the dialog. |
| D14 | M057 | `name@marketplace` in the commands of Copilot | Legacy sends the bare name, and refuses the action when two installed plugins share it, so it never reaches the plugin of another marketplace. GitHub documents `copilot plugin update\|uninstall\|enable\|disable PLUGIN-NAME`. The help of the client 1.0.129 also describes `name@marketplace` for these four commands, but this form was never tried with the real client. | Decided: Keep the full name. |
| D15 | M012 | Selection of Marketplace apart from the one of Catalog | Legacy shares the row number, so row 5 of Catalog selects the fifth plugin, which has nothing to do with it. | Decided: Keep a selection for each page. |
| D16 | M066 | SSH address kept by Add to clients | Legacy always sends `https://github.com/owner/name`. A private repository that is only reachable over SSH then fails. | Decided: Keep the reported SSH address. |
| D17 | M092 | Marketplace manifest in a plugin proposal | Legacy edits the text of the file in place and adds the version of a new plugin. The shared code writes the JSON again, with two spaces and without the version. The CLI and the Web show and publish the same content, so it cannot change for the terminal alone. | Decided: legacy, in the three interfaces. Done. |
| D18 | M104 | External links block a proposal | Legacy lets them through. The new package refused them everywhere, and so any changed text file with `http://` or `https://` in it. | Decided: legacy, in the three interfaces. The rule is removed; a possible secret still blocks a proposal. Done. |
| D19 | M061 | One word of the sentence on an unverified source | Legacy: `a full commit SHA and a valid package path`. The shared sentence lacked the second `a`, and the Web shows it. | Decided: corrected in the shared sentence, so also in the Web. Done. |
| D20 | M137 | Text of a failed Git command | The dialog shows the command that ran. The new package clones with other options and into another directory. | Decided: Keep the real command. |
| D21 | N12 | Personal fork without write access | Legacy creates a fork when the account cannot push. The new package does not, in any interface, although the CLI contract promises it. The fix creates repositories in the account of the user. | Decided: legacy, in the three interfaces. Done. |
| D22 | N39 | A repository without any resource is accepted as a catalog | Legacy refuses it when it is added, edited or refreshed: `… contains no supported skills, agents, instructions, or native plugins`. The new package saves it with `0 resources indexed`, in the three interfaces, and a test says so on purpose. A mistyped address then looks like a success. | Decided: no change. The new package keeps accepting such a repository, in the three interfaces. |
| D23 | N40 | Defects of legacy that are not copied | `?` opens the guide over an open question, and keeps the mark of a control of the page before; Manage Catalog says UNKNOWN behind the guide; a filter stays open after a button is clicked under it; REMOVE CATALOG with a long list hides the selected catalog; the scroll hint of a full-width dialog loses its indentation; two spaces typed in a catalog form show as one. While the installed plugins are read again, the new dashboard still lets you leave the page. A click on a revision opens it, and legacy ignores it. In the inventory, the arrows of the actions skip Add and Manage Catalog in legacy but still mark them: `Tab` to the actions, then `→` twice, marks both Add and Remove, and `Enter` removes. The mark can also vanish after `↑`, when the next resource has fewer actions. The click area of each legacy button starts one more column to the left than its drawing, so the right edge of Manage Catalog does nothing, and the gap before it opens it. The result of Update all prints `\n` instead of a new line. After an update, legacy shows seven characters of the hash of the folder as INSTALLED REVISION, which is not a commit; the new package shows the commit. | Decided: Keep the new behaviour. |
| D24 | N46 | Installation without a network | Legacy downloads the source at each installation, so it fails with INSTALL FAILED. The new package reads the pinned commit from the copy of the repository that it saved with the catalog, and installs it. The commit, the audit and the confirmation are the same; without a saved copy it fails too. | Decided: Keep the new behaviour. |
| D25 | M104 | Password in a URL | Neither legacy nor the new package saw the password of `https://user:password@host` as a secret. The rule on links (D18) hid this gap, and its removal opened it. | Decided: stricter than legacy, in the three interfaces, for files and for the title and description of the pull request. Placeholders are accepted. Done. |

The lots run strictly one at a time, as the [AI agent rules](../../ai-agent-rules.md#iteration-workflow) require. Record each lot in the tracker before the next one starts.

## Previously accepted

These need no work and are not counted as open:

- Minimum terminal size of 140 × 50, with “Terminal too small” below it.
- Tag, Status and Sort stay in Add. Their boxes still follow the legacy style (L0.2).
- In Manage Catalog, `↑` selects the last visible catalog when a search hides the selection (P01 in the marketplace review). Since SB7 a search selects its first match, so the case no longer occurs.

## Order

```mermaid
flowchart LR
  SB1["SB1 (started)"] --> L01["L0.1"] --> L02["L0.2"] --> L03["L0.3"] --> L04["L0.4"]
  L04 --> SA1 --> SA2 --> SA3 --> SA4 --> SA5 --> SA6
  SA6 --> SB2 --> SB3 --> SB4 --> SB5 --> SB6 --> SB7 --> F["F: counter-review"]
```

- **One lot at a time:** a lot starts only when the previous one is done and recorded in the tracker.
- **Names:** SA1 to SA6 belong to stream A, and SB1 to SB7 to stream B. The streams only group lots by area; they do not run next to each other. IDs with two or three digits, such as A01 or M001, are entries.
- **SB1** comes first, because it repairs functions that fail and has already started.
- **Lot 0** follows, because every page lot uses its components.

| Lot | Content | Entries | High | Medium | Low | After |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| SB1 | Functional failures and source normalization (started) | 7 | 7 | 0 | 0 | — |
| L0.1 | Page frame, buttons, focus and keys | 14 | 0 | 9 | 5 | SB1 |
| L0.2 | Filter controls, tables and details | 17 | 0 | 5 | 12 | L0.1 |
| L0.3 | Dialogs, shortcuts panel, loading and result modals | 14 | 1 | 5 | 8 | L0.2 |
| L0.4 | Adopt the foundations on marketplace and Manage Catalog pages | 23 | 0 | 14 | 9 | L0.3 |
| SA1 | Preview and audit | 19 | 2 | 8 | 9 | L0.4 |
| SA2 | Install, update and removal dialogs | 21 | 3 | 11 | 7 | SA1 |
| SA3 | Add page | 17 | 1 | 10 | 6 | SA2 |
| SA4 | Inventory page and contextual shortcuts | 12 | 0 | 9 | 3 | SA3 |
| SA5 | Revisions | 7 | 1 | 4 | 2 | SA4 |
| SA6 | Startup, header, notices and guide | 23 | 3 | 10 | 10 | SA5 |
| SB2 | Plugin action and installation dialogs | 22 | 11 | 10 | 1 | SA6 |
| SB3 | Installed plugins page | 17 | 1 | 10 | 6 | SB2 |
| SB4 | Marketplace offers page | 20 | 3 | 10 | 7 | SB3 |
| SB5 | Manage Marketplaces page | 24 | 2 | 14 | 8 | SB4 |
| SB6 | Contributions | 33 | 9 | 15 | 9 | SB5 |
| SB7 | Manage Catalog | 17 | 0 | 7 | 10 | SB6 |
| F | Counter-review | — | — | — | — | SB7 |
| **Total** | | **307** | **44** | **151** | **112** | |

## File ownership

Only the worker of the current lot edits code. The table shows which lots may change each area. A lot that needs another file asks the director to extend its scope first.

| Files | SB1 and Lot 0 | Later lots |
| --- | --- | --- |
| `packages/tui/src/dashboard/**`, `packages/tui/src/choices/**`, `packages/tui/src/catalogs/facet-menu.js` | Lot 0 | Stream A |
| `packages/tui/src/{catalogs,inventory,installations,source-inspection}/**` | Lot 0 | Stream A |
| `packages/tui/src/{plugins,catalog-management,contributions}/**` | SB1 for its files, then Lot 0 | Stream B |
| `packages/react-ui/src/dashboard/{index,inventory,operations,state}.js`, `packages/react-ui/src/{catalogs,inventory,installations,source-inspection,onboarding,choices}/**` | Lot 0 | Stream A |
| `packages/react-ui/src/dashboard/marketplace.js`, `packages/react-ui/src/{plugins,contributions,catalog-management}/**` | SB1, then Lot 0 | Stream B |
| `packages/node-adapters/src/{dashboard,catalogs,inventory,installations,source-inspection,maintenance}/**` | — | Stream A |
| `packages/node-adapters/src/{plugins,contributions,catalog-management,clipboard}/**`, `packages/application/src/{plugins,contributions}/**` | SB1 | Stream B |
| `packages/tui/src/__tests__/**` and `packages/react-ui/src/dashboard/__tests__/dashboard.test.js` | SB1 and Lot 0 | Every lot, for its own scenarios |
| `docs/**`, `.changeset/**`, `packages/web/**`, `packages/cli/**` | Director | Director, or a worker with an explicit extension of its lot |

Run the formatter and fix commands only on the files of the current lot. When a test of an earlier lot fails, find the cause in the current change before changing that test.

## Shared React code and the Web

**Since 2026-12-29** the local Web shows the TUI itself, and its own client was removed with the `terminalLayout` option and the shared code that only it used. The rest of this section, and the Web tests that the lots name, are the record of how this plan was carried out.

`packages/react-ui` serves both the TUI and the local Web. The Web must not change because of this plan.

- The factories (`createDashboard`, `createInstallOptions`, `createReviewDialog` and others) receive their primitives from the host. `packages/tui/src/dashboard/index.js` is the place where the terminal passes its own.
- Prefer an optional renderer slot, passed from `packages/tui`, for example an install options or review component. Without the slot, the current Web output stays. `Inspection` and `RevisionChooser` already work this way.
- Terminal texts, keys, sizes and colours stay in `packages/tui`. Do not add new `terminalLayout` branches for them in `react-ui`; use the existing flag only for a difference in structure.
- `react-ui` must not import `node-adapters`, Ink or Node modules.
- Pure rules that both interfaces can use, such as the search fields, go to `domain` or `application`, with unit tests.

**Applicability check for each lot.** The lot report states one of these for the CLI and for the Web, with the command that proves it:

- **Not affected:** only `packages/tui` changed.
- **Same output:** `react-ui` changed, and the Web client tests pass without a changed expectation.
- **Changed on purpose:** a shared rule or adapter changed. List the visible effect, run the CLI and Web tests of that capability, and update the feature matrix. A visible Web change needs the user.

The [local Web alignment](../web-follow-up.md) uses commit `951522f`, which includes this work, as its TUI baseline. It lists what changed in the Web through shared code, and the differences to keep.

## Work in each lot

1. Read the entries of the lot in the reviews, and the legacy code they point to.
2. Write the test first. Record the exact command and the failing assertion (RED), then the same command passing (GREEN). For a pure colour or spacing change, assert the rendered frame or its styles.
3. Check skills, agents, instructions and plugins where the screen applies to them.
4. Change the code. Remove what the change makes obsolete.
5. Run the tests of the lot, then `pnpm run architecture:check`, and format only the changed files with `pnpm exec oxfmt <files>`.
6. Build, run the captures of the lot at 160x50 and 220x60, and compare every changed frame with the legacy one.
7. Update the tracker: lot status, status of each ID, evidence, and remaining differences.

An entry is `fixed` only when its test passes and its capture matches. An entry that was compared by code only needs a test that renders the state.

Test files are given relative to `packages/<package>/src/`. Run them from the package, for example:

```bash
cd packages/tui && node --test "src/dashboard/__tests__/*.test.js"
```

Captures use the tools of the two reviews. They are in `/tmp`, so copy both folders to a safe place before a restart.

```bash
pnpm --filter @grasdouble/kitia-legacy run build && pnpm run app:build
cd /tmp/kitia-parity/add && node s-ops.mjs 160x50 '^ouninstall'      # “s-…” scenarios
cd /tmp/kitia-parity && python3 market-capture.py --only 'offers*'   # “market” scenarios
```

When a fix changes a key, change the new side of the scenario too. At the end both sides should use the same keys. Scripts that still need different keys show a remaining difference.

### Shared causes

Entries in one row have one cause. The fix is built once, in the lot named first.

| Cause | A entries | M entries | Lot |
| --- | --- | --- | --- |
| Button style, focus marker, gaps | A18, A19, A20, A21, A23 | M001, M002, M116 | L0.1 builds, L0.4 adopts |
| Grouped Tab stops and Space | A40 | M003, M004, M128 | L0.1, L0.4 |
| Scope switch | A22 | M015 | L0.1, L0.4 |
| Filter boxes, menus and sort | A24, A25, A26, A27, A28, A29 | M014, M046, M117, M125 | L0.2; page modes in SB3 and SB4 |
| Workspace rule, padding, headers | A30, A31, A32, A35 | M008, M009 | L0.2, L0.4 |
| Details title, paging and actions | A36, A37, A147, A148 | M011, M119 | L0.2, L0.4 |
| Detail-field renderer | A87 | M010 | L0.2 builds, L0.4 adopts |
| Dialog frame, buttons, panel | A43, A44, A45, A46, A47, A49 | M129, M130, M131, M132, M133 | L0.3, L0.4 |
| Loading modal | A52, A62 | M029, M054, M062, M080, M087, M091, M111, M134, M135 | L0.3; each page lot replaces its own state |
| Contextual shortcuts | A11, A12, A13, A14, A15 | M007, M033, M124 | Panel in L0.3; page groups in SA4, SB3 and SB7 |
| Plugin consent, approval and results | A114, A115, A116, A117, A118, A119, A120, A121, A61 | M024, M025, M026, M027, M028, M030, M055, M057, M059 | SB2 only |
| Source preview | A122 to A139 | M061, M104, M106 | SA1 builds; SB4 and SB6 reuse |
| Search by every field | A78, A79 | M034, M049, M084 | SA3, SB3, SB4 and SB5, with the same rule for each |
| Digits as hidden actions | A83, A133 | M036, M044 | SA1, SA3, SB2 and SB4 |

## Lots

### Lot 0: shared foundations

#### L0.1: Page frame, buttons, focus and keys

- **Entries (14):** A01, A06 to A08, A18 to A23, A40 to A42, A48
- **Cause:** Every page uses the same few primitives, and these draw and handle focus differently: no page margin, key suffixes in labels, inverse text for focus, one Tab stop per button, and `Escape`, `N`, `Q` and `Ctrl+C` bound in other ways.
- **Target files:** `packages/tui/src/dashboard/{primitives,navigation,ownership,workspace,theme,pointer,index}.js`, `packages/tui/src/dashboard/__tests__/`
- **Owner:** Lot 0 owner (one worker)
- **Starts after:** SB1
- **Work:**
  - One-column page margin; every width is derived from the inner width.
  - One `Action` primitive: no key in the label, white idle border, `›` marker, tones for primary and danger. Space and Enter activate it.
  - One focus group per toolbar or action set. `←`/`→` move inside and skip disabled buttons.
  - The section tabs are the first Tab stop on every page.
  - `exitOnCtrlC: false`: an open dialog takes `Ctrl+C` first, then the page quits. See D6 for running operations.
  - `N` cancels a confirmation, and `Q` follows the legacy rule of each dialog.
- **Tests:** tui `dashboard/__tests__/{primitives,input-ownership,list-navigation,fit}*`
- **Captures:** `s-inventory`, `s-add`, `s-modals2 (keys|ctrlc|mouse)`, `s-extra`

#### L0.2: Filter controls, tables and details

- **Entries (17):** A24 to A38, A147, A148
- **Cause:** Filter boxes, tables and the details pane use fixed sizes and their own text wrapping, instead of the legacy adaptive layout.
- **Target files:** `packages/tui/src/catalogs/facet-menu.js`, `packages/tui/src/dashboard/{primitives,workspace,chrome}.js`
- **Owner:** Lot 0 owner (one worker)
- **Starts after:** L0.1
- **Work:**
  - Port the sizing rules of `control-layout-plan` and `adaptiveColumnWidths` as new code with their own tests, without copying the modules.
  - Rule under the titles with `┼`, legacy cell padding, `...` truncation, gray bold headers.
  - `PgUp/PgDn` in the DETAILS title, which stays visible.
  - Framed or compact actions with the legacy threshold.
  - Menus overlap their control by one row, and a click focuses the control.
  - One detail-field renderer: white bold label, gray value, blank row between fields.
- **Tests:** tui `catalogs/__tests__/catalog-viewport*`, `dashboard/__tests__/{fit,primitives}*`, `inventory/__tests__/installed-screen*`
- **Captures:** `s-inventory`, `s-add`, `s-extra` (140x50 included)

#### L0.3: Dialogs, shortcuts panel, loading and result modals

- **Entries (14):** A13, A14, A16, A17, A43 to A47, A49 to A52, A62
- **Cause:** There is no shared equivalent of the legacy `modalFrame`, `loadingModal` and shortcuts panel, so each screen has its own version.
- **Target files:** `packages/tui/src/dashboard/{primitives,chrome,theme}.js`, new `packages/tui/src/dashboard/dialog.js`, `packages/react-ui/src/dashboard/state.js`
- **Owner:** Lot 0 owner (one worker)
- **Starts after:** L0.2
- **Work:**
  - One dialog frame: title in the border, legacy background and foreground, tone, width, top boundary, first focus and default button.
  - Boxed upper-case button row, and the SHORTCUTS panel under the dialog.
  - Loading modal with the four cat frames, a live message and the title LOADING.
  - Result, error and confirmation variants of the same frame.
  - A shortcuts panel that takes groups from the page: rule, bold cyan keys, dim text, breaks only at `·`.
  - `useDashboardResource` can keep its last value during a reload.
- **Tests:** tui `dashboard/__tests__/*`; react-ui `dashboard/__tests__/dashboard.test.js`; web `client/**/__tests__` (because `state.js` is shared)
- **Captures:** `s-modals`, `s-ops (ouninstall|obulk)`, `s-start`

#### L0.4: Adopt the foundations on marketplace and Manage Catalog pages

- **Entries (23):** A87, M001 to M006, M008 to M011, M015, M116, M117, M119, M125, M128 to M133, M135
- **Cause:** These entries have the same causes as L0.1 to L0.3, on pages that also have local copies (`catalog-management/modal.js`, `plugins/workspace.js`).
- **Target files:** `packages/tui/src/catalog-management/{modal,screen,wizard,transfer,dialogs}.js`, `packages/tui/src/plugins/{workspace,native,index}.js`, `packages/react-ui/src/dashboard/{index,marketplace}.js`
- **Owner:** Lot 0 owner (one worker)
- **Starts after:** L0.3
- **Work:**
  - Replace the local modal, button and field renderers with the shared ones, and delete the unused `loadingModal`.
  - `/` opens a search. `Escape` keeps or clears the text as each legacy page does.
  - Use the shared detail-field renderer in Add, installed plugins, offers and Manage Marketplaces.
  - Remove the blank toolbar row and set button gaps to 1.
- **Tests:** tui `catalog-management/__tests__/*`, `plugins/__tests__/{list-navigation,feedback-colors,plugins}*`
- **Captures:** market `catalogs*`, `marketplace-*`, `plugins-focus`, `offers-focus`, `manage-focus`

### Stream A

#### SA1: Preview and audit

- **Entries (19):** A59, A122 to A139
- **Cause:** The source page renders a fixed number of rows (15) and a flat list, instead of a pane sized to the terminal with a tree. The audit view drops the line and the message.
- **Target files:** `packages/tui/src/source-inspection/index.js`, new `packages/tui/src/source-inspection/{source-pane,file-tree,audit-pane}.js`, `packages/react-ui/src/source-inspection/index.js`
- **Owner:** Stream A
- **Starts after:** L0.4
- **Work:**
  - First fix A122: page over wrapped lines, so that every source line can be reached. RED: a file of more than 40 lines shows each line on one page.
  - Split the panes into modules that the contribution review (SB6) can import.
  - Tree rooted at the resource, main file opened first, legacy search and `Enter` behaviour, `[` and `]`.
  - Audit lines as `WARNING path:line [code] message`, with pages.
  - Highlighting and gray gutter; mouse focus and wheel.
- **Tests:** tui `source-inspection/__tests__/*`; react-ui `source-inspection/__tests__/*`; web `client/source-inspection/__tests__/*`
- **Captures:** `s-modals2 prev`, `s-skillmd`

#### SA2: Install, update and removal dialogs

- **Entries (21):** A56, A58, A92 to A110
- **Cause:** One generic options dialog and one generic “REVIEW CHANGES” dialog replace the separate legacy dialogs, and the dialog stays open after the result.
- **Target files:** `packages/react-ui/src/dashboard/operations.js`, new `packages/tui/src/installations/dialogs.js`, `packages/node-adapters/src/installations/index.js` (progress messages and audit details only)
- **Owner:** Stream A
- **Starts after:** SA1
- **Work:**
  - Pass the action to a terminal review renderer: title, question, paths, safeguard text, button and tone for install, update, uninstall, remove, permanent removal and conflict.
  - Destinations as the legacy multi-select, with names, paths and `[Installed]`.
  - Confirmation first, then prepare, audit and apply under the loading modal. Every guarantee G1 to G3 stays.
  - Error dialog for a blocked audit, with line and message for each finding.
  - Close on success and show MESSAGE in the details.
- **Tests:** tui `inventory/__tests__/*`, `catalogs/__tests__/catalog-input*`; react-ui `dashboard/__tests__/*`; node-adapters `installations/__tests__/*`; web `client/catalogs/__tests__/catalog-installation*`; CLI install, update and uninstall tests when `node-adapters` changes
- **Captures:** `s-modals (iskill|imenu|iapply|iagent|iinstr|iinstalled|iaudit|ioffline)`, `s-ops (oupdate|oconflict|oagentup|ouninstall|oremove)`, `s-modals2 conflict`

#### SA3: Add page

- **Entries (17):** A55, A75 to A86, A88 to A91
- **Cause:** The Add list keeps its own matching, focus and detail code, which differs from the inventory page. It also reloads its data each time it opens.
- **Target files:** `packages/tui/src/catalogs/index.js`, `packages/react-ui/src/catalogs/index.js`, `packages/react-ui/src/dashboard/index.js` (`browseDetails`, `browseMetadata`)
- **Owner:** Stream A
- **Starts after:** SA2
- **Work:**
  - Search every legacy field, word by word, and sort by relevance. Put the pure rule in `domain` when the Web can use it unchanged.
  - INSTALLED shows the scope, or the number of plugin clients.
  - Row colours, editing state, empty text, `D`, focus order; no digit selection.
  - Details with the original name, INSTALLED IN, PINNED SOURCE, MESSAGE and the state of each plugin client.
- **Tests:** tui `catalogs/__tests__/*`; react-ui `catalogs/__tests__/*`, `dashboard/__tests__/*`; web `client/catalogs/__tests__/*`; domain tests if the rule moves there
- **Captures:** `s-add`, `s-extra`, `s-empty`, `s-ops ocatalog`

#### SA4: Inventory page and contextual shortcuts

- **Entries (12):** A11, A12, A15, A39, A57, A111 to A113, A146, N01, N04, N05
- **Also closes:** the remaining parts of A17 (L0.3), A80, A81 and A90 (SA3), and A103 (SA2)
- **Cause:** The page state (selection, scope, search) is not given to the shortcuts panel or to the toolbar, and update-all uses the review flow of a single update.
- **Target files:** `packages/tui/src/inventory/{index,screen}.js`, `packages/tui/src/catalogs/index.js`, `packages/react-ui/src/dashboard/{inventory,operations}.js`
- **Owner:** Stream A
- **Starts after:** SA3
- **Work:**
  - Shortcut groups built from the page state, for Inventory and Add.
  - Resource actions move to the toolbar when the details are hidden.
  - Update all starts at once, with progress per resource and a notice. G2 stays: a locally modified copy is skipped, never overwritten.
  - The next row is selected after a removal.
  - Metadata fields (A146): extend the fixture so that a capture shows them, and match what legacy really displays.
- **Tests:** tui `inventory/__tests__/*`, `dashboard/__tests__/list-navigation*`; react-ui `dashboard/__tests__/*`, `inventory/__tests__/*`
- **Captures:** `s-inventory`, `s-ops (obulk|omany|ouninstall|oremove)`, `s-extra`

#### SA5: Revisions

- **Entries (7):** A60, A140 to A145
- **Cause:** The revision dialog is narrow and not windowed, and Inventory opens another surface than Add.
- **Target files:** `packages/tui/src/source-inspection/revisions.js`, `packages/react-ui/src/dashboard/index.js` (`browseHistory`)
- **Owner:** Stream A
- **Starts after:** SA4
- **Work:**
  - Dialog of `columns − 4`, one row per commit, at most 14 rows, `Showing 1-14 of 25 commits.`
  - The same dialog from Inventory, followed by CONFIRM UPDATE.
  - PLUGIN REVISIONS with date, version and preview.
  - Full dates: see D5.
- **Tests:** tui `source-inspection/__tests__/*`; react-ui `dashboard/__tests__/*`
- **Captures:** `s-modals2 (rev|installrev)`

#### SA6: Startup, header, notices and guide

- **Entries (23):** A02 to A05, A09, A10, A53, A54, A63 to A74, N02, N03, N16
- **Also closes:** the remaining parts of A52 (L0.3) and A105 (SA2)
- **Cause:** Loading, failed and empty states are not separated in the page, and the header, guide and notices were written again with other texts.
- **Target files:** `packages/tui/src/dashboard/{workspace,mascot,chrome,guide}.js`, `packages/react-ui/src/dashboard/index.js`, `packages/react-ui/src/onboarding/index.js`, `packages/node-adapters/src/dashboard/` (error codes and texts)
- **Owner:** Stream A
- **Starts after:** SA5
- **Work:**
  - Separate states for loading, failed and empty. The list stays visible during a refresh.
  - COULD NOT LOAD WORKSPACE and INVENTORY MIGRATION REQUIRED modals. Test the migration modal with an injected error, because no older version exists.
  - Legacy error texts with code, path and advice.
  - Guide, update notice and self-update steps with the legacy texts, passed from `packages/tui`.
  - Mascot gradient and activities, wordmark, cards.
- **Tests:** tui `dashboard/__tests__/{launch,fit}*`; react-ui `onboarding/__tests__/*`, `dashboard/__tests__/*`; node-adapters `dashboard/__tests__/*`; web `client/dashboard/__tests__/*`
- **Captures:** `s-start`, `s-modals (guide|version)`, `s-ops (oerror|omigrate|ocatalog|ostartfail)`, `s-empty`

### Stream B

#### SB1: Functional failures and source normalization (started)

- **Entries (7):** M037, M038, M058, M063, M075, M088, M100
- **Cause:** Native clients report a repository as a URL, `owner/name` or `GitHub: owner/name`. Only one form is recognized, so grouping, Copilot Project installs and contributions fail. Separately, a registration result is dropped and a choice field accepts text.
- **Target files:** `packages/node-adapters/src/plugins/index.js`, `packages/node-adapters/src/contributions/resolver.js`, `packages/tui/src/plugins/index.js`, `packages/tui/src/contributions/screen.js`, `packages/react-ui/src/plugins/index.js`, `packages/react-ui/src/dashboard/marketplace.js`
- **Owner:** Stream B
- **Starts after:** — (first lot)
- **Work:**
  - One normalization of the source, used for grouping, activation and contributions.
  - Merge installed plugins that are no longer offered.
  - Show every registration outcome in the existing dialog; SB5 gives it the final look.
  - A choice field ignores text.
- **Tests:** node-adapters `plugins/__tests__/*`, `contributions/__tests__/*`; tui `plugins/__tests__/{registration,plugins}*`, `contributions/__tests__/*`; react-ui `plugins/__tests__/*`, `dashboard/__tests__/*`; CLI `plugins/__tests__/native-cli*`; web `server/plugins/__tests__/*`, `client/plugins/__tests__/*`
- **Captures:** market `offers`, `offers-install-copilot`, `offers-actions-hidden`, `manage`, `manage-register-failed`, `manage-contribute*`, `contribute-typing`

#### SB2: Plugin action and installation dialogs

- **Entries (22):** A61, A114 to A121, M024 to M030, M036, M055 to M057, M059, M060
- **Cause:** Installed plugins, offers and Add share `NativeConsent`, the numbered target menu and the inline status line. The same fix gives all three the legacy dialogs.
- **Target files:** `packages/tui/src/plugins/{native,install,operation}.js`, new `packages/tui/src/plugins/dialogs.js`, `packages/react-ui/src/dashboard/marketplace.js` (install state), `packages/node-adapters/src/plugins/index.js` (review data only)
- **Owner:** Stream B
- **Starts after:** SA6
- **Work:**
  - Safety entries first: Cancel is the default (M026), then review data and warnings (A117, M025, M027, M059).
  - INSTALL PLUGIN, INSTALL OPTIONS, CONFIRM INSTALL, CONFIRM PROJECT ACTIVATION, CONFIRM MARKETPLACE REGISTRATION and MANAGE PLUGIN.
  - NATIVE APPROVAL REQUIRED with APPROVE. The code sends the exact digest of the command on screen (G4).
  - Loading and result modals; remove digit activation.
  - Registration order: see D1.
- **Tests:** tui `plugins/__tests__/*`; application `plugins/__tests__/registrations.test.js`; web `client/plugins/__tests__/*`; CLI native tests if `node-adapters` changes
- **Captures:** `s-modals iplugin`, `s-modals2 (pregister|pmarket|papprove)`; market `plugins-manage`, `plugins-uninstall`, `plugins-update-approval`, `plugins-action*`, `plugins-digit`, `offers-install*`

#### SB3: Installed plugins page

- **Entries (17):** M007, M012 to M014, M016 to M023, M031 to M035
- **Cause:** The page was not built on the inventory page, so columns, texts, search, keys and states differ.
- **Target files:** `packages/tui/src/plugins/{native,workspace}.js`, `packages/react-ui/src/dashboard/marketplace.js`
- **Owner:** Stream B
- **Starts after:** SB2
- **Work:**
  - Rows, details, search fields, notices and empty texts of the legacy page.
  - Shortcut groups from the page state, for the three marketplace pages.
  - `D` hides the details, and the search text survives a section change.
  - Load errors keep the page and its toolbar.
  - Remove “Inspect plugin”.
- **Tests:** tui `plugins/__tests__/{plugins,list-navigation}*`; react-ui `dashboard/__tests__/*`
- **Captures:** market `plugins*`, `marketplace-state`, `marketplace-keys`

#### SB4: Marketplace offers page

- **Entries (20):** M039 to M054, M061, M062, N06, N07
- **Cause:** The offers page has its own list, filters, issues and preview instead of the legacy ones.
- **Target files:** `packages/tui/src/plugins/workspace.js`, `packages/react-ui/src/dashboard/marketplace.js`
- **Owner:** Stream B
- **Starts after:** SB3
- **Work:**
  - Filter menus from L0.2, with full names and every registered marketplace.
  - All clients in the details, the plugin source, `Enter` installs.
  - Issues dialog: real failures only, including missing clients.
  - `P` opens the preview screen of SA1, with the legacy loading and error modals.
- **Tests:** tui `plugins/__tests__/*`; react-ui `dashboard/__tests__/*`; web `client/plugins/__tests__/*`
- **Captures:** market `offers*`, `plugins-noclients`

#### SB5: Manage Marketplaces page

- **Entries (24):** M064 to M074, M076 to M087, N08
- **Cause:** Actions are numbered text for each client, instead of four actions on a grouped source with a client picker.
- **Target files:** `packages/tui/src/plugins/index.js`, `packages/react-ui/src/plugins/index.js`
- **Owner:** Stream B
- **Starts after:** SB4
- **Work:**
  - Safety first: review and default Cancel for REMOVE (M077) and REFRESH (M076).
  - Four framed actions, client picker, legacy keys.
  - Two-step REGISTER MARKETPLACE, CONFIRM REGISTRATION, results dialog.
  - Search by source, issues with their cause, selection kept by a stable key.
- **Tests:** tui `plugins/__tests__/{registration,marketplace-removal,running-operation}*`; react-ui `plugins/__tests__/*`; web `client/plugins/__tests__/*`
- **Captures:** market `manage*`

#### SB6: Contributions

- **Entries (33):** M089 to M099, M101 to M115, N09 to N15
- **Cause:** Both contribution flows were reduced to one form with free text and one list of complete files, and they submit without a confirmation.
- **Target files:** `packages/tui/src/contributions/{index,screen}.js`, new `packages/tui/src/contributions/{setup,review}.js`, `packages/react-ui/src/contributions/index.js`, `packages/application/src/contributions/index.js`, `packages/node-adapters/src/contributions/{index,resolver}.js`
- **Owner:** Stream B
- **Starts after:** SB5
- **Work:**
  - Safety first: confirmation before a pull request (M093, M110) and a description (M094).
  - Prefilled lists for the catalog, local copy and repository directory.
  - FILES, PR DETAILS and EXCLUDED tabs, using the panes of SA1; diff for each file; exclusions checked again before the submission (G5).
  - Legacy errors, loading and result screens.
- **Tests:** tui `contributions/__tests__/*`; application and node-adapters `contributions/__tests__/*`; react-ui `contributions/__tests__/*`; CLI contribute tests; web `client/contributions/__tests__/*`, `server/contributions/__tests__/*`
- **Captures:** market `contribute*`, `manage-contribute*`

#### SB7: Manage Catalog

- **Entries (17):** M118, M120 to M124, M126, M127, M134, M136 to M143
- **Cause:** After L0.4 only page rules, texts and the content of the import and export dialogs differ.
- **Target files:** `packages/tui/src/catalog-management/{screen,dialogs,transfer,wizard}.js`
- **Owner:** Stream B
- **Starts after:** SB6
- **Work:**
  - UNKNOWN status, first match selected while searching, no details pane without a match.
  - Only `Delete` opens the removal dialog.
  - Legacy texts, order, colours and window sizes for refresh, import and export.
  - M127 stays as it is (D4).
- **Tests:** tui `catalog-management/__tests__/*`; react-ui `catalog-management/__tests__/*`
- **Captures:** market `catalogs*`

### F: counter-review

- **Entries:** none of its own. It checks all 298.
- **Owner:** a worker that wrote none of the lots. It has read access to the code, and only edits the tracker.
- **Starts after:** SB7 and the answers to D1 to D21.
- **Work:**
  - Rebuild both products from the final tree and run every capture script at 160x50 and 220x60, and the main pages at 140x50.
  - Compare text and styles of every frame pair, not only the entries. Mask only the version, temporary paths and mascot frames.
  - Check each ID again, and add new differences to the tracker from N08 on. They go back to the owner of the file, and their captures run again.
  - Check G1 to G6 with their tests, and the last-content-on-disk assertion of G2.
  - Repeat until a complete run finds only accepted differences.
- **Gates, after the last edit:** `pnpm run architecture:check`, `pnpm run architecture:test`, `pnpm run format:check`, `pnpm run docs:test`, `pnpm run coverage:packages`, `pnpm run app:test:contract`, `pnpm --filter @grasdouble/kitia run test:cutover` (with `KITIA_BROWSER_CHANNEL=chrome` when no test browser is installed).
- **Documents:** update the feature matrix and the existing major changeset `.changeset/clear-local-inspection.md`, where this work changes what they say: the review before changes, update all, contributions, clipboard failure and catalog status. Do not add a second changeset.

## Done

The plan is complete when every ID is `fixed` or `kept by decision`, the last complete run of F has no unexplained difference, all gates pass after the last edit, and the user has reviewed the dashboard. Real native clients, a real GitHub submission, Linux and Windows stay in [release verification](../release-verification.md).
