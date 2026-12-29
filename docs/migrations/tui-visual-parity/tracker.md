# TUI parity tracker

Progress of the [plan](plan.md). Baseline: commit `caf7bef`.

**Status:** every lot is done, and the counter-review (F) is closed. No entry is open. The user kept five differences: A107 (D2), M127 (D4), N39 (D22), N40 (D23) and N46 (D24). The user has answered every decision.

## Summary

| Status | Entries |
| --- | ---: |
| Fixed | 332 |
| Kept by decision | 5 |
| Open | 0 |
| **Total** | **337** |

- **Open:** not finished, or finished without evidence.
- **Fixed:** the test passes, and the capture matches the legacy one.
- **Kept by decision:** the user accepted the difference. Name the decision. An entry that matches except for a detail kept by a decision stays fixed, and names it.

## Decisions

| ID | Entries | Subject | Answer of the user |
| --- | --- | --- | --- |
| D1 | A118 | Registration before the installation consent | Decided by the user: keep the current behaviour |
| D2 | A107 | GH REQUESTS OVERWRITE | Decided by the user: do not add the dialog |
| D3 | A57, A56 | Progress texts that name the GitHub CLI | Decided by the user: keep the current behaviour |
| D4 | M127 | Fast wheel steps are lost | Decided by the user: keep the current behaviour |
| D5 | A142 | Commit date cut to `2026-...` | Decided by the user: keep the current behaviour |
| D6 | A41 | `Ctrl+C` while an operation runs | Decided by the user: keep the current behaviour |
| D7 | M130 | `Enter` in CONFIRM CATALOG REMOVAL | Decided by the user: keep the current behaviour |
| D8 | A101, A102 | Texts of two confirmations | Decided by the user: keep the current behaviour |
| D9 | A101, A102 | Files that the update and uninstall questions do not name | Decided by the user: keep the current behaviour |
| D10 | A73 | Changelog link of the version notice | Decided by the user: keep the current behaviour |
| D11 | A105 | `(exit 1)` after `Action failed` | Decided by the user: keep the current behaviour |
| D12 | M055 | Source read before a catalog plugin installation | Decided by the user: the TUI does not read the pinned source; the Web stays as it is |
| D13 | M057 | Dialog after a refused command, when a marketplace was just registered | Decided by the user: keep the current behaviour |
| D14 | M057 | `name@marketplace` in the commands of Copilot | Decided by the user: keep `name@marketplace` |
| D15 | M012 | Selection of Marketplace apart from the one of Catalog | Decided by the user: keep the current behaviour |
| D16 | M066 | SSH address kept by Add to clients | Decided by the user: keep the current behaviour |
| D17 | M092 | Marketplace manifest in a plugin proposal | Decided: matches legacy, in the three interfaces |
| D18 | M104 | External links block a proposal | Decided by the user: matches legacy, in the three interfaces |
| D19 | M061 | One word of the sentence on an unverified source | Decided by the user: corrected, also in the Web |
| D20 | M137 | Text of a failed Git command | Decided by the user: keep the current behaviour |
| D21 | N12 | Personal fork without write access | Decided: matches legacy, in the three interfaces |
| D22 | N39 | A repository without any resource is accepted as a catalog | Decided by the user: no change; a repository without resources stays accepted |
| D23 | N40 | Defects of legacy that are not copied | Decided by the user: keep the current behaviour |
| D24 | N46 | Installation without a network | Decided by the user: keep the current behaviour |
| D25 | M104 | Password in a URL | Decided by the user: it blocks a proposal, stricter than legacy, in the three interfaces |

## Lots

Lot status: `not started`, `in progress`, `blocked`, `done`.

| Lot | Content | Entries | Fixed | Kept | Status | Worker | Starting SHA |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| L0.1 | Page frame, buttons, focus and keys | 14 | 14 | 0 | done | `ReviewAdd` | `caf7bef` |
| L0.2 | Filter controls, tables and details | 17 | 17 | 0 | done | `ReviewAdd` | `caf7bef` |
| L0.3 | Dialogs, shortcuts panel, loading and result modals | 14 | 14 | 0 | done | `ReviewAdd` | `caf7bef` |
| L0.4 | Adopt the foundations on marketplace and Manage Catalog pages | 23 | 23 | 0 | done | `ReviewAdd` | `caf7bef` |
| SA1 | Preview and audit | 19 | 19 | 0 | done | `ReviewAdd` | `caf7bef` |
| SA2 | Install, update and removal dialogs | 21 | 20 | 1 | done | `ReviewAdd` | `caf7bef` |
| SA3 | Add page | 17 | 17 | 0 | done | `ReviewAdd` | `caf7bef` |
| SA4 | Inventory page and contextual shortcuts | 12 | 12 | 0 | done | `ReviewAdd` | `caf7bef` |
| SA5 | Revisions | 7 | 7 | 0 | done | `ReviewAdd` | `caf7bef` |
| SA6 | Startup, header, notices and guide | 23 | 23 | 0 | done | `ReviewAdd` | `caf7bef` |
| SB1 | Functional failures and source normalization (started) | 7 | 7 | 0 | done | `ReviewMarket` | `caf7bef` |
| SB2 | Plugin action and installation dialogs | 22 | 22 | 0 | done | `ReviewMarket` | `caf7bef` |
| SB3 | Installed plugins page | 17 | 17 | 0 | done | `ReviewMarket` | `caf7bef` |
| SB4 | Marketplace offers page | 20 | 20 | 0 | done | `ReviewMarket` | `caf7bef` |
| SB5 | Manage Marketplaces page | 24 | 24 | 0 | done | `ReviewMarket` | `caf7bef` |
| SB6 | Contributions | 33 | 33 | 0 | done | `ReviewMarket` | `caf7bef` |
| SB7 | Manage Catalog | 17 | 16 | 1 | done | `ReviewMarket` | `caf7bef` |
| F | Counter-review | 30 | 27 | 3 | done | `FinalReview` | `caf7bef` |

## Evidence

Add one section for each lot when it ends, with this content:

- branch, starting SHA, worker session and changed files;
- RED and GREEN: exact command and assertion, for each behaviour;
- other tests and gates that ran after the last edit, with their results;
- captures that ran, with sizes, and remaining differences;
- CLI and Web: not affected, same output, or changed on purpose, with the command that proves it;
- skills, agents, instructions and plugins: what was checked.

### SB1

- **Branch and start:** `noofreuuuh/refactor-code-with-rules-pro` at `caf7bef`, worker `ReviewMarket`. Not committed.
- **Changes:** one rule for marketplace sources in `packages/domain/src/plugins/index.js`, used by the application, the adapters and the CLI. Registration outcomes, consent defaults, contribution titles and descriptions. New local control `packages/tui/src/plugins/consent.js`: Cancel is selected first, and an approval needs `Y`, or an arrow and `Enter`.
- **RED:** the new assertions failed for the reported reasons, for example `Contribution source must be a GitHub repository URL` in `node-adapters` `contributions/__tests__/resolver.test.js`. The domain and notice helpers could only fail as “not defined”. The Web and CLI assertions were added after the fix and have no RED.
- **GREEN, run again before Lot 0:** domain 29, application 102, node-adapters 136, react-ui 41, cli 97, web 76, tui 181, all passing. `pnpm run architecture:check` passes.
- **Captures:** `offers`, `offers-install-copilot`, `offers-actions-hidden`, `manage`, `manage-register*`, `manage-remove`, `manage-contribute*`, `contribute*`, `plugins-uninstall` at 160x50 and 220x60. The rows, counts and operations match. The frames still differ in layout, which other entries cover.
- **Interfaces:** the source rule and the pull request texts apply to CLI, TUI and Web on purpose; the feature matrix, the CLI contract and the changeset are updated. The consent keys apply to the TUI only.
- **Corrections to the report of the worker:** the search by source is M084, not M086, and the unsupported source text is M097, not M098. M086 and M098 are still open.
- **Partly fixed in other lots:** M025, M027, M053, M059, M076, M077, M093, M097 and M110. Their status names what is missing.

### Lot 0 (L0.1 to L0.4)

- **Branch and start:** `noofreuuuh/refactor-code-with-rules-pro` at `caf7bef` plus the uncommitted SB1 changes, worker `ReviewAdd`. Not committed.
- **New files:** `packages/tui/src/dashboard/{focus,layout,details,dialog,shortcuts,safe-text}.js`.
- **Changed files:** `packages/tui/src/dashboard/{primitives,workspace,chrome,navigation,ownership,theme,size-gate,guide,index,launch}.js`, `catalogs/{index,facet-menu}.js`, `inventory/screen.js`, `catalog-management/{screen,modal,dialogs,wizard,transfer}.js`, `plugins/{workspace,native,index,consent}.js`, `contributions/screen.js`, `source-inspection/revisions.js`, and `packages/react-ui/src/dashboard/{index,operations,marketplace}.js`.
- **RED:** the new test files ran against a copy of the tree with the dashboard files of `caf7bef`. Command, in `packages/tui`: `node --test --test-reporter=spec src/dashboard/__tests__/<file>`.
  - L0.1, `controls.integration.test.js`: all six tests that finished failed, for example on `/│ {2}› Catalog 1 {4}Marketplace/`. The run then stopped at the test that quits with `q`, which never ended.
  - L0.2, `workspace.integration.test.js`: 7 of 7 failed, for example on `/^ │INSTALLED RESOURCES +2 results│ DETAILS +│ *$/` and `/│ DETAILS +PgUp\/PgDn│/`. `layout.test.js` could only fail because its module did not exist.
  - L0.3, `dialog.integration.test.js`: 5 of 5 failed, for example on `/│ +│ VALIDATE │ │ CANCEL │ │/`. The tests of the loading modal and of `shortcuts.js` have no RED run.
  - L0.4, `the marketplace pages share the grouped actions, the scope order and the slash key`: failed on `/› Search/`. The added assertions on `CLOSE` and on the plugin colours have no RED run.
- **GREEN, after the last edit:** tui 214, react-ui 41, web 76, documentation 2, all passing; `pnpm run architecture:check` and `oxfmt --check` pass. Earlier in the lot: cli 97, application 102, domain 29; their packages did not change in Lot 0.
- **Changed tests:** assertions that fixed the old layout, labels, Tab order or dialog keys now describe the legacy ones.
- **Captures:** every stream A scenario and the 91 marketplace scenarios, at 160x50 and 220x60. After the last edit only Inventory, Add, `catalogs`, `catalogs-remove`, `offers`, `plugins` and `manage` ran again. A few scenarios lost keys under load; the ones that matter here ran again alone, at 160x50.
  - **Inventory:** at 160x50, 26 of 31 frames differ only in the text of the first shortcuts line (A11). The others depend on the hidden details, the search and its shortcuts.
  - **Manage Catalog dialogs:** the rows of the dialogs match. The page behind them differs by its height (M118) and by the status of an unreachable catalog (M120).
  - **Tab order:** the focus marker is on the same control at every step of `invf`, `plugins-focus`, `offers-focus`, `manage-focus` and `catalogs-focus`.
- **Interfaces:** the CLI is not affected. The shared pages receive terminal slots, so the Web output is the same; its suite proves it. The feature matrix names the new Tab stop and the default of confirmations. The changeset is still true.
- **Artifact kinds:** the tables, details and dialogs are shared by skills, agents, instructions and plugins; the captures contain all four.
- **Also fixed:** M017, M039, M045 and M121. M014, M122 and M137 are partly fixed.
- **Different on purpose:** `Ctrl+C` still quits while an operation runs (D6). In CONFIRM CATALOG REMOVAL, legacy highlights BACK but removes on `Enter`; here `Enter` takes the highlighted button, arrows move it, and the hint says so (D7).
- **D7, RED and GREEN:** `Enter takes the highlighted button of a removal, which is Back until an arrow moves it` in `catalog-management.test.js` failed because `Enter` removed `alpha`, then passed.

### SA1

- **Branch and start:** `noofreuuuh/refactor-code-with-rules-pro` at `caf7bef` plus the uncommitted SB1 and Lot 0 changes, worker `ReviewAdd`. Not committed.
- **Changed files:** `packages/tui/src/source-inspection/*`, `packages/tui/src/dashboard/{failure,dialog,theme,primitives}.js`, `packages/react-ui/src/{dashboard,source-inspection}/index.js`. New dependency of `packages/tui`: `prismjs`.
- **RED:** in `packages/tui`, `node --test src/source-inspection/__tests__/preview.integration.test.js` on the state before the lot: 8 of 9 failed, for example on `/SOURCE PREVIEW · .+ \/ skill:review/`. The test of Tab and Escape has no RED.
- **Captures:** `prev-01` to `prev-10`, `prevagent`, `prevplugin`, `prevlocal` and `skillmd` have no different row, in text or in style, at 160x50 and 220x60. The first run after the last edit lost keys in five 220x60 frames; two more runs had no difference.
- **Remaining:** legacy drops the last empty line of a file; the new preview numbers it (`prevfind`, one row). A failed preview quotes the error of the local clone instead of the one of the GitHub CLI (`prevfail`).
- **Interfaces:** the CLI is not affected. The preview is a terminal slot, so the Web output is the same; its suite proves it.
- **Artifact kinds:** the captures contain a skill, an agent, a plugin and an installed copy; instructions use the same component.

### SA2

- **Branch and start:** as SA1, plus the SA1 changes. Not committed.
- **Changed files:** `packages/tui/src/installations/*`, `packages/tui/src/dashboard/dialog.js`, `packages/tui/src/inventory/screen.js`, `packages/domain/src/installations/index.js`, `packages/application/src/installations/index.js`, `packages/node-adapters/src/{dashboard/reviews,catalog-management/source,source-inspection/index}.js`, `packages/react-ui/src/dashboard/{index,operations}.js`.
- **RED:** in `packages/tui`, `node --test src/installations/__tests__/changes.integration.test.js` on the state before the lot: 12 of 12 failed. The test of the reported steps in `node-adapters` received `[]`.
- **Safety:** a file that changes after LOCAL CONFLICT is shown is not overwritten by the consent already given: the conflict is asked again. The packaged test `installed Ink asks before it replaces a local change, and again when the file changes after the question` proves it for skills, agents and instructions.
- **Captures:** the install options, CONFIRM INSTALL and LOCAL CONFLICT dialogs match in text and style at 160x50 and 220x60, except the fixture path after `Target:`. The progress dialogs match when both sides are at the same step; the steps last a different time. The confirmation of a chosen revision differs by D8, and the ones of a skill with several files by D9.
- **Remaining:** A107 (D2). The progress texts follow D3. A failure says `Action failed:` without `(exit 1)`, because no process ends. An update that finds nothing newer in the fixture says `Updated …` where legacy says `No source skill updates available.`
- **Closed from Lot 0:** A50 and A51.
- **Interfaces:** the CLI is not affected. The dialogs are terminal slots, so the Web output is the same; its suite and the packaged browser tests prove it.
- **Artifact kinds:** skills, agents and instructions; the plugin dialogs belong to SB2.

### SA3

- **Branch and start:** as SA2, plus the SA2 changes. Not committed.
- **Changed files:** `packages/tui/src/catalogs/*`, `packages/tui/src/dashboard/{chrome,details,launch,primitives}.js`, `packages/react-ui/src/{catalogs,dashboard}/index.js`.
- **RED:** in `packages/tui`, `node --test src/catalogs/__tests__/add.integration.test.js` on the state before the lot: 7 of 9 failed. The tests of the licence filter and of Add opening without a wait have no RED.
- **Captures:** every `add`, `addf` and `addm` frame, at 160x50 and 220x60. The remaining rows are the accepted Tag and Status filters with their shortcuts, one more line of details while searching or for an empty list, and `ENTER install plugin` (A11, SA4). The `›` marker follows the legacy one with two more stops, for the added filters.
- **Interfaces:** the CLI is not affected. The search over the details, the order by relevance and the state of the clients are terminal only; the Web search is unchanged and its suite passes.
- **Artifact kinds:** the list contains skills, agents, instructions and plugins.

### Checks after SA1 to SA3

- **Correction:** the GREEN of SB1, Lot 0, SA1 and SA2 had not run `pnpm --filter @grasdouble/kitia run test:cutover`. It had 46 failures out of 75; the same suite passes 75 of 75 at `caf7bef`. The scripts now follow the new screens and keep their checks of files, inventories and recorded commands.
- **Defect it found:** with a long review, the heading `Confirm publication` was not visible, and the tabs above lost their row. `a long review and its publication question fit below the dashboard header` in `contribution-input.integration.test.js` failed with `43 !== 40`, then passed.
- **Defect of SB1, fixed:** registering a known GitHub marketplace in another client rewrote every address to `https`, so a repository that only answers to SSH would fail. The address is now sent as it was reported, without the `GitHub:` or `URL:` label. `a reported registration is added to another client as reported…` in `application` `plugins/__tests__/plugins.test.js` failed for `URL: git@github.com:acme/tools.git`, then passed. The Web sends the same command as at `caf7bef`.
- **Results after the last edit:** `test:cutover` 75 of 75, `test:package-smoke`, `validate`, `format:check`, `architecture:test`, `architecture:check`, `coverage:packages`, and the Web `build` and `test:termless` all pass.

### SA4

- **Branch and start:** `noofreuuuh/refactor-code-with-rules-pro` at `caf7bef` plus the uncommitted changes of the lots before, worker `ReviewAdd`. Not committed.
- **Changed files:** `packages/tui/src/{inventory,catalogs,installations}/*`, new `installations/bulk.js`, `catalogs/labels.js` and `inventory/catalog-labels.js`, `packages/tui/src/dashboard/{chrome,details,dialog,ownership,primitives}.js`, `packages/react-ui/src/dashboard/{index,inventory}.js`, `packages/application/src/installations/index.js`, `packages/node-adapters/src/dashboard/{reviews,resources}.js`.
- **RED:** the tests ran on the tree before the lot, in `packages/tui`: `node --test src/inventory/__tests__/*.test.js src/installations/__tests__/changes*.test.js src/catalogs/__tests__/*.test.js`. They failed for example on `/user: Refusing to overwrite locally modified Fixture catalog skill files: …/`, on `/\x1b\[33m {3}local-01 /` (N04) and on `/Fixture\[agents\]/` (N01). For A103, that tree said `Updated Fixture catalog skill` when nothing had changed.
- **Safety:** update all never overwrites a local change, also one made after the list was read, and a blocked audit writes nothing. `update all starts at once, skips a skill with a local change or a blocked audit, and tells the result` checks the files on disk.
- **A146:** legacy only merges the description and the licence of the index into the inventory, so it never shows CATEGORY, TAGS or USE WHEN. The captures with that metadata are the same on both sides, so nothing was added.
- **Remaining:** the accepted Tag and Status filters in Add. The fake `gh` of the fixture finds no update, so legacy says `No skill updates available.` where the new product updates the two skills and says so.
- **Interfaces:** the CLI is not affected. The Web keeps its review of update all; its suite proves it.
- **Artifact kinds:** the list and the shortcuts were checked with skills, agents, instructions and plugins; update all is for skills only, as in legacy.

### SA5

- **Branch and start:** as SA4, plus the SA4 changes. Not committed.
- **Changed files:** `packages/tui/src/source-inspection/{revisions,index,navigation}.js`, `packages/tui/src/dashboard/{dialog,shortcuts}.js`, `packages/react-ui/src/dashboard/index.js`, `packages/node-adapters/src/source-inspection/index.js`. `revisions-pane.js` is removed.
- **RED:** `node --test src/source-inspection/__tests__/revisions.integration.test.js` in `packages/tui`: 4 of 4 failed on the tree before, for example on `/│ Showing 1-14 of 17 commits\. +│/`.
- **Remaining:** the full dates (D5), the texts of D8 and D9, and the fixture paths, at both sizes.
- **Interfaces:** the CLI is not affected. The Web still opens the inspection first; its suite proves it.
- **Artifact kinds:** skills and agents for the commits, and plugins for their own dialog. Instructions use the dialog of the commits; the packaged test replaces a skill, an agent and an instruction by a chosen commit.

### SA6

- **Branch and start:** as SA5, plus the SA5 changes. Not committed.
- **Changed files:** new `packages/tui/src/dashboard/notices.js`, `packages/tui/src/inventory/failures.js` and `packages/react-ui/src/dashboard/workspace.js`; `packages/tui/src/dashboard/{guide,mascot,workspace,dialog}.js`, `packages/tui/src/source-inspection/{index,preview}.js`, `packages/react-ui/src/dashboard/index.js`, `packages/node-adapters/src/{dashboard,diagnostics}/*`, `packages/domain/src/inventory/index.js`.
- **RED:** `node --test src/dashboard/__tests__/startup.integration.test.js src/source-inspection/__tests__/source-inspection.test.js` in `packages/tui`: the 10 new startup tests and the tests of N02 and N03 failed on the tree before, for example on `/┌─ COULD NOT LOAD WORKSPACE ─/`. `notices.test.js` could only fail because its module did not exist.
- **Captures:** 76 of 98 frames at 160x50 and 75 of 97 at 220x60 are the same in text and style. The others show D3, D8, D9, D10, the fixture, the height of Manage Catalog behind the guide (M118, SB7), or an animation or wait at another step. The migration modal has a test with injected data, because no older version exists.
- **Remaining:** `(exit 1)` (D11). A failed preview names the file, repository and revision, then the error of Git instead of the one of the GitHub CLI.
- **Interfaces:** the CLI is not affected. The modals and notices are terminal slots, so the Web output is the same; its suite proves it.
- **Artifact kinds:** N03 is for the `SKILL.md` of an offered skill only; its other files, agents, instructions, plugins and installed copies keep their last line, as in legacy.
- **Flaky tests:** the packaged driver took a carriage return that the pseudo-terminal repeats when its buffer is full (74 of 20,000 lines in a separate run) for a blank row. It now ignores the repetition. The first-run test of `launch.test.js` failed once after SA3: its wait after `Escape` also accepted a repaint with the guide still open, and a key sent within about 48 ms of `Escape` is lost. With a repaint forced right after `Escape`, the old wait failed 10 of 10 times on the same assertion, `/Installed native plugins/`, and the new wait, which needs the guide to be closed, passed 10 of 10.

### Checks after SA4 to SA6

After the last code edit, all passing: domain 30, application 102, node-adapters 137, react-ui 44, cli 97, web 76, tui 273; `test:cutover` 75 of 75, `test:package-smoke`, `validate`, `format:check`, `architecture:test`, `architecture:check`, `docs:test`, `coverage:packages`, and the Web `build` and `test:termless`. `changeset:format` first failed, because the formatter had changed the indentation of the changeset; it passes since that was restored.

### SB2

- **Branch and start:** `noofreuuuh/refactor-code-with-rules-pro` at `caf7bef` plus the uncommitted changes of the lots before, worker `ReviewMarket`. Not committed.
- **Changed files:** new `packages/tui/src/plugins/{texts,review,change,manage,offer-actions}.js` and `packages/tui/src/dashboard/select-field.js`; `packages/tui/src/plugins/install.js`, `packages/tui/src/dashboard/dialog.js`; new `packages/application/src/plugins/reviews.js`; `packages/node-adapters/src/plugins/index.js`. `plugins/{native,consent}.js` are removed: their callers in Manage Marketplaces, Manage Catalog and the contributions use the shared dialog, with the same rules (Cancel first; `Y`, or an arrow and `Enter`).
- **RED:** the new tests ran on a copy of `caf7bef`, in `packages/tui`: `node --test src/plugins/__tests__/{install,manage-plugin,offers}.integration.test.js`. 21 of 22 failed, for example on `/INSTALL OPTIONS/` and `/MANAGE PLUGIN/`. The one that passed is on the arrows and the wheel. The one of the package choice could only fail as “not defined”. Three were added later and have no RED: the rows and details of an installed plugin, the six reports without any client, and the mark behind a dialog.
- **GREEN:** the same files, and `application` `plugins/__tests__/{reviews,registrations}.test.js`.
- **Safety:** nothing runs before every question is accepted (D1); a marketplace from another origin is refused (G6); Claude receives the digest of the command on screen, and `APPROVE` only appears on the last page of a long one (G4). The packaged tests check the recorded commands of the three clients.
- **Defect fixed:** the project declaration of a Copilot plugin wrote its marketplace in a form that Copilot cannot read, and a second plugin of the same marketplace was then refused. This was not in the reviews. CLI, TUI and Web share the fix.
- **Captures:** `plugins-manage`, `plugins-uninstall`, `plugins-action-*`, `plugins-update-approval`, `plugins-approval-long`, `offers-install*`, `offers-approval*`, `offers-failed` and `catalog-*` (new) at 160x50 and 220x60. The dialogs are the same in text and style, except the fixture path, the frame of the cat, and the second dialog of `catalog-register` (D1): the marketplace is not registered yet, so its text says nothing about a registration already made, and names the marketplace instead of the folder of the plugin.
- **Source read removed:** before, the terminal read the pinned source of a catalog plugin before installing it. Its audit was neither shown nor enforced, but a catalog repository that could not be opened stopped the installation. Legacy and the CLI do not read it, and the client does not follow the pin, so the installation no longer depends on it. The Web still reads it.
- **Remaining:** after a client refuses a command that follows an accepted registration, a dialog tells that the marketplace is registered; legacy says nothing. The commands of Copilot keep the full `name@marketplace`, where legacy sends the bare name (D13, D14). The removed source read is D12.
- **Interfaces:** the CLI and the Web keep their texts and their order (installation, then registration). The JSON of the CLI names the path and the commit of an external plugin in `provenance`.
- **Artifact kinds:** native plugins only. The shared dialogs were also checked with skills, agents and instructions.

### SB3

- **Branch and start:** as SB2, plus the SB2 changes. Not committed.
- **Changed files:** new `packages/tui/src/plugins/{installed,listing,marketplace}.js`; `packages/tui/src/dashboard/{chrome,focus,ownership,navigation,primitives}.js`, `packages/tui/src/catalogs/{facet-menu,installed}.js`, `packages/react-ui/src/dashboard/{index,workspace}.js`. The terminal now has its own Marketplace page, so the terminal branches of `packages/react-ui/src/dashboard/marketplace.js` are removed.
- **RED and GREEN:** see SB2, `manage-plugin.integration.test.js`.
- **Captures:** every `plugins*` and `marketplace-*` frame is the same in text and style at both sizes, except one frame of the cat.
- **Remaining:** SB5 finished M007 on Manage Marketplaces. Legacy also uses the position of the row selected in Catalog when Marketplace opens; the new page keeps its own selection (D15).
- **Interfaces:** the CLI is not affected. The Web output is the same; its suite and the packaged browser tests prove it.
- **Artifact kinds:** native plugins; skills, agents and instructions share the search, the order and the details state.

### SB4

- **Branch and start:** as SB3, plus the SB3 changes. Not committed.
- **Changed files:** new `packages/tui/src/plugins/{offers,offer-list,offer-actions}.js`; `packages/tui/src/plugins/workspace.js`, `packages/tui/src/source-inspection/{index,preview}.js`, `packages/node-adapters/src/dashboard/{marketplace-inspection,marketplaces}.js`.
- **RED and GREEN:** see SB2, `offers.integration.test.js`; and `node-adapters` `dashboard/__tests__/marketplace-inspection.integration.test.js`.
- **Captures:** every `offers*` frame is the same in text and style at both sizes, except the fixture path, frames of the cat, and one word: a source that cannot be verified needs `a full commit SHA and valid package path`, where legacy says `and a valid`. The Web shows the same shared sentence, so it did not change in this lot; it was corrected later (D19).
- **Interfaces:** the CLI is not affected. The Web output is the same.
- **Artifact kinds:** native plugins only.

### Checks after SB2 to SB4

- **Results after the last edit:** domain 30, application 109, node-adapters 140, react-ui 44, cli 97, web 76, tui 278; `test:cutover` 75 of 75, `test:package-smoke`, `validate`, `format:check`, `architecture:test`, `architecture:check`, `docs:test`, `changeset:format`, `coverage:packages`, and the Web `build` and `test:termless` all pass. After the captures, only the shortcuts text of Manage Marketplaces, the refresh below and tests changed.
- **Defect found after the captures, fixed:** a marketplace registered by an installation from Add was missing in Manage Marketplaces when that page had been opened before. `an installation from Add refreshes the marketplaces already listed` in `install.integration.test.js` failed on `/acme +Claude/`, then passed.
- **Flaky tests:** the waits were wrong, not the product. `terminal review shows the scenario…` sent `Enter` when the question was drawn, before its button had the focus: 11 of 24 runs failed under load, then none of 24. `a click focuses a pane…` read the screen before the click was drawn: 1 of 30 failed under load, then none of 96. The harness sent the first key while the page was only drawn behind the LOADING dialog, which takes none: `Add searches every word…` failed in up to 12 of 60 runs under load, each time with LOADING open, then in none of 60. On a busy machine the harness also took a stalled screen for a settled one, so another test failed in some full runs; it now ignores a wait that ends late. The full tui suite then passed 5 times in a row on the same machine, 278 of 278 each time. The capture `offers-actions-hidden` lost its first keys once under load, and is the same when it runs again.

### SB5

- **Branch and start:** as SB4, plus the SB4 changes. Not committed.
- **Changed files:** new `packages/tui/src/plugins/{management,market-list,market-actions,browser,flow,text-dialog,contribute}.js`; `plugins/{index,operation,workspace}.js` are removed. `packages/application/src/plugins/{index,reviews}.js`, `packages/node-adapters/src/plugins/index.js`, `packages/tui/src/dashboard/{primitives,navigation,chrome}.js`, `packages/react-ui/src/plugins/index.js` (terminal-only parts removed; the Web output is the same).
- **Page:** the frames, the details, the framed buttons, the keys, the pickers, the reviews, the results, the issues and LOADING come from the legacy page. It reads the same listing as the offers, as legacy does.
- **RED:** on a copy of `caf7bef`, in `packages/tui`: `node --test src/plugins/__tests__/manage-marketplaces.integration.test.js` failed 7 of 7, for example on `/Choose a client and its registration:/`.
- **GREEN:** the same file, `market-list.test.js`, `contribute.integration.test.js`, and `application` `plugins/__tests__/reviews.test.js`. The packaged tests check the commands that the clients receive.
- **Safety:** every change shows its source and what the client does, starts on Cancel, and runs once. A built-in marketplace cannot be removed. A client that cannot register a source is told before the question.
- **Captures:** 36 `manage*` scenarios. 121 of 125 frames at 160x50 and 122 of 125 at 220x60 are the same in text and style. The others show a frame of the cat, or what the fixture prints.
- **N08:** legacy letters also work with Shift or Caps Lock. The capitals with their own command stay apart: `Shift+U`, `Shift+R`, `Shift+I`.
- **Interfaces:** TUI only. The CLI and the Web are not affected.
- **Artifact kinds:** native plugins. N08 also applies to the pages of skills, agents and instructions.

### SB6

- **Branch and start:** as SB5, plus the SB5 changes. Not committed.
- **Changed files:** new `packages/tui/src/contributions/{flow,frame,setup,model,review,review-keys,github-failure,labels}.js`, and `screen.js` rewritten; `packages/tui/src/dashboard/{select-field,dialog}.js`, `packages/tui/src/source-inspection/{pane,file-tree,source-pane}.js`; `packages/node-adapters/src/contributions/{index,resolver,skill-paths}.js`; `packages/application/src/contributions/index.js`; `packages/domain/src/contributions/index.js`.
- **Ports added:** the choices of the form (`options`, `directories`), the patches and automatic exclusions of a review (`describe`), and a review that keeps what blocks it, so that a file can be left out. A blocked review can be neither submitted nor published.
- **RED:** on a copy of `caf7bef`, in `packages/node-adapters`: `node --test src/contributions` failed 8 tests, among them the patches, the exclusions, the directories and N10. The screens have no RED of their own, because their module is new.
- **GREEN:** `contribution-screen.integration.test.js` and `github-failure.test.js` in `packages/tui`; `contributions.test.js` and `resolver.test.js` in `packages/node-adapters`. The packaged tests publish skills, agents and instructions, and plugins for the three clients, against a local Git repository.
- **Safety (G5):** the files and the repository are read again before the last question, and once more when it is accepted. If anything changed, the new proposal is shown instead. Nothing is sent twice.
- **Captures:** 99 of 103 `contribute*` frames are the same in text and style at both sizes, those of a new fork included (`contribute-fork*`, `manage-contribute-fork`). The others show a frame of the cat, the generated name of the branch, a wait that legacy ends sooner, or the fake `gh`, which cannot store the deletions that legacy sends.
- **Legacy variants left out:** the layouts for less than 140 columns or 50 rows, which the dashboard never draws.
- **N13 to N15, found by a review after the lot:** the branch had a random name, so a retry after a refused `gh pr create` left a second branch behind, although the dialog says to retry the same proposal. Its name now comes from the account, the target and the changes, as in legacy. An artifact keeps its branch when the catalog moves before the retry: its changes are compared, not the whole tree (`a retry reuses the branch when the catalog moved meanwhile…` in `fork.test.js` failed, then passed). A plugin gets a new branch then, because its review is about one base, also as in legacy. An `--exclude` path that is not in the copy is refused, as in legacy. Git uses the login of `gh` and never asks on the terminal. In `contributions.test.js`, `a proposal sent again…` and `an excluded file that is not in the copy…` failed, then passed; N15 has no test of the login itself.
- **N12 (D21), done after the lot:** without write access, the review looks for the fork of the account, also a renamed one, and plans a new one if there is none. It only reads. The fork is created by the submission, after the confirmation, once the proposal is still current and its commit is ready; the catalog is then read again before the branch is pushed. A retry reuses the fork and the branch. New `node-adapters` modules: `contributions/{push-target,github}.js`; the texts of legacy for a refusal of GitHub now also reach the CLI and the Web, so the terminal-only `github-failure.js` is gone. The CLI names the push repository as legacy does.
- **D17, done after the lot:** `contributions/marketplace-manifest.js` edits the text of the manifest: a new plugin is one entry with its version, an update changes one value. A package with an invalid version, or without the version that its entry declares, is refused, as in legacy.
- **RED for N12 and D17:** the new `fork.test.js` and `marketplace-manifest.test.js` in `packages/node-adapters`, on the code before. With a fake that also answered the old `gh repo view`, 6 of 7 fork tests failed: no fork was planned, the push went to the catalog, and a catalog that moved meanwhile was reported as submitted. The seventh, about write access, describes what already worked. All 3 manifest tests failed.
- **GREEN for N12 and D17:** the same files, and three packaged tests: `installed CLI`, `installed Ink` and `installed Web` `… creates a fork only after …`. Every one uses a fake `gh` and local repositories.
- **Interfaces:** the screens are TUI only. N09 to N11 and N13 to N15 also repair the CLI and the Web, which look the same. A skill proposal of the domain can now leave files of an installed skill out; the CLI still refuses it.
- **Artifact kinds:** skills, agents, instructions and native plugins.

### SB7

- **Branch and start:** as SB6, plus the SB6 changes. Not committed.
- **Changed files:** `packages/tui/src/catalog-management/{screen,dialogs,transfer,wizard,modal}.js`, `packages/tui/src/dashboard/{workspace,primitives,chrome,index}.js`, `packages/react-ui/src/dashboard/index.js` (a slot that only the terminal used is removed).
- **RED:** on a copy of `caf7bef`, in `packages/tui`: `node --test src/catalog-management` failed, among others `only Delete opens the removal, not Backspace`, `a search selects its first match…`, `a failed refresh of one catalog names it` and `a long import shows the end of its text and eight choices`.
- **GREEN:** the same files, and `dashboard/__tests__/fit.integration.test.js`.
- **Captures:** 98 of 111 `catalogs*` frames at both sizes are the same in text and style. The others show D4, D7, D20, a frame of a wait, or one blank row on the last page of the details.
- **Lost on purpose, to match legacy:** the reason under an unreachable catalog, the configuration shown when the clipboard fails, and the configured catalogs in the import result. The Web keeps them.
- **P01:** a search now selects its first match, so it no longer hides the selection.
- **Interfaces:** TUI only.
- **Artifact kinds:** catalogs of every kind.

### Checks after SB5 to SB7

- **Results after the last edit (N12, D17 and N16 included):** domain 30, application 113, node-adapters 162, react-ui 44, cli 97, web 76, tui 287; `test:cutover` 78 of 78; `test:package-smoke`, `validate`, `format:check`, `architecture:test`, `architecture:check`, `docs:test`, `changeset:format`, `coverage:packages`, and the Web `build` and `test:termless` all pass. N13 to N15 came after the first captures, and N12, D17 and N16 later, so every marketplace scenario was captured again; the counts above are the last ones.
- **Flaky tests of the tui suite:** a click was read before it was drawn, because a fixed wait can be used up by the work itself under coverage. No click was lost: late ones were drawn 48 to 267 ms after. The harness now waits until the process was idle long enough to draw, or has drawn three times (`src/__tests__/quiet.js`), and fails after 10 seconds. The full suite then passed 6 times out of 6 under coverage.
- **Flaky packaged test:** the scenarios took `Q quit`, which is drawn behind LOADING, for a page that takes keys. The driver now waits until LOADING is closed before the first input of every scenario.
- **N16, found by a packaged test that failed under load:** LOADING is drawn from an effect, so the first frame showed the page without it. `the page is first drawn under LOADING…` in `packages/tui/src/dashboard/__tests__/first-frame.integration.test.js` failed, then passed. TUI only.
- **Load:** one full run of the checks, with a load average of about 16 on the machine, had timeouts in the tui suite, the coverage and `test:cutover`, each in other tests. The same code then passed the tui suite twice, the coverage and `test:cutover`. The first-frame change of N16 uses no more processor time.
- **Browser:** `test:cutover` ran with its own copy of Chromium, because the shared Playwright cache of the machine no longer had the build that this repository needs.

### F

- **Branch and start:** as SB7, plus its changes. Worker `FinalReview`, which wrote none of the lots. Not committed.
- **Method:** every capture scenario again at both sizes; then the same random keys, clicks and wheel on both dashboards, frame by frame, from 42 starting points; then every frame drawn after a key, also the ones that last 30 ms. The scenarios had missed most of what this found, because they press each key once and wait.
- **Changed files:** `packages/tui/src/dashboard/{settled-frames,dialog-keys,dialog,pointer,select-field,workspace,focus,primitives,notices,index}.js`, `catalog-management/*.js`, `catalogs/{index,facet-menu}.js`, `inventory/{entries,catalog-labels,screen}.js`, `installations/{workflow,dialogs}.js`, `plugins/{browser,review,offer-list}.js`, `contributions/{flow,setup,review-keys}.js`, `source-inspection/{preview,index,revisions}.js`; `packages/react-ui/src/dashboard/{index,workspace,inventory}.js`; `packages/domain/src/contributions`, `packages/application/src/contributions`, `packages/node-adapters/src/{contributions,dashboard}`, `packages/cli/src/contributions/command.js`.
- **RED:** the new tests, run on a copy of the tree from before this lot, failed for the reported reasons. The test of N42 failed with the earlier `git-environment.js`. Without a RED: the `GH_HOST` test of N25 calls a function that the earlier tree does not have, N26 has no test of its own, the LOADING assertion of N41 was added after its fix, and the tests that restore lost coverage passed at once.
- **Restored coverage:** two `Enter` received together send one contribution; a refused title can be edited and sent again; the buttons of the contribution form take clicks; the offers stop at both ends and follow the wheel; a marketplace removal keeps the page and tells its failure. The helper `changes()` of the tests did not count `remove`, so an older assertion could not fail.
- **Fork (D21):** a fork is created in one place, after `confirmed` and after the proposal was read again. The CLI asks `y/N`, the TUI asks its last question, and the Web sends `confirmed` from its submit button, whose review names the fork.
- **Guarantees:** G1 to G6 hold in the code and in their tests. G1 covers skills, agents and instructions, not native plugins. N27 and N28 were ways around the consent that the lots had not seen.
- **Decisions looked at again:** D12, D14 and D18; the user has answered them since. See [Answers of the user](#answers-of-the-user).
- **D12, exact effect:** before, the TUI fetched the pinned source of a catalog plugin before it installed it. The installation stopped only when the catalog repository could not be opened or when the read returned another commit; the audit was not shown, and neither its findings nor a missing package stopped anything. Now the TUI does not fetch it. The Web still does.
- **Interfaces:** N24 and N25 apply to CLI, TUI and Web on purpose; the CLI contract, the feature matrix and the changeset say so. The other entries are TUI only.
- **Last checks, on the final code (N45 included), without an edit in between:** domain 31, application 113, node-adapters 165, react-ui 44, cli 97, web 76, tui 311; `test:cutover` 78 of 78; `test:package-smoke`, `validate`, `app:test:contract`, `architecture:check`, `architecture:test`, `format:check`, `docs:test`, `changeset:format`, `coverage:packages`, and the Web `build` and `test:termless` pass. In the first run of this set, at a load average of about 12, two tui tests failed under coverage and one test failed in `test:cutover`; each passed three times out of three alone, then both checks passed in full. One of them, `the page is first drawn under LOADING…`, is the known limit of N17 below. Earlier runs on a loaded machine (load average 15 to 30) had timeouts and lost clicks in the tui suite, the coverage and `test:cutover`, each time in other tests; those that were repeated alone passed.
- **Last captures, exact:** taken again in empty folders, two scenarios at a time, each step waiting for its screen. The earlier counts of this lot (205 of 271, 212 of 270, 69 of 82) were wrong: old frames stayed in the folders, and the load moved some steps. At 140x50, `contribute-installed*` had never opened its form, so those equal frames proved nothing. Every frame that differs now has one category, and the rule checks the text of both frames; none is left without one.

  | Frames | 140x50 | 160x50 | 220x60 |
  | --- | ---: | ---: | ---: |
  | **Inventory, Add and dialogs, same** | **193 of 247** | **193 of 247** | **198 of 246** |
  | Tag and Status (each stop of `Tab` is the same, two later) | 10 | 10 | 10 |
  | Terminal under 140x50 | 2 | 2 | 2 |
  | D1 / D10 / D11 / D24, one each | 4 | 4 | 4 |
  | D3, steps that name `gh`, or that `gh` does in legacy | 17 | 16 | 15 |
  | D5 | 5 | 5 | 0 |
  | D8 and D9 | 7 | 7 | 7 |
  | D20 | 3 | 3 | 3 |
  | D23 | 3 | 3 | 4 |
  | A step too short to be caught on both sides | 3 | 4 | 3 |
  | **Marketplace, Manage Catalog, contributions, same** | **535 of 553** | **535 of 553** | **535 of 553** |
  | D1 1, D4 5, D7 2, D19 1, D20 5 | 14 | 14 | 14 |
  | Fixture: temporary path 2, random branch 1, deletions that the fake `gh` cannot store for legacy 1 | 4 | 4 | 4 |
  | **Offer of a new version (self-update), same** | **42 of 42** | **42 of 42** | **42 of 42** |

- **Repeats:** another project used the machine (load average up to 23). Of the marketplace scenarios, 11 at 140x50, 4 at 160x50 and 3 at 220x60 had a frame without a category, or no frame, and ran again, some of them several times, until the lost keys were gone. The first marketplace run at 140x50 is from the build just before N45, which only adds one text to an update. A difference of the product would have come back each time. `manage-errors` changes from run to run on both sides, because both read two lists at once and write the failures as they arrive.
- **Frames on one side only:** `papprove-4` and `papprove-5`, `pmarket-3` to `pmarket-5`, `start-refresh-4`, `start-loading-5`, `rev-loading-5` and `rev-loading-6`, and `ctrlc-ERROR` were files of earlier runs, or waits numbered by the picture of the cat. The waits are now named by their text. `pmarket`, `papprove`, `keys-1` and `ctrlc` are the same on both sides.
- **`contribute-installed-same`:** its fixture installs the skill with the new CLI, which does not write the metadata of `gh` in `SKILL.md`, so legacy reports a local change. The form itself is the same. `catalog-register/01` was an error of the comparison, not of a screen.
- **Updates:** the fake `gh` now updates for real, so `oupdate`, `msgupdate` and `obulk` compare two updates that succeed. This found the two last points of D23, and N45. The text of N45 is too short to be caught in a capture; its evidence is the test.
- **Self-update:** both ran from a real copy in a temporary global folder, with fake `npm` and `pnpm`: npm, pnpm, both at once, a slow check, a refused update, every key and the mouse. For this comparison only, the link of D10 was made equal, because its extra row moves all the others. Both run the same commands. After a refusal the message is the same, with the usual prefix of each CLI (`kitia:`, `Error:`).
- **CONFIRM UNINSTALL:** 24 random runs of up to 45 steps with the complete output, 896 of 922 frames the same, and no difference while the question is open except the texts and the extra row of D8 and D9. After it closes, all come from D23: the click areas of the legacy buttons, its two marks and its lost mark, and the `\n` after Update all.
- **RED for N43 to N45:** `notices.test.js`, `controls.integration.test.js` and `workspace.integration.test.js` failed on this tree before the fix, and on the copy from before this lot. N43 and N44 are TUI only. N45 is in `packages/node-adapters`, but only the TUI asks for these texts; the CLI and the Web do not change.
- **Known limit of N17:** on a busy machine a frame can still be drawn before a dialog has its final place.
- **Not compared:** real `claude`, `copilot`, `omp` and `gh`, a real pull request or fork, and the rendering of `SKILL.md` by the real `gh skill preview`.

### Answers of the user

- **Branch and start:** `noofreuuuh/refactor-code-with-rules-pro`, from `e8d8ed4`. Worker `Decisions`. Everything in this section is in one local commit.
- **D19:** the shared sentence says `a full commit SHA and a valid package path`, in the TUI and the Web. Changed files: `packages/node-adapters/src/dashboard/marketplace-inspection.js` and its test. The CLI does not preview marketplace offers.
- **RED and GREEN:** `node --test src/dashboard/__tests__/marketplace-inspection.integration.test.js` in `packages/node-adapters`: `refuses traversal in an external git-subdir declaration without fetching it` failed on the old sentence, then passed.
- **D18:** a file with a web address no longer blocks a proposal, for skills, agents, instructions and plugins, in the CLI, the TUI and the Web. The other checks did not change. Changed files: `contributions/index.js` in `packages/node-adapters` and `packages/application`, `contributions/{model,review}.js` in `packages/tui`. The packaged tests of the three interfaces now contribute files with a web address.
- **D18, RED and GREEN:** `node --test --test-name-pattern "web addresses" src/contributions/__tests__/contributions.test.js` in `packages/node-adapters`: the four tests, one for each kind, failed with `blocked-review` and the finding `link`, then passed. Each also checks that a secret beside a web address still blocks, as the only finding.
- **Removed with D12:** `createNativePluginInstallationAction` in `packages/tui/src/installations/index.js` still had the read of the pinned source, and only tests used it. It is gone, with its two tests and the retry of failed clients that only it could reach. The tests of `packages/application` and `packages/web` cover the result of each client and the retry.
- **D25:** `scheme://user:password@host` is a secret, for any scheme, in the files of every kind and in the title and description of a pull request, in the CLI, the TUI and the Web. Placeholders (`password`, `<password>`, `${PASSWORD}`, `***`, `xxx`) and URLs without a password are not. The earlier patterns did not change. Changed file: `packages/domain/src/contributions/index.js`; its callers are `packages/application` and `packages/node-adapters`. The search takes linear time: under 0.1 s on hostile texts of 8 to 19 million characters.
- **D25, RED and GREEN:** `node --test src/contributions/__tests__/contributions.test.js` in `packages/domain`: `a password in a URL is a secret in files and in pull request texts, whatever the scheme` failed with `false !== true` for `https://bob:hunter2hunter2@host.example/repo.git`, then passed. The test of the placeholders and of the URLs without a password passed before and after. The command of D18 failed for the four kinds with `Missing expected rejection`, then passed.
- **No other code changed:** the other answers keep what the code does.
- **D14:** the earlier reason was wrong. Legacy refuses an ambiguous name, so the bare name does not reach another marketplace. Only the help of the real client 1.0.129 was read; it describes `name@marketplace` for `update`, `uninstall`, `enable` and `disable`. No plugin command was run with it.
- **Checks after D18, before D25:** domain 31, application 113, node-adapters 169, react-ui 44, cli 97, web 76, tui 309; `test:cutover` 78 of 78; `coverage:packages`, `validate`, `app:test:contract`, `test:package-smoke`, `architecture:check`, `architecture:test`, `format:check`, `docs:test`, `changeset:format`, and the Web `build` and `test:termless` passed.
- **Checks after D25, on the final code:** domain 33, and the same numbers for the other packages; every check of the list above passes, `test:cutover` with 78 of 78. Only this tracker changed afterwards, and `docs:test`, `format:check` and `changeset:format` ran again after it.
- **Failed runs after D25:** another project kept the machine at a load average of up to about 30. `test:cutover` failed three times, with 10, 2 and 2 tests, all waits for the terminal or time limits of the harness. The failed tests changed from run to run, and the five contribution tests passed three times out of three alone. The complete run passed at a load average of 5 to 8. `coverage:packages` failed once on `the page is first drawn under LOADING…`, the known limit of N17, then passed in full. The code was the same in all these runs.
- **D25, port:** from `6d056e6`, in a second commit. A URL without a password was blocked when `>`, `|` or `;` followed its port and an `@` came later without a space, as in `<http://localhost:3000>,<mailto:bob@corp.example>`, `|http://host.example:3000|bob@corp.example|` and `jdbc:sqlserver://h:1433;user=admin@srv;`. One to five digits followed by one of these three characters are now a port. Trade-off accepted by the user: a password of that shape, such as `2024;abc`, is no longer detected. Before any other character (`2024,abc`, `2024)abc`), or with six digits or more, the password still blocks.
- **D25, port, RED and GREEN:** the command of D25 failed on the first of these URLs with `true !== false`, in `a placeholder in a URL, or a URL without a password, is not a secret`, then passed. The new blocked rows passed before and after. The search still takes linear time: at most 0.13 s for 8 to 12 million characters.
- **Checks after the port fix, on the final code:** the same list and numbers as after D25, all passed at the first run. Only this tracker changed afterwards, and `docs:test`, `format:check` and `changeset:format` ran again after it.

## Entries

When an entry changes, update this table, the lot table and the summary together.

### L0.1: Page frame, buttons, focus and keys

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A01 | low | One-column side margin is missing | fixed |
| A06 | medium | Focused top-level tab has no `›` marker and uses inverse video | fixed |
| A07 | low | Selected but unfocused tab is bold | fixed |
| A08 | medium | Tab bar cannot be reached with Tab from Add | fixed |
| A18 | medium | Button labels contain their shortcut | fixed |
| A19 | low | Button borders are gray instead of white | fixed |
| A20 | medium | Primary and destructive actions have no colour | fixed |
| A21 | medium | Focused button uses inverse video instead of `›` | fixed |
| A22 | medium | Scope switch has no divider and a different highlight | fixed |
| A23 | low | Gap between the scope switch and its neighbour is 2 instead of 1 | fixed |
| A40 | medium | Tab order: each action is its own stop | fixed |
| A41 | medium | Ctrl+C in a confirmation quits Kitia | fixed (D6) |
| A42 | low | `q` closes dialogs instead of quitting or being ignored | fixed |
| A48 | medium | `N` does not cancel | fixed |

### L0.2: Filter controls, tables and details

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A24 | medium | Filter boxes have a fixed width of 20 | fixed |
| A25 | low | Sort box is 12 columns wide instead of 16 | fixed |
| A26 | low | Filter labels are gray instead of bold white | fixed |
| A27 | low | Filter menu opens one row lower | fixed |
| A28 | low | Opening a filter with the mouse does not mark its label | fixed |
| A29 | low | Clicking Sort does not mark its label | fixed |
| A30 | low | No rule under INSTALLED RESOURCES / ADD FROM CATALOG / DETAILS | fixed |
| A31 | low | List title is indented and the count is not flush right | fixed |
| A32 | low | Column headers have another style | fixed |
| A33 | medium | Column widths and pane split differ | fixed |
| A34 | low | Truncated text ends with `…` instead of `...` | fixed |
| A35 | low | Selection marker is one column further right | fixed |
| A36 | medium | Details pane has a “Scroll:” line inside the body | fixed |
| A37 | medium | Detail actions are plain text at 160x50 | fixed |
| A38 | low | Wrapped lines start with a space | fixed |
| A147 | low | Paging in the details moves by another amount | fixed |
| A148 | medium | “Update resource” is not offered as the first boxed action | fixed |

### L0.3: Dialogs, shortcuts panel, loading and result modals

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A13 | low | SHORTCUTS panel has no rule under its title | fixed |
| A14 | low | Shortcut keys are not highlighted and descriptions are not dim | fixed |
| A16 | low | Extra blank line above SHORTCUTS in Add | fixed |
| A17 | low | Shortcut line wraps badly at 140 columns | fixed |
| A43 | medium | No opaque background or foreground | fixed |
| A44 | medium | Border colour is always cyan | fixed |
| A45 | medium | Separate SHORTCUTS panel under dialogs is missing | fixed |
| A46 | medium | Dialog buttons are text links | fixed |
| A47 | medium | Default focus is missing | fixed |
| A49 | low | Dialogs cover the header controls | fixed |
| A50 | low | Overflow hint differs | fixed |
| A51 | low | Closing text is “Cancel (q)” even after success | fixed |
| A52 | high | No loading modal | fixed |
| A62 | low | The cat is a different drawing and does not move | fixed |

### L0.4: Adopt the foundations on marketplace and Manage Catalog pages

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A87 | low | Field labels, spacing and colours differ | fixed |
| M001 | medium | Toolbar buttons have a blank row above, grey borders and key suffixes | fixed |
| M002 | medium | Focus is shown with inverse text instead of a marker | fixed |
| M003 | medium | Each button is its own Tab stop | fixed |
| M004 | medium | Space does not activate a focused control | fixed |
| M005 | medium | `/` does not open the search | fixed |
| M006 | medium | Escape clears the search text | fixed |
| M008 | low | No rule under the workspace titles | fixed |
| M009 | low | Selection marker and cell padding differ | fixed |
| M010 | medium | Detail fields lose their colours and spacing | fixed |
| M011 | medium | Paging hint moves and the DETAILS title scrolls away | fixed |
| M015 | low | Scope switch is drawn differently | fixed |
| M116 | low | Buttons are two columns apart | fixed |
| M117 | low | Label and card colours differ | fixed |
| M119 | medium | Card actions lose their frames at 160x50 | fixed |
| M125 | low | A click does not focus Sort by | fixed |
| M128 | medium | Buttons are separate Tab stops | fixed |
| M129 | medium | Dialog frame and background | fixed |
| M130 | medium | Dialog buttons | fixed (D7 for `Enter` in the catalog removal) |
| M131 | medium | Dialog keys are a dim line instead of a panel | fixed |
| M132 | low | Dialog size and position | fixed |
| M133 | medium | Setup and artifact kind choices | fixed |
| M135 | low | Unused loading modal with another title | fixed |

### SA1: Preview and audit

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A59 | medium | Preview loading leaves the current screen | fixed |
| A122 | high | Most of a long file cannot be read | fixed |
| A123 | medium | The wrong file opens first | fixed |
| A124 | medium | Text wraps at 60 columns and leaves the pane mostly empty | fixed |
| A125 | low | Double line numbers | fixed |
| A126 | medium | No syntax highlighting and no gray gutter | fixed |
| A127 | low | File rule has a fixed width and “PART n/m” is missing | fixed |
| A128 | low | Panes do not fill the height | fixed |
| A129 | medium | Page title does not name the resource | fixed |
| A130 | medium | Tree is a numbered list of full paths | fixed |
| A131 | low | Two `›` markers at once | fixed |
| A132 | low | Find line is always visible and has another text | fixed |
| A133 | low | Directories can be selected and collapsed; digits select entries | fixed |
| A134 | medium | Enter behaves differently in the tree and in the search | fixed |
| A135 | low | The displayed file changes while a search is typed | fixed |
| A136 | high | Audit findings have no line and no message | fixed |
| A137 | low | Audit pane cannot be paged | fixed |
| A138 | low | Focus colours and tree width differ | fixed |
| A139 | medium | Mouse does not work in the preview | fixed |

### SA2: Install, update and removal dialogs

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A56 | medium | Installation steps are not reported | fixed (D3 for the two texts that name the GitHub CLI) |
| A58 | medium | An extra review-loading step appears before every confirmation | fixed |
| A92 | medium | Header, description and licence are missing | fixed |
| A93 | medium | Scope is text instead of a segmented choice | fixed |
| A94 | high | Destinations are a line of raw identifiers | fixed |
| A95 | medium | Copies that are already installed are not marked | fixed |
| A96 | low | Instruction scope text differs | fixed |
| A97 | low | Audit text, blank row and hint line differ | fixed |
| A98 | low | Buttons are named “Review installation (i)” and “Cancel (q)” | fixed |
| A99 | medium | Replacing an installed resource with a revision is not announced | fixed |
| A100 | low | Unavailable scope is not explained | fixed |
| A101 | high | One generic “REVIEW CHANGES” dialog replaces all confirmations | fixed (D8 for the warning of the uninstall, D9 for the other files) |
| A102 | medium | Update dialog lacks its explanations | fixed (D8 for the text about a chosen revision, D9 for the other files) |
| A103 | medium | Dialog stays open after success | fixed (the text of an update that finds nothing newer: SA4) |
| A104 | high | Blocked audit gives no reason | fixed |
| A105 | medium | Failures are plain text in the same dialog | fixed (D11 for the exit code) |
| A106 | medium | Local conflict dialog lost its warning | fixed |
| A107 | low | “GH REQUESTS OVERWRITE” does not exist | kept by decision (D2) |
| A108 | medium | Removal of an unmanaged artifact has no explanation | fixed |
| A109 | low | Removal buttons have other names | fixed |
| A110 | low | Title changes to “Remove unmanaged artifact” at the end | fixed |

### SA3: Add page

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A55 | medium | Opening Add shows a full loading page | fixed |
| A75 | medium | INSTALLED shows yes/no instead of the scope | fixed |
| A76 | medium | INSTALLED does not count plugin clients | fixed |
| A77 | medium | Rows are not coloured by kind | fixed |
| A78 | high | Search covers only name, kind and catalog | fixed |
| A79 | medium | Search results are not sorted by relevance | fixed |
| A80 | medium | Search field shows no editing state | fixed |
| A81 | medium | Empty result: no message and no details pane | fixed |
| A82 | medium | `D` does not hide the details | fixed |
| A83 | low | Digit keys select rows | fixed |
| A84 | low | Search and Sort are not Tab stops | fixed |
| A85 | low | Blank row above “Back to Catalog” | fixed |
| A86 | low | Resource name is uppercase and cyan | fixed |
| A88 | medium | INSTALLED IN, PINNED SOURCE and MESSAGE are missing | fixed |
| A89 | medium | Plugin details lack the state of each client | fixed |
| A90 | low | Plugin action is called “Install resource” | fixed |
| A91 | low | A licence filter also changes which plugins are listed | fixed |

### SA4: Inventory page and contextual shortcuts

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A11 | medium | SHORTCUTS panel is not contextual | fixed |
| A12 | medium | SHORTCUTS panel does not change while the user types a search | fixed |
| A15 | medium | Shortcut texts, order and grouping differ in Add | fixed |
| A39 | medium | With details hidden, resource actions disappear | fixed |
| A57 | medium | Update-all steps are not reported | fixed (D3 for the text that names the GitHub CLI) |
| A111 | low | Selection moves to the first row after a removal | fixed |
| A112 | medium | Update all asks for a review and stays open | fixed |
| A113 | medium | Update all has no notice after it ends | fixed |
| A146 | medium | Metadata fields are missing from the details | fixed (legacy never shows these fields: no change) |
| N01 | low | Add does not show the `name[folder]` label of a custom catalog | fixed |
| N04 | medium | Inventory rows do not have the colour of their kind | fixed |
| N05 | low | The source in the details is not a terminal link | fixed |

### SA5: Revisions

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A60 | low | Revision loading text and layout differ | fixed |
| A140 | medium | Dialog is 64 columns wide and subjects wrap | fixed |
| A141 | medium | Commit list is not windowed | fixed |
| A142 | medium | Commit date is missing and the hash format differs | fixed (D5 for the full date) |
| A143 | low | Rule and shortcuts panel differ | fixed |
| A144 | high | `V` from Inventory opens the source preview instead of the revision list | fixed |
| A145 | medium | Plugin revisions use the same page | fixed |

### SA6: Startup, header, notices and guide

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A02 | medium | Mascot is not animated in colour and is not bold | fixed |
| A03 | low | Wordmark gradient does not shift per row | fixed |
| A04 | low | Wordmark and version start one column too far right | fixed |
| A05 | low | Mascot activities differ | fixed |
| A09 | low | Notes in summary cards are not dim | fixed |
| A10 | low | Summary cards have uneven widths and a stray space after the count | fixed |
| A53 | high | Startup looks like an empty inventory | fixed |
| A54 | high | Refresh empties the list | fixed |
| A63 | high | Workspace load failure is not blocking and shows endless loading cards | fixed |
| A64 | medium | Card shows “Loading inventory…” when one scope failed | fixed |
| A65 | medium | Inventory errors have another text | fixed |
| A66 | medium | Unavailable catalog warning differs | fixed |
| A67 | low | No blank rows around inventory notices | fixed |
| A68 | medium | Migration modal is replaced by a line | fixed |
| A69 | medium | Guide texts differ in all three steps | fixed |
| A70 | low | Guide accent is cyan and the page is not highlighted | fixed |
| A71 | low | Guide has extra buttons and its keys are inside the dialog | fixed |
| A72 | medium | Closing the guide opened from Add returns to Add | fixed |
| A73 | medium | Update notice has another title and less information | fixed (D10 for the changelog link) |
| A74 | medium | Self-update offer has no focusable Later/Update buttons or check step | fixed |
| N02 | low | A failed preview quotes the error of the clone, without the file, repository and revision that legacy names | fixed |
| N03 | low | The preview of a skill numbers the last empty line of `SKILL.md`, which legacy drops | fixed |
| N16 | medium | At startup the page looks ready for one frame before LOADING, and a key pressed then is lost | fixed |

### SB1: Functional failures and source normalization (started)

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| M037 | high | Copilot offers are listed twice | fixed |
| M038 | high | Installed plugins without an offer are missing | fixed |
| M058 | high | Copilot Project installation fails | fixed |
| M063 | high | Registrations are not grouped | fixed |
| M075 | high | Registration failures are not shown | fixed |
| M088 | high | `owner/name` marketplaces cannot receive a contribution | fixed |
| M100 | high | Typing changes a choice field | fixed |

### SB2: Plugin action and installation dialogs

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| A61 | medium | Plugin operations show an inline yellow line | fixed |
| A114 | high | Plugin options are a numbered text menu | fixed |
| A115 | medium | Tab does not show a focused control | fixed |
| A116 | medium | Raw client names | fixed |
| A117 | high | Confirmation hides provenance and risk | fixed |
| A118 | high | Marketplace registration is not explained before it happens | fixed (D1) |
| A119 | high | Approval of a third-party command needs a typed SHA-256 | fixed |
| A120 | medium | Result is an inline line | fixed |
| A121 | medium | CONFIRM PROJECT ACTIVATION is missing | fixed |
| M024 | high | Manage plugin dialog is replaced by a numbered list | fixed |
| M025 | high | Confirmation is an inline box without the review | fixed |
| M026 | high | Enter approves a plugin change | fixed |
| M027 | high | Uninstall warning and danger button are missing | fixed |
| M028 | high | Command approval requires typing a SHA-256 digest | fixed |
| M029 | medium | No loading modal while an action runs | fixed |
| M030 | medium | Results are a line under the workspace | fixed |
| M036 | medium | Digits act without a visible focus | fixed |
| M055 | high | Install flow is one technical dialog | fixed |
| M056 | medium | Installed offers list Update, Enable, Disable and Uninstall | fixed |
| M057 | medium | Confirmation and result stay inside the dialog | fixed |
| M059 | high | Project activation review is missing | fixed |
| M060 | low | Install scope control | fixed |

### SB3: Installed plugins page

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| M007 | medium | SHORTCUTS panel is static and plain | fixed |
| M012 | low | Search text is lost when another section is opened | fixed |
| M013 | low | Extra "Installed native plugins" title | fixed |
| M014 | medium | Sort box: other width, no Kind mode, click does nothing | fixed |
| M016 | medium | Plugin rows are not magenta | fixed |
| M017 | low | Plugin kind line is dim instead of magenta | fixed |
| M018 | medium | STATUS shows load errors instead of the activation | fixed |
| M019 | medium | Client status lines are listed as table rows | fixed |
| M020 | medium | Different notice when a client cannot be read | fixed |
| M021 | low | Different empty texts | fixed |
| M022 | high | Details lack version, marketplace and activation | fixed |
| M023 | low | Copilot name and scope differ | fixed |
| M031 | medium | New "Inspect plugin" action prints an unnamed text block | fixed |
| M032 | medium | `D` does not hide the details | fixed |
| M033 | low | SHORTCUTS do not change while searching | fixed |
| M034 | medium | Search matches fewer fields | fixed |
| M035 | medium | Initial load and load errors replace the page | fixed |

### SB4: Marketplace offers page

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| M039 | low | CLIENTS column format | fixed |
| M040 | low | Details title and kind differ | fixed |
| M041 | medium | Details show one client and a new variant control | fixed |
| M042 | medium | SOURCE shows the marketplace instead of the plugin source | fixed |
| M043 | medium | Enter does not install | fixed |
| M044 | low | Digits select an offer | fixed |
| M045 | low | Focused row gets a cyan background | fixed |
| M046 | high | Client and Marketplace filters have no menu | fixed |
| M047 | medium | Filter labels and choices differ | fixed |
| M048 | low | Sort mode name and selection | fixed |
| M049 | medium | Search matches fewer fields | fixed |
| M050 | medium | One empty text for every situation | fixed |
| M051 | medium | Marketplaces without offers count as issues | fixed |
| M052 | medium | Issues open inline with raw client names | fixed |
| M053 | high | No issue is reported when no client is installed | fixed |
| M054 | medium | Loading and reloading look different | fixed |
| M061 | high | Preview does not open the source | fixed |
| M062 | medium | Preview has no loading modal, and errors are inline | fixed |
| N06 | low | `?` opens the guide from the offers and from Manage Marketplaces, and `Enter` on their tab does nothing | fixed |
| N07 | low | The control that opened a dialog loses its mark behind it | fixed |

### SB5: Manage Marketplaces page

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| M064 | medium | Built-in and CATALOGS information is missing | fixed |
| M065 | low | Clients are abbreviated on one line | fixed |
| M066 | high | Framed actions are replaced by numbered text | fixed |
| M067 | medium | Keys differ | fixed |
| M068 | medium | No client picker for refresh, remove and contribute | fixed |
| M069 | low | Built-in marketplace can be registered elsewhere | fixed |
| M070 | medium | Register dialog is one raw form | fixed |
| M071 | low | Long sources wrap instead of keeping their end | fixed |
| M072 | medium | Enter on an empty source ends editing | fixed |
| M073 | low | Register selected clients does nothing without a choice | fixed |
| M074 | medium | Registration review lacks its explanation | fixed |
| M076 | medium | Refresh confirmation lacks context | fixed |
| M077 | high | Remove confirmation lacks context, and Enter confirms | fixed |
| M078 | medium | Refresh and remove give no result | fixed |
| M079 | medium | Action errors are plain text under the workspace | fixed |
| M080 | medium | Running actions use a status line | fixed (D6 for `Ctrl+C`) |
| M081 | low | Registration result of a row is placed in the details | fixed |
| M082 | low | Selection moves after a change | fixed |
| M083 | low | Second sort mode differs | fixed |
| M084 | medium | Search does not match the source | fixed |
| M085 | medium | Empty clients count as issues | fixed |
| M086 | medium | Unavailable clients have no reason | fixed |
| M087 | medium | Loading replaces the page, reloading shows nothing | fixed |
| N08 | low | A letter shortcut does nothing with Shift or Caps Lock | fixed |

### SB6: Contributions

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| M089 | high | Short dialogs are replaced by a full-page form | fixed |
| M090 | low | Field labels have no examples | fixed |
| M091 | medium | No loading state while the review is prepared | fixed |
| M092 | high | Review shows full files instead of a diff | fixed |
| M093 | high | Pull request is submitted without a confirmation | fixed |
| M094 | high | Pull request description is empty | fixed |
| M095 | medium | Success screen differs | fixed |
| M096 | low | Escape returns to the filled form after a submission | fixed |
| M097 | low | Unsupported source message is less helpful | fixed |
| M098 | medium | Contribution is a bare page instead of a framed screen | fixed |
| M099 | high | Prefilled lists are replaced by free text | fixed |
| M101 | medium | Destination label does not say that it is the parent directory | fixed |
| M102 | medium | Choices have no menu | fixed |
| M103 | low | Shift+Tab moves forward | fixed |
| M104 | high | Review tabs, file tree and preview are missing | fixed (D25 for passwords in URLs) |
| M105 | high | Files cannot be excluded | fixed |
| M106 | medium | No file search | fixed |
| M107 | low | Target summary differs | fixed |
| M108 | medium | Editing the title or description clears it | fixed |
| M109 | low | Review keys differ | fixed |
| M110 | high | No confirmation before the pull request | fixed |
| M111 | medium | Loading states are missing | fixed |
| M112 | medium | No success screen | fixed |
| M113 | medium | GitHub errors show the raw command | fixed |
| M114 | medium | Missing catalogs are not explained | fixed |
| M115 | low | `R` does not reload the options | fixed |
| N09 | medium | A contributed file loses its executable permission | fixed |
| N10 | medium | An update cannot be proposed to a private marketplace | fixed |
| N11 | low | A plugin directory managed by a client is accepted as an editable one | fixed |
| N12 | high | Without write access, no personal fork is created | fixed (D21) |
| N13 | medium | A proposal sent again after a refused pull request pushes a second branch | fixed |
| N14 | medium | An excluded file that does not exist is ignored, so a mistyped name is published | fixed |
| N15 | low | Git can ask for a login on the terminal, and does not use the one of `gh` | fixed |

### SB7: Manage Catalog

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| M118 | low | Workspace height differs | fixed; on the last page of the details one blank row stays under the buttons |
| M120 | medium | Unreachable catalogs have another status | fixed |
| M121 | low | Blank rows before REPOSITORY | fixed |
| M122 | low | List shows a position line | fixed |
| M123 | medium | Search keeps a hidden catalog selected | fixed |
| M124 | low | No match keeps an empty details pane | fixed |
| M126 | medium | Backspace opens the removal dialog | fixed |
| M127 | low | Fast wheel movement | kept by decision (D4) |
| M134 | medium | Running changes keep the dialog instead of LOADING | fixed |
| M136 | medium | Refresh failure of one catalog | fixed |
| M137 | low | Long errors wrap differently | fixed (D20 for the text of the Git command) |
| M138 | medium | Failed export shows the whole configuration | fixed |
| M139 | low | Pasted import text | fixed |
| M140 | low | Import choice window | fixed |
| M141 | medium | Import result order and colour | fixed |
| M142 | low | Ignored catalogs in the import result | fixed |
| M143 | low | Import of an empty source list | fixed |

### F: Counter-review

| ID | Severity | Difference | Status |
| --- | --- | --- | --- |
| N17 | medium | The bare page shows for one frame between a dialog and LOADING, and on every page change | fixed |
| N18 | medium | After an installation, an update or a removal, the page shows the old list until it is read again | fixed |
| N19 | medium | A failed installation or update quotes the clone, without the file, repository and revision | fixed |
| N20 | low | The preview of an offered skill numbers one line too many in its other files | fixed |
| N21 | low | ISSUES lists every file of a skill instead of the entry of each copy | fixed |
| N22 | low | The last page of the details of Manage Catalog starts one row too far, with a blank row under the buttons (rest of M118) | fixed |
| N23 | low | Step 3 of the guide colours the frames of Manage Catalog instead of its rows | fixed |
| N24 | high | A secret in the title or description of a pull request is published; their length is not limited, and some valid titles are refused | fixed |
| N25 | medium | Contributions follow `GH_HOST`, and commit with the local Git identity, hooks and signature | fixed |
| N26 | low | The refusal of a branch with other files does not name it | fixed |
| N27 | high | `→` then `Space`, or `Tab` then `Enter`, accepts an uninstall, an update or an overwrite; legacy does nothing, or cancels | fixed |
| N28 | high | In a marketplace question, a key that turns pages leaves the action marked instead of going back to Cancel; the wheel does not turn its pages | fixed |
| N29 | low | The arrows move between the buttons of the options, and a button stays marked while a field has the focus | fixed |
| N30 | medium | `Shift` and an arrow do nothing in the lists, and move the choices of a dialog | fixed |
| N31 | medium | The wheel does nothing over an open list of a dialog, and over the source tree it turns the source once the page changed | fixed |
| N32 | medium | A click with `Shift`, `Alt` or `Ctrl` acts; a click beside an open list of a dialog also reaches what is under it | fixed |
| N33 | low | `D` in Manage Catalog hides the details of that page only | fixed |
| N34 | low | `Enter` on the tabs of Add does not open the selected resource | fixed |
| N35 | low | `Escape` moves the focus of a page to its list, and the wheel keeps the search of a marketplace list open | fixed |
| N36 | low | A key that edits nothing clears the error of a Manage Catalog form, and `Space` closes the result of an export or an import | fixed |
| N37 | low | An issue of several lines is split | fixed |
| N38 | medium | VERSIONS FAILED does not name the repository and the path | fixed |
| N39 | medium | A repository without any resource is accepted as a catalog, with `0 resources indexed` | kept by decision (D22) |
| N40 | low | Small defects of legacy are not copied, and a click opens a revision | kept by decision (D23) |
| N41 | medium | Manage Catalog opens under LOADING until its list is read; legacy already has it | fixed |
| N42 | high | Git asks the credential helpers of the user before `gh`, so a contribution can be pushed with another account | fixed |
| N43 | high | On the offer of a new version, `←` goes round to Update, so `←` then `Space` or `Enter` runs the global update; `N` closes the offer. Legacy stops at Later, and ignores `N` | fixed |
| N44 | low | A click on the right border of User / Project does nothing | fixed |
| N45 | low | An update does not say `Validating installed resource and local file state...` | fixed |
| N46 | low | A resource can be installed without a network, from the saved copy of its repository | kept by decision (D24) |

## Previously accepted

Not counted above: the 140 × 50 minimum size; Tag, Status and Sort in Add; `↑` in Manage Catalog when a search hides the selection (P01).

## New differences

Differences found after the reviews get an ID from N01 and a row in the table of their lot. N01, N04 and N05 are in SA4, N02, N03 and N16 in SA6, N06 and N07 in SB4, N08 in SB5, N09 to N15 in SB6, and N17 to N46 in F. The next free ID is N47.
