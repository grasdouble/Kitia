# Pre-main parity recovery tracker

**Status:** P1 audit and extension recorded; TUI acceptance is pending. This tracker records TUI parity and CLI contract evidence. The initial Web observations are retained for the separate alignment plan after TUI acceptance; neither P1 nor TUI acceptance alone clears the `main` gate.  
**Source of truth:** [Recovery plan](pre-main-parity-plan.md), [feature matrix](feature-matrix.md), and [CLI contract](cli-contract.md).

## Iterations

Iteration statuses: `Not started`, `In progress`, `Blocked`, `Done`. P2 to P4 run sequentially, one at a time, in vibe mode (a director session driving persistent worker sessions) in this worktree on `refactor-code-with-rules-pro`; no Orca child worktrees, no intermediate iteration branches, and no merges between iterations. Advisor applies to the implementation worker: the `good` vibe worker (the `task` agent) must run with `task.agentAdvisor` set to `on` for `task`, confirmed via `cfg://task/agentAdvisor` before the implementation brief and at runtime before edits are accepted. The director session may run with Advisor enabled. Before the first brief of an iteration, record the starting SHA, the verified `task.agentAdvisor` value, and the implementation worker session name, and record each iteration's acceptance evidence in its row.

| ID | Branch | Status | Worktree / base / session / Advisor | Acceptance |
| --- | --- | --- | --- | --- |
| P1 | `refactor-code-with-rules-parity-01-audit` | Done | `/Users/noofreuuuh/orca/workspaces/Kitia/P1-parity-audit`; base `c4f117950aba012ec1eed0b5737778107c2f90ba`; omp session `01a2a2f4-1743-7698-bb50-19c65fe55cfe`; Advisor `default [running]`, verified before the initial brief | Comparative development audit, code/test traces, isolated probes, and remaining verification blockers recorded. No product changes or parity acceptance. |
| P2 | `refactor-code-with-rules-pro` | In progress | this worktree (vibe mode); base `1693413`; `task.agentAdvisor` = `{"task":"on"}` (global config) verified before the implementation brief; implementation worker `P2Resume` (replacing `P2TUI`, `P2TUIb` and `P2TUIc`); the user confirmed in Agent Hub that the `P2Resume` Advisor is present at runtime; then worker `P2Screens`, `task.agentAdvisor` = `{"task":"on"}`, its live advisor transcript confirmed by the director and the user on 2026-12-24 | Address TUI blockers, pointer/keyboard gaps, size handling and UI differences from the audit. Record the confirmed minimum and run its boundary cases. |
| P3 | `refactor-code-with-rules-pro` | Not started | This worktree (vibe mode); record starting SHA, verified `task.agentAdvisor`, and implementation worker session before the implementation brief | Address remaining TUI gaps and shared behavior, check affected Web and CLI callers, and address confirmed CLI contract regressions. Preserve Web UI and UX findings for the later plan. |
| P4 | `refactor-code-with-rules-pro` | Not started | This worktree (vibe mode); record starting SHA, verified `task.agentAdvisor`, and implementation worker session before the implementation brief | Accept the TUI using development evidence, verified minimum, comparative captures and approved exceptions; record its revision and evidence for the later Web alignment. Final tarball acceptance stays after Web alignment. |

Split correction work into additional sequential iterations if P1 shows independently reviewable workflows; assign them before P4 and do not defer a known gap to the final smoke check.

## P1 environment and fixture

Both entry points were built at `c4f117950aba012ec1eed0b5737778107c2f90ba` on macOS arm64, Node `26.13.0`, pnpm `12.23.0`. The tracker entry was the only pre-existing working-tree change at build time. No tarball or public-site server was used.

| Surface | Build (exit 0) | Launch from its own fixture project |
| --- | --- | --- |
| Legacy TUI | `pnpm --filter @grasdouble/kitia-legacy build` | `node "$ROOT/app/dist/kitia.js" dashboard` |
| Candidate CLI/TUI/local Web | `pnpm --filter @grasdouble/kitia build` | `node "$ROOT/packages/kitia/dist/kitia.js" <args>`; `dashboard` for TUI, `web --no-open` for local Web |

- Create separate temporary `project`, `home`, `config` and `source` directories per run. Set `HOME`, `XDG_CONFIG_HOME=$HOME/.config`, and `KITIA_CONFIG_DIR` accordingly; use the resolved Node binary, not a home-dependent shim. Write `1\n` to `$KITIA_CONFIG_DIR/onboarding-complete`. For the offline terminal cases use `PATH=/usr/bin:/bin`, `TERM=xterm-256color`, `COLORTERM=truecolor`, and `FORCE_COLOR=3`.
- Create one Basic catalog `Fixture` with repository `https://github.com/fixture/team-tools`. Write `{"catalog_version":1,"sources":[{"name":"Fixture","repository":"https://github.com/fixture/team-tools"}]}` to `catalogSources.json` in both the configuration root and its `source-catalogs` directory. Write `source-catalogs/Fixture.json`: `catalog_version:1`, `catalog_name:"Fixture"`, `source_repository:"fixture/team-tools"`, `source_ref:<fixture commit>`, and `resources` as below.
- Add rows in this order: `skill-01` through `skill-40` at `skills/<id>/SKILL.md` (index `source_path` is the directory), `agent-01` through `agent-06` at `agents/<id>.md`, then `instruction-01` through `instruction-06` at `instructions/<id>.md`. Each row has `id`, `kind`, `source_path`, `status:"stable"`, `tags:["even"]` or `["odd"]`, and `license_status:"MIT"` for even IDs, otherwise `"Apache-2.0"`. Description: `Description for <id>. ` plus `A long detail sentence. ` five times. CLI filter cases also set matching `license_spdx`, as normal indexing does. Source Markdown has name and description frontmatter and benign body text; commit on `main` as `Fixture <fixture@example.invalid>` with subject `Audit fixture`, no signing. PTY comparison captures use the equivalent source tree pinned at `d02271dd96675a4d1f8b375cf756d59b5236d526` in both builds. Independent temporary Git commits may differ by timestamp.
- Use Git's `url.file://<fixture>/source.insteadOf=https://github.com/fixture/team-tools` through `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0`, and `GIT_CONFIG_VALUE_0` for local reads; disable global/system config and terminal prompts. For cached CLI preview/history, first warm the checkout with `preview agent agent-02 --audit`, then remove the rewrite (`GIT_CONFIG_COUNT=0`) for pinned reads. Leaving the rewrite active on a warm cache changes `git remote get-url origin` to `file://…`; origin verification then correctly rejects the fixture, so that failed probe is not a product finding.
- Install no managed artifacts in the shared manual fixture. Write unmanaged `project-local` and `user-local` skills to `.agents/skills/<id>/SKILL.md` in their respective roots, agents `project-helper` and `user-helper` to `.claude/agents/<id>.md`, and `local.instructions.md` to Project `.github/instructions/`. Inventory totals: Project 3, User 2, Updates 0. Native unavailable-state TUI and CLI runs deliberately omit Claude, Copilot, and Oh My Pi from `PATH`; successful native client scenarios require an additional fixture.

## TUI evidence

[Comparative PTY frames](pre-main-parity-evidence/terminal-frames.md). Forward inputs to an actual PTY; captures used pyte `0.8.2` as the terminal emulator. Keys were sent separately (arrows `ESC [ B`, Enter `CR`, Escape `ESC`); SGR coordinates are one-based, wheel down `ESC [ < 65 ; x ; y M`, click `ESC [ < 0 ; x ; y M` followed by its `m` release. Wait for inventory and Add to finish loading before comparing. Tests below concern screen content and state, not RGB renderer parity.

| ID / case | Steps and expected reference | Observed / decision |
| --- | --- | --- |
| T01 — Long Add, keyboard, 80 × 24 and 120 × 42 | Launch, `A`, Down ×18. Legacy keeps title, filters, headings and the selected row in view; at 80 × 24 the row advances from `skill-01` to `skill-19`. | **Open gap — P2 blocker.** Candidate draws the list beyond the PTY viewport. At 80 × 24 the captured frame shows the tail of the list and Details, but no filters, table heading, or selected row; Details tracks movement. At 120 × 42 the opening frame can lose the header, filters, selected row and contextual actions; after movement the header and selection can return while the details content is displaced. Filtering to one row makes the screen usable again. Keyboard shortcuts working do not make the workflow visually navigable. |
| T02 — Long Add, pointer only after `A`, same sizes | Wheel down twice over a visible table row. Legacy advances to `skill-03`. Click License → MIT → Install resource → resize to 120 × 42 if needed → Cancel. Legacy restores MIT, `skill-02`, and 26 results. | **Open gap — P2 blocker.** On the candidate, repeated wheel down at the captured row coordinates left the frame and selection unchanged at both sizes; visible rows were clickable (`agent-05` selected at both sizes). At 80 × 24 the visible Details Install button opened the correct agent's options, and clicking Cancel after resizing retained `agent-05`. On the long-list frame the License control was missing at both dimensions, so pointer-only filtered-dialog restoration could not be reached; do not infer a separate License hit-target bug. Repeat with a correctly bounded viewport and independent filter/row/wheel checks. |
| T03 — Filtered Add, keyboard, both sizes | `A`, `L` (Apache-2.0), `F`, type `skill-19`, Enter to apply, Enter again to open options. Resize through 79 × 24, 80 × 23, 80 × 24, 120 × 42; press Escape. | **Verified match (selection/result), open gap (presentation) — P2.** Both restored one result, `skill-19`, Apache-2.0 and the search; both showed User as the selected skill scope. Legacy groups destination choices under a dropdown and uses Validate/Cancel; candidate uses separate buttons and Review installation/Cancel. Legacy splits compact toolbar/context actions and stacks details; candidate labels, summary, filters and action position differ by size. Tag/Status controls surfaced by the current matrix are not automatically regressions against older CLI-contract prose. No install was applied in either PTY. |
| T04 — Size boundary and hidden input | Start at 79 × 24 and 80 × 23; `A`, Down ×18, restore 120 × 42. Separately open skill options at 120 × 42, shrink to 79 × 24, press Escape, restore. Recovery plan calls for a warning and discarded input below the eventually approved minimum. | **Open gap against P2 target, not a legacy regression.** Neither narrow start showed the warning; after resize both runs had advanced to Add `skill-19`. Escape at 79 × 24 dismissed the dialog and it stayed dismissed after restoring. Shrinking without input preserved the open dialog in T03. Extreme-size warning and suppressed pointer input are **Not verified**. |
| T05 — Installed inventory, keyboard, 120 × 42 | Wait for default User, `2` for Project, `H` twice, `P` and Escape. Compare visible counts, selection, scope, details, preview and return. | **Verified match** for default scope, Project switch, Hide/Show retaining totals, source/audit opening and return to current scope. **Open gap — P2/P3:** legacy selects `project-helper` first and presents boxed summaries, in-table headings, paths/clients and focused details; candidate selects `project-local` and shows changed summary/controls, field labels and keyboard hints. Different selected fixtures mean preview formatting comparisons do not establish source-content differences. Full pane pagination, installed revisions, update and contribution from that screen were not exercised in the built PTY. |
| T06 — Manage Catalog, keyboard, 120 × 42 | From Catalog press `G`, `P`, Escape. Legacy shows `Fixture`, 52 indexed, 0 installed, `UP TO DATE`, toolbar actions, contextual Edit/Refresh/Remove, and selectable presets. | **Verified match** in counts, current freshness, preset picker/cancel. **Open gap — P3 after P2:** candidate `CURRENT`, compact inline `[E edit] [D remove] [R refresh]`, and renamed toolbar controls differ from the legacy layout. Add/Edit/Import/Export, refresh/mutation results and pointer behavior remain unverified in the comparative PTY. |
| T07 — Marketplace and guide, keyboard, 120 × 42 | `M` for installed plugins, `A` for offers, Escape, `G` for management, Escape, `?`, Escape. Test when all three native clients are unavailable. | **Open gap — P2/P3:** both distinguish unavailable clients in installed inventory and expose management diagnostics. Legacy offer view has `Client / marketplace issues (6)` and tells users to open it; candidate shows `No offers match the current filters` and no diagnostics control. Candidate dev output also showed a React missing-key warning on this route and `MaxListenersExceededWarning` on some Add launches; warnings are observed, not proof of a leak. Guide opens/closes in both; legacy showed Catalog after close, candidate restored Marketplace. Successful clients, grouped rows, live offers, approvals and native mutations were not exercised here. |

### Minimum recommendation

**No supported minimum can be certified from P1.** Keep **80 × 24 as the single P2 design and test candidate**, not a promise or multiple screen-specific minima. Legacy can keep one selected row and actions visible at 80 × 24; candidate filtered Add and Install Options also render at that size, but the unfiltered fixture fails there and at 120 × 42. Exploratory fresh-start/`A`/Down probes also lost important parts of the unfiltered frame at 80 × 40, 88 × 32 and 100 × 40. The 160 × 60 frame retained table/title/selection with visual clipping, and 160 × 80 retained a selected row and usable top-level Add controls; neither size was exercised across every essential screen. Raising the number would conceal rather than resolve list overflow. P2 should first bound the viewport independently of list length, then run essential screens and dialogs at the candidate and both one-axis boundaries (79 × 24, 80 × 23), extreme warning, and shrink/restore with discarded keyboard and pointer events. Approve a single number only after those pass.

## Local Web evidence

Real Orca browser tab against the local executable, with separate fixture project/home, at **1200 × 850** and **390 × 844** CSS pixels. [Wide Add](pre-main-parity-evidence/web-add-wide.png), [narrow Add](pre-main-parity-evidence/web-add-narrow.png), [narrow install dialog](pre-main-parity-evidence/web-add-dialog-narrow.png). The private session URL is not part of the evidence.

| ID / case | Steps and observed result | Status |
| --- | --- | --- |
| W01 — Browse long list and install options | Inventory → Add; click off-screen `skill-40`; set License to MIT and search to `skill-40`; focus row and press Enter; click its Install. User default; resize to 390 × 844 with dialog up, then Cancel. Search, MIT and selected row are retained, with `documentElement.scrollWidth == innerWidth == 390`; Details moves from adjacent to below. | **Verified match** for filtering, selection, default scope, cancel/state and responsive layout. Candidate terminal overflow did not reproduce in the browser for this workflow. |
| W02 — Browse detail and action parity | In W01 compare filtered Details with terminal Add. Browser exposes kind/catalog inline, description, Preview / audit and Revisions, with Install on each row. No visible license, install state, or pin information in Details in either width; search is labeled `Filter catalogs` but filters resource IDs. | **Open gap — P3.** Review field ordering and missing metadata against the agreed TUI workflow, not pixel parity. Row-level Install is an existing documented browser adaptation, not itself a regression. |
| W03 — Preview, keyboard focus | Preview / audit for pinned `skill-40` opens source tree, numbered source and clean `1/1` audit. From Inventory, click Preview / audit for `project-local`; wait for the audit. DOM focus stays on `BODY`, immediate Escape leaves modal open; Tab enters its Search files input, then Escape closes. Focus falls to `BODY` again instead of returning to the invoker. Install Cancel also leaves focus on `BODY`. | **Open gap — P3 accessibility.** Move focus into the dialog on open and back to the invoking action on close; verify with actual keyboard input. Focus containment across all dialog types not established by this case. |
| W04 — Inventory, catalog management and guide | Inventory defaults to User, switch to Project, Hide unmanaged: list empties and totals remain 3/2/0, then Show unmanaged. Open Manage Catalog: `Fixture`, current, 52 resources, 0 installed, and Edit/Remove/Refresh. Open and close Getting started. | **Verified match** for these reads, toggle and navigation only. Browser registry writes, transfer, clipboard behavior, installed revision replacement and contribution review remain **Not verified**. |
| W05 — Native client failures | Marketplace → Installed plugins, Manage Marketplace, Add. With isolated home, Claude reported empty, Copilot command failures and Oh My Pi malformed marketplace-list output were visible in installed and management views; Add displayed zero results without those issue details. | **Open gap — P3.** Distinguish an unavailable client from zero matches as in T07. Successful installed/offer rows and client/scope mutations were **Not verified** in the actual browser. |

## CLI evidence

All comparisons use the CLI contract, not legacy human text. `node "$ROOT/packages/kitia/dist/kitia.js"` was invoked 44 times in the isolated CLI fixture (including the intentional warm-cache rewrite failure described above); no product code changed.

| ID / commands | Observed | Status |
| --- | --- | --- |
| C01 — `--version`, `--version extra`, `--help`, `-h`, `inspect --help` with unusable config path | Version `5.3.3` and newline only (0); extra argument stderr only (1); help works independently of configuration (0). | **Verified match.** |
| C02 — `list --json`, `search skill-19 --kind skill --license Apache-2.0 --tag odd --status stable --catalog Fixture --json`, repeat with incompatible MIT; `show skill skill-19` | 52, 1 and 0 results respectively; discovery arrays with correct stream. `show` identifies Fixture/skill/skill-19. Delete the fixture index and rerun list/validate: list emits `[]`, JSON warning on stderr, exit 1; validate exits 1. | **Verified match.** Partial healthy results alongside another failing source additionally checked in the focused integration test. |
| C03 — `inspect` by exact local path, with and without `--file`; `preview <kind> <id> --audit`; `versions <kind> <id>` | Inspect clean (0), listing paths without source unless `--file`, for skill and agent in Project/User and instruction in Project. User instruction, traversal, plugin kind and `--json` rejected (1, stderr only). Pinned preview and one-commit history succeeded for all three standalone kinds with valid fixture origin. | **Verified match for these cases.** CLI executable audit-attention exit 2, symlink refusal, 500/256 limits and pinned native plugin preview were not tested by the direct probes (integration coverage is narrower than every executable combination). |
| C04 — `check --network`, `check --json`, `dashboard --non-interactive`, `doctor --scope user --json`, `migrate --dry-run`, `validate` | Reject `--network` for check (1); v1 check report is `ok` with no managed resources (0); dashboard lists all 5 unmanaged paths across scopes (0); doctor v1 in User reports missing `gh`, skips network and exits 2; migration skips empty inventories (0); validate succeeds before index removal. | **Verified match.** No actual package update or interactive relaunch. |
| C05 — `catalog export registry.json`, `catalog list`, `collection export selection.json Fixture:skill:skill-19 Fixture:agent:agent-02 Fixture:instruction:instruction-02`; standalone plans | Export/list/export exit 0; selection contains three pinned references. Executable contract tests additionally verify v1 reports, defaults for all standalone kinds, explicit skill destinations in both scopes, rejected unsupported destinations, and unchanged incompatible inventories under `--force`. | **Verified match within these checks.** Scoped argv tests cover import, refresh, scripted install, and provenance/conflict gates; signed collection trust, confirmed standalone executable lifecycle and catalog preset flows were not repeated manually. |
| C06 — `plugin list --json`, `plugin marketplace list --include-discovered --json` | Both exit 2 with per-client issues instead of pretending successful reads; `groups` and `marketplaces` are separate arrays. Fixture-backed argv tests check recognized Claude/Copilot/Oh My Pi output, groups, cancel-before-mutation, exact scope, and Claude's second digest consent. | **Verified match for missing-client path and named test fixtures.** Live native CLI behavior and real marketplace success are **Not verified**; fixture client commands are not the installed client binaries. |

### Scoped corroboration

The first command uses the already-built executable for the contract file and fixture-backed native tests. The other two are integration corroboration, not substitutes for terminal or browser interactions. Run from the workspace root; no package was packed.

```sh
node --test packages/kitia/test/contract/cli-contract.test.js packages/cli/src/plugins/__tests__/native-cli.integration.test.js packages/cli/src/plugins/__tests__/command.integration.test.js
node --test packages/cli/src/command-line/__tests__/retained.integration.test.js packages/cli/src/inventory/__tests__/check.integration.test.js packages/cli/src/catalogs/__tests__/discovery.integration.test.js packages/tui/src/source-inspection/__tests__/installed-inspection.integration.test.js packages/web/src/server/source-inspection/__tests__/installed-inspection.integration.test.js packages/web/src/client/catalogs/__tests__/catalog-installation.integration.test.js packages/node-adapters/src/catalog-management/__tests__/workspace.integration.test.js
node --test packages/node-adapters/src/installations/__tests__/installations.test.js packages/tui/src/installations/__tests__/installations.test.js packages/web/src/server/dashboard/__tests__/session.integration.test.js
```

Results: **19/19**, **22/22**, **25/25**. The third command includes the stale-review case where a post-review edit is preserved, missing-audit refusal, and Web two-stage unmanaged removal. These are not RED/GREEN: P1 changes audit documentation and captures only. Documentation gate: `pnpm run docs:test`.

## P1 code and test audit extension

The extension reused both builds at the recorded revision. Comparative probes used fresh, independent copies of the 52-row fixture and the same offline PTY setup at 120 × 42. The compact/resize observations remain T01–T04. See the [Add frames](pre-main-parity-evidence/extension-add-frames.md) and [inventory and catalog workflow frames](pre-main-parity-evidence/extension-workflow-frames.md). A **source finding** is a code-path difference, not a passing or failing runtime scenario. No product exception has been accepted.

### Add and terminal input — P2

| ID | Reproduction and result | Code and test trace |
| --- | --- | --- |
| E01 — Visible window and resize | **Observed (T01–T04).** Fix the unbounded Add list and keep heading, selected row, filters and actions reachable before changing cosmetics. Reuse the 52-row fixture and add a longer list, testing keyboard and wheel independently, wide/compact layouts, each axis just below and at the proposed minimum, very small size, warning quit and input suppression, and exact restoration on resize. Keep 80 × 24 a candidate, not a commitment. | Legacy `app/src/tui/screens/catalog.mts:146` computes a row window from selection and pane height; `app/src/tui/dashboard.mts:555,843` handles wheel and mouse ownership. Candidate `packages/tui/src/catalogs/index.js:117,165,251` binds and renders option rows without the equivalent selected-row viewport; `packages/tui/src/dashboard/pointer.js:105` requires a scroll-aware target. Candidate `catalogs.test.js` covers row movement, not that it stays visible in the mounted terminal. Legacy `catalog-render.test.js` exercises wheel routing in split and stacked layouts. |
| E02 — Search Escape versus leaving Add | **Observed.** `A`, `L`, `F`, type `skill-19`, Enter. Press `F`, then Escape: legacy clears Search and License, stays in Add (52 rows); candidate leaves the Search and Apache-2.0 applied (one row). In a separate run after Enter, Escape to Inventory, then `A`: legacy retains Search, Apache-2.0 and `skill-19`; candidate reopens unfiltered with the large-list clipping from T01. The observed legacy reopen conflicts with `cli-contract.md:815-817`; obtain an explicit reset-versus-restore decision. Do not confuse this with T03, where both restore state on dialog cancel. | Legacy `app/src/tui/dashboard.mts:648-680` manages section and filter transitions. Candidate `packages/tui/src/catalogs/index.js:13-20,70-81` applies edits eagerly and treats Escape like Enter while editing; `packages/react-ui/src/dashboard/index.js:169` creates the Browse page. Add functional coverage that distinguishes editor cancellation, screen re-entry, dialog return, and dependent facet reset. |
| E03 — Shortcut leaks out of Search | **Observed.** `A`, `F`, type `skill-19` without Enter, then send `p` as a separate keystroke: legacy shows `skill-19p` and no matches, candidate opens Source inspection for `skill-19`. Text editing must own the key. Check the other destructive or navigational shortcuts and mouse controls while editors/dialogs own input. | Candidate `CatalogListScreen` calls `useBlockNavigation(editing)`, while contextual `Action` has its own input handler (`packages/tui/src/dashboard/primitives.js:188`). Legacy `dashboard.mts` routes modal and search input before active-screen actions. `catalogs.test.js` and `primitives.test.js` exercise parts separately, not their simultaneous ownership. |
| E04 — Pointer facet operation | **Observed.** With one visible row (`A`, `F`, `skill-19`, Enter), click **All licenses** (legacy `88,15`, candidate `65,11` in the probe; click the label if layout differs). Legacy opens an anchored menu with All licenses, Apache-2.0 and MIT; candidate immediately selects Apache-2.0 without a menu. Not a hit-target failure. This complements T02, where overflow hid the control. | Legacy `dashboard.mts:657-680,843` handles opening, choosing and mouse routing; candidate `packages/tui/src/catalogs/index.js:61-68,251-325` routes facets to cycling controls. Keep the older `catalog-render.test.js` assertion for committed selection and pointer behavior as a reference, not as candidate proof. |

### Inventory and standalone lifecycle — P2 input, P3 shared outcomes

- **E05 — Inventory scope, filtering, install/revision/review.** **Observed:** after returning from Add in the unmanaged-only fixture, `H` then `2` leaves unmanaged hidden in Project in both builds. T03 verifies User default and clean return from skill options, not apply. **Source findings:** legacy `app/src/core/inventory/view.ts:127-165` matches independent search terms against metadata including status, scope, catalog and issue paths; candidate `packages/react-ui/src/dashboard/inventory.js:28-53` searches a contiguous string across fewer fields. Legacy `app/src/tui/features/resources/workflow.mts:95-129,287-382,405-450` remembers destination choices by scope, gates review, and owns Tab/Cancel; `modals.mts` shows the chosen ref and pin effect. Candidate integrated options/review are `packages/react-ui/src/dashboard/operations.js:19-60,88-93`, not the standalone TUI fallback test component; it renders paths, scope and audit but not the selected ref/source in final review, although `packages/node-adapters/src/dashboard/reviews.js:63-82` carries the ref. Check mounted revision/ref visibility and cancel-without-writes, then install/replace and read actual paths/bytes for skill and agent in Project/User and instruction in Project only. Also exercise scoped skill-only bulk updates, managed uninstall, refusal per destination and post-action state; the unmanaged fixture cannot drive those paths. Legacy `dashboard-session.test.js` already tests selecting a full SHA, and the scoped candidate installation tests corroborate adapter checks, not full PTY parity.
- **E06 — Stale unmanaged removal. Observed, candidate safer.** Switch to Project (`2`) and select `project-helper` (already first in legacy, Down once in candidate); legacy Delete, Right/Enter; candidate `d`, `y`. At the second confirmation overwrite the fixture's `.claude/agents/project-helper.md` with `Changed after review\n`; legacy Right/Enter, candidate `y`. The candidate displayed `Unmanaged artifact target changed since review` and the file bytes matched the new content; legacy deleted the file after both confirmations. Legacy `app/src/core/installations/unmanaged.ts:10-83` rescans and validates paths but does not bind bytes to the dialog; candidate `packages/node-adapters/src/dashboard/reviews.js:150-178` binds the first review through a one-use second token and delegates to the reviewed application effect. Do not reintroduce legacy deletion: change safety requires preserving changed data. Candidate mounted TUI and same-origin Web tests separately assert refusal and byte preservation; they do not assert all kinds or interactive Web presentation. Pending: reviewed managed mutation and other kinds through production entry points.
- **E08 — Inspection and cancellation.** **Source findings:** legacy `app/src/tui/features/inspection/workflow.mts` owns pane, file, search, pagination and return; candidate `packages/tui/src/source-inspection/index.js:20-108,201-283` has scoped tests for compact pane switching, long file paging and keyboard revision navigation. `packages/react-ui/src/dashboard/index.js:247-258` settles a pending inspection over any non-null dialog; `openRevisions` instead checks pending-object identity. Add a deferred-response scenario (Preview → Escape → another dialog → resolve/reject first preview), asserting the newer dialog is preserved. This race and mounted preview routing across both hosts remain unverified; no dedicated Web UX audit was added.

### Catalog management and contribution — P3, after terminal blockers

- **E07 — Catalog removal. Observed.** In a fresh fixture, `G`, Delete (legacy) or `d` (candidate), Enter, `y`. Both confirm removal of definition and index, then display success. Both remove `Fixture` from the active registry; legacy deletes `source-catalogs/Fixture.json`, candidate leaves it on disk. Candidate built CLI `catalog remove Fixture` separately exits 0 and removes both active definition and index. Legacy `app/src/core/catalogs/manage.ts:295-309` and candidate CLI `packages/cli/src/catalog-management/command.js:76-81` remove the index; dashboard `packages/node-adapters/src/dashboard/index.js:67-71` calls the definition-only application removal. Check the same dashboard outcome for Web; do not change the CLI behavior or assume an orphan index proves rediscovery.
- **E07a — Catalog creation, freshness and transfer.** **Source findings:** legacy `app/src/tui/features/catalog-management/workflow.mts` validates and drives Basic/Custom, presets, staged transfer, freshness and refresh outcomes; legacy `manage.ts` indexes on add/edit. Candidate `packages/tui/src/catalog-management/index.js:103-165,262-272` collects all three Custom mappings and implements transfer; dashboard wiring updates definitions/list without explicitly refreshing the source index on add/edit/preset and does not render refresh failure/partial result details. `packages/application/src/catalog-management/index.js` and legacy `manage.ts:317-375` use different export envelopes (`{version,catalogs}` versus `{catalog_version,sources}`); candidate TUI parser also refuses its own empty export. Existing candidate component tests cover Custom fields, stable edit ID, preset dispatch, import conflicts and export/clipboard failure, not actual index effects or round trips. Use a fresh local upstream with one failing source, an existing conflicting definition, both export formats including zero entries, and assert subsequent Browse visibility, safe cancellation, and partial-result reporting. Confirm desired cross-version format before treating incompatibility as intentional.
- **E09 — Contribution entry and publish safety.** **Observed:** Project `project-helper` → click Contribute in legacy or `2`, Down, `c` in candidate (after initial User load) opens the form; Escape returns to Inventory. Integrated standalone reachability is present: `packages/tui/src/dashboard/launch.js:38-43,86-95` supplies `Contribution` to `packages/react-ui/src/dashboard/index.js:279-305`, also used by `inventory.js:40-53`. **Source findings:** legacy `app/src/tui/features/contribution.mts:131-209,522-533,579-731` provides enumerated choices, optional file exclusion/re-review, pointer actions, separate consent and input blocking while sending. Candidate `packages/tui/src/contributions/screen.js:99-133,171-206` mostly uses editable fields and keyboard; `S` passes `confirmed: true` and remains handled while submitting. The application and resolver tests prove stale/blocked/preview-only refusal and exact scoped-copy resolution, not pending-input ownership. Use a deferred local publish port to test repeated `S`, Escape, and at-most-one invocation, and cover managed/unmanaged skills and agents in both scopes, Project instructions and native add/update. Live submission requires a disposable authenticated repository and separate approval; no remote publication was attempted.

### Native marketplace — P3 safety before presentation

- **E10 — Registration, install review, scopes and provenance.** **Observed:** T07 shows the candidate missing the legacy failure summary in unavailable-client Offers. **Source findings:** legacy `app/src/tui/features/plugin-actions.mts:105-153,436-443` asks consent after review, and `app/src/application/plugins.ts:771-861` checks marketplace origin and separately confirms required registration and install. Candidate integrated Add routes through `packages/tui/src/dashboard/launch.js:55-63` to `packages/tui/src/plugins/native.js:404-421`, which confirms generic targets before `packages/application/src/plugins/index.js:189-199` inspects and directly requests install without the legacy origin/registration step. Per-client installed/unknown state and pre-consent source details are also missing in the candidate target selector. Separately, `packages/react-ui/src/plugins/index.js:240-255` offers Remove for each returned registration, with no built-in guard at this UI boundary or in the candidate removal application forwarding; legacy protects built-ins and warns when Claude removal may delete installed plugins and saved data (`app/src/application/plugins.ts:623-635`). Verify with temporary fake client commands: absent, matching and conflicting registrations; built-in remove refusal; cancellation at each step; exact digest retry; inspect/read before consent and no writes on refusal. Then test with disposable supported native clients, not the audit workstation's installations.
- **E10a — Native semantics and failure recovery.** Legacy previews pinned/historical plugin revisions but the native client controls installed version; do not treat revision preview as a native version selector. Compare legacy cached listings and retention on reload failure (`app/src/tui/__tests__/dashboard-plugins.test.js`, listing reuse test) with candidate `packages/react-ui/src/dashboard/marketplace.js:173-186,395-409`. Fixture tests support exact Claude JSON and approvals, Copilot User native versus Project JSONC declaration and independent on-disk state, and Oh My Pi text commands/upgrade; they do not prove all installed/update/enable/disable/remove flows with current live versions or failure retention in the mounted TUI. Claude Local and Managed scopes are operation-specific (Managed update-only in the contract); do not infer support from Project/User fixtures. Native offer preview, multi-client installed-state display, long-list navigation and marketplace mutations remain open under Q03.

### CLI and shared-caller corroboration

- **E11 — Built CLI `inspect`.** A Project `large.md` of 1,048,577 bytes produced incomplete audit, stdout and exit 2. A symlink `link.md` → `target.md` with `--file link.md` produced the symlink refusal on stderr only, exit 1; target contents remained `fixture bytes\n`. These narrow Q05 but do not cover all 500/256 bounds, signed collections, distribution self-update or confirmed lifecycle combinations.
- **E12 — `check --scope user --target <other>`.** Built human mode exited 1 with stderr only. With `--json`, it exited 1 with one v1 `status:error` envelope on stdout, code `INVALID_ARGUMENT`, and empty stderr. This matches `cli-contract.md:1085-1089`; `packages/cli/src/inventory/__tests__/check.integration.test.js` asserts empty streams at the lower-level handler, before top-level reporting, so the differing test result is not a product contradiction. The stale `gh skill` delegation statements (`cli-contract.md:32,260,1010`) contradict the reviewed-file plans and `feature-matrix.md:14`; the hidden-unmanaged Web default (`cli-contract.md:249-251`) contradicts W04 and the matrix; Add Tag/Status omission (`cli-contract.md:817-818`) contradicts the candidate Add UI. Review these statements, and the observed legacy reopen conflict in E02, as contract decisions; do not alter docs just to declare parity.

Additional scoped corroboration from the workspace root (no real native mutations or remote publishing):

```sh
pnpm --filter @grasdouble/kitia-legacy exec tsx --test --test-name-pattern='catalog install writes nothing until registration|Copilot project activation preserves' src/core/plugins/__tests__/catalog-plugins.test.js
node --test --test-name-pattern='catalog|approval|scope|unavailable' packages/application/src/plugins/__tests__/plugins.test.js packages/application/src/plugins/__tests__/native-inventory.test.js
node --test packages/tui/src/catalog-management/__tests__/catalog-management.test.js packages/tui/src/contributions/__tests__/contributions.test.js packages/tui/src/plugins/__tests__/plugins.test.js packages/tui/src/source-inspection/__tests__/source-inspection.test.js
node --test packages/application/src/contributions/__tests__/contributions.test.js packages/node-adapters/src/contributions/__tests__/resolver.test.js
node --test packages/node-adapters/src/catalog-management/__tests__/catalog-refresh.integration.test.js packages/node-adapters/src/plugins/__tests__/plugins.test.js
node --test --test-name-pattern='changed target|changed file|preserves bytes|stale conflict|second confirmation' packages/tui/src/dashboard/__tests__/launch.test.js packages/tui/src/installations/__tests__/installations.test.js packages/node-adapters/src/installations/__tests__/installations.test.js packages/web/src/server/dashboard/__tests__/session.integration.test.js
node --test --test-name-pattern='same-origin lifecycle route consumes stale reviews' packages/web/src/server/installations/__tests__/installations.test.js
```

Results in order: **2/2**, **11/11**, **25/25**, **6/6**, **15/15**, **7/7**, **1/1**. These fixture-level tests identify coverage boundaries, not acceptance or RED/GREEN for audit documentation. Dedicated browser UI/UX work remains out of scope until TUI acceptance.

## Outstanding cases and order of correction

| ID | Status and fixture/action needed | Iteration recommendation |
| --- | --- | --- |
| Q01 | **Open gap:** T01/T02/T04 block visible, repeatable compact and wide Add and enforce no minimum. Reuse the documented list fixture, add a much longer list and exercise visible row, independent keyboard/pointer navigation, menus, paging, dialog buttons, restore and hidden input first. | P2, before label/layout cleanup. No global size acceptance before viewport proof. |
| Q02 | **Partially verified:** E06 covers stale unmanaged Project agent removal through the real PTY. Still exercise real review/apply and return after Add skill and agent (Project/User) and instruction (Project only) for applicable destinations; revisions/pinned replacements, managed and successful unmanaged removals, bulk skill update, and managed stale-review preservation. Seed a separate tracked-lock fixture and controlled upstream commits. | P2 for terminal input and state; P3 for shared outcome mismatches with affected caller checks. Preserve post-review bytes. |
| Q03 | **Not verified:** Browse/install/enable/disable/update/uninstall and marketplace register/refresh/remove with isolated successful Claude (User/Project/Local; Managed update-only), Copilot (User and Project declaration), and Oh My Pi (User/Project) environments. P1 terminal PATH intentionally has no clients; Web isolated reads saw Copilot failures and malformed Oh My Pi marketplace output; the argv fixture tests do not establish live compatibility. Need disposable client-specific marketplaces, native versions and no shared real installations. Also exercise same-package grouping, catalog pin previews/versions, registered-offer inspections and approval rejection. | P3 audit/correction extension; fix T07/W05 diagnostic ambiguity before sign-off. |
| Q04 | **Partially verified:** E07 confirms the catalog-removal side-effect discrepancy; E09 covers entering and cancelling standalone contribution. Remaining: Basic/Custom create/edit, import review/conflicts/export clipboard/download/reload, marketplace filters and long rows, preview pane paging, keyboard/pointer dialogs outside Add, contribution preview and submit. Successful contribution submission needs disposable authenticated GitHub repositories and explicit authorization; local rewrite cannot establish authenticated visibility/provenance. | P3; use separate approved external-side-effect exercises for submissions. |
| Q05 | **Partially verified:** E11 corroborates attention exit for an oversized installed file and a symlink refusal. Still verify CLI confirmed revisions/updates/uninstall, signed collections, channel-dependent self-update, remaining audit and history bounds, and native command/version combinations at the built executable. The self-update case needs an isolated eligible npm/pnpm install, not a workspace build. | P3 for demonstrated CLI divergences only; the later distribution gate does not replace required development cases. |
| Q06 | **Open gap:** T05/T06 non-blocking layout differences carry forward after P2. W02/W03 are evidence for the separate Web plan, not dedicated P3 scope. E02/E12 list CLI contract contradictions. No manual CLI product regression was confirmed in P1's exercised cases. | P3: align confirmed contracts and docs; record approved intentional differences explicitly, without changing the feature matrix merely to claim parity. |

**Correction order:** P2 starts with bounded Add layout, independent keyboard and pointer ownership, focus, anchored filters, state restoration, and the global minimum boundary (E01–E04). Then prioritize visible revision/target and modal/input safeguards on the same TUI paths (E05/E08). Schedule catalog consistency, contribution in-flight consent, and native registration/consent and built-in protections before cosmetic work (E07/E09/E10); split these into sequential correction iterations if needed. Preserve the candidate's stale-removal refusal (E06) and verify applicable Web/CLI callers for changed shared outcomes. Carry initial Web UI and UX observations to the separate plan; no P2 or packaging work was started here. Mark the unsatisfied portions of Q02–Q05 pending; positive fixture tests do not clear them.

### Q07 — TUI self-update and dashboard reopening

**Not audited.** [The feature matrix](feature-matrix.md) requires an eligible global npm or pnpm installation to close the interactive dashboard before updating and reopen it after success. Q05 covers the CLI command only and is not evidence for the interactive flow.

Trace the legacy TUI entry point, eligibility and confirmation checks, update invocation, restart logic, and relevant tests. Compare them with the candidate and record code findings separately from executed evidence. At P4, use an isolated eligible global installation with a controlled update candidate and verify that the old interactive session closes, the update succeeds, and the dashboard reopens on the installed new version. Also check that an ineligible installation does not attempt the update and that a failed update is not reported as success. Record the package manager, exact commands, and observed behavior; a workspace build is not evidence for this case. Keep unexecuted variants explicitly unverified. **This case does not block P2 Add corrections; it is required for TUI acceptance.**

## P2 correction evidence

### E01 — bounded Add list (T01, T02)

Development build from base `1693413` plus uncommitted P2 changes. Functional tests live in `packages/tui/src/catalogs/__tests__/catalog-viewport.integration.test.js` and mount the real dashboard with the 52-row fixture at explicit dimensions.

- **RED**, `node --test src/catalogs/__tests__/catalog-viewport.integration.test.js` in `packages/tui`, before product changes: 6/6 failed. Add at 80 × 24 and 120 × 42 did not keep `ADD FROM CATALOG 52 results` in view; 160 × 50 lost the column headings; after resizing, Search left the view.
- **RED**, added scenarios: at 80 × 24, two PgDn left the details pane blank instead of showing the license (the scroll offset moved content the wrong way, also at base). With the previous top-pinned window, Installed inventory moved its first row on the first Down.
- **GREEN**, same command: keyboard scrolling in both directions with a sticky first row, wheel, click after scrolling, details paging, focus ownership, resize, filtering and dialog cancel, and the Installed inventory window. `node --test` in `packages/tui` passes.
- **Real PTY**, built `packages/kitia` at 80 × 24 and 120 × 42, keyboard and SGR mouse: filters, headings, selected row, details and actions stayed in view. The list showed 4 rows at 80 × 24 and 13 at 120 × 42. Down ×18 selected `skill-19`; one Up kept the same window. Wheel notches moved one row each. A click selected a visible row after scrolling, the License facet could be clicked, and Cancel after a resize kept the selection and filter.
- **Behavior changes:** on terminals shorter than 38 rows, Add replaces the shortcut panel with the one-line navigation hints; below 30 rows it also drops the top and bottom filter borders. Long details page with PgUp/PgDn or the wheel.

Remaining at the end of E01: the details pane can show only a few lines on short terminals. The minimum size is covered under T04 below.

### E02–E04 — Search Escape, keyboard ownership, facet menus

Development build from base `1693413` plus uncommitted P2 changes. Approved E02 decision: follow the legacy TUI. Escape while editing Search clears the query and License, keeps Catalog and Kind, and stays in Add; reopening Add restores the query, filters and selection. `cli-contract.md` now says so.

- **RED**, `node --test src/catalogs/__tests__/catalog-input.integration.test.js src/dashboard/__tests__/input-ownership.integration.test.js src/plugins/__tests__/plugins.test.js` in `packages/tui`, before the E02–E04 changes: 23 tests, 16 failed. Add had no facet menu at either size, Escape kept the query and License, reopening was unfiltered, and keys or clicks reached the page during Add search, Installed search, installed-file search, catalog management and plugin consent. The 7 passing tests are plugin scenarios.
- **GREEN**, same command: 23/23.
- **RED**, review follow-up: `node --test src/catalogs/__tests__/*.test.js` had 5 failures. A facet or query change kept the old selection (legacy selects the first result), arrows did nothing during Add search (legacy moves the selection), and at 120 × 42 and 160 × 50 the first frame dropped a letter from the description.
- **GREEN**, after those fixes, with page keys also ignored behind a search field or menu: `node --test` in `packages/tui` passes (79/79).
- **Real PTY**, built `packages/kitia` at 80 × 24 and 120 × 42, keyboard and SGR mouse: clicking License opened a menu under the control and choosing MIT gave 26 results. `q`, `?` and `m` typed in Search stayed query text. Escape while searching gave 52 results and stayed in Add; `p` typed after `skill-19` opened no preview. Escape then `A` restored the query, License and selection. After resizing between the two sizes, the Kind menu opened and was operated by keyboard. Installed search and installed-file search kept typed shortcut letters.
- **Not driven in PTY**, covered by functional tests only: the plugin consent prompt and the marketplace registration editor, which need a native client fixture.
- **Behavior changes:** Add facets open a menu instead of cycling on click (the letter shortcuts still cycle). Catalog, Kind and License offer only values that can match, and a Catalog or Kind change resets License. A query or facet change selects the first result. While any editor, menu or prompt owns the keyboard, page shortcuts and page keys are ignored; a click on a control ends the editor first. As in legacy, arrows still move the selection during Add and Installed search.

Remaining: Escape in installed-file search ends editing but keeps the typed filter (E08). The contributions keyboard-order test failed once under coverage while it waited a fixed 30 ms per step; it now waits for the expected output. An earlier single coverage failure was not identified. In a PTY run without `GIT_TERMINAL_PROMPT=0`, the catalog freshness check of an unreachable private repository let Git print a username prompt over Manage Catalog. Corrected since: the TUI and local Web dashboards set `GIT_TERMINAL_PROMPT=0` (`git-prompt.integration.test.js`). E05 and E08 are covered in the last P2 subsection.

### Details at 100 × 45 (follow-up to E01)

The advisor noted that a clipping case seen at 100 × 45 was missing from the previous report. It is a defect. `P2TUI` became unreachable while investigating it; `P2TUIb` reproduced and fixed it.

- **RED**, `node --test src/catalogs/__tests__/catalog-viewport.integration.test.js`: 13 tests, 2 failed. The framed action buttons left the Details pane only the first description line at 100 × 45 and none at 100 × 50. With the whole-column pane width removed, 100 × 45 also lost letters while paging.
- **GREEN**: 13/13. Action buttons are framed only when the Details pane has at least 24 rows.
- **Real PTY**, 100 × 45: the description wrapped without lost letters and the three actions were in view.

### List arrows and wheel

Legacy (`app/src/tui`, source reading): arrows wrap in Add, installed inventory, installed plugins, Manage Catalog and the revision lists, and stop at the ends in marketplace management and offers. The wheel stops at the ends everywhere except Manage Catalog, where it wraps. The candidate now matches.

- **RED**: 5/5 new scenarios in `dashboard`, `catalogs` and `catalog-management` navigation tests failed, 1/1 revision chooser scenario failed, and 3/3 in `plugins/__tests__/list-navigation.integration.test.js` failed.
- **GREEN**: those files and their neighbours pass (60/60).
- **RED/GREEN**, follow-up: in the marketplace manager view without a Back control, which the dashboard does not use, arrows did nothing during `F` search. The dashboard view already moved the selection; both do now.
- **Real PTY**, 120 × 42: Up on the first Add row selected `instruction-06`, Down returned to `skill-01`, and wheel up on the first row did not move.
- **Gap:** when installed plugins overflow their pane, the wheel over the rows scrolls the pane, as before, instead of moving the selection, and the arrows do not keep the selected row in view.

### T04 — minimum size and hidden input

Below 80 columns or 24 rows the dashboard shows **Terminal too small**, the current and required dimensions and, when it fits, `Press q to quit`. The dashboard stays mounted and laid out at its last usable size, clipped out of view. The terminal input drops keys, clicks and wheel without queueing them; only `q` and `Ctrl+C` quit. 80 × 24 was the candidate at that time; the minimum is now 140 × 50 (see the last P2 subsection).

- **RED**, `node --test src/dashboard/__tests__/size-gate.integration.test.js`: 7 tests, 6 failed. No warning at 79 × 24, 80 × 23, 40 × 10 or 12 × 3, and a shrunk dialog or search stayed on screen and took input. The 80 × 24 case passed.
- **RED**, added scenario: opening Add emitted `MaxListenersExceededWarning`, which Node prints over the screen.
- **GREEN**: 8/8. The dashboard now listens for resizes once.
- **Real PTY**, built `packages/kitia` with the P1 fixture: starting at 79 × 24 and 80 × 23 showed only the warning, typed keys had no effect after growing to 80 × 24, and `q` exited 0. From 120 × 42 with Install Options open, shrinking to 79 × 24, 80 × 23 and 60 × 10 while sending keys, clicks and wheel, then restoring 120 × 42, gave the same content below the header; Escape closed the dialog with `skill-05` and Apache-2.0 kept. An Add search shrunk and restored at 80 × 24 gave an identical screen and continued to `skill-19`. At 40 × 10 and 12 × 3 the warning came first.

#### Fit at 80 × 24 (superseded by 140 × 50)

Observed with a throwaway probe on the real dashboard unless marked "component only" (mounted without tabs and brand).

Does not fit:

- **Installed inventory**: 30 lines; brand, tabs and Project/User totals are above the screen.
- **Installed plugins with no native client**: 26 lines; the top is above the screen.
- **Manage Catalog with an unreachable catalog**: 27 lines because of the long freshness error (20 lines and fits when the catalog is reachable).
- **Contribution form** (`C` on an installed skill): fields are squeezed over each other and unreadable.
- **Add filters**: the screen fits, but every filter value is truncated (`All …`, `Apac…`, `Def…`).
- **Installed plugins with 8 rows** (component only): the details actions are cut off.
- **Marketplace management with 3 registrations** (component only): 26 lines before tabs and brand.

Fits: installed preview, delete confirmation, guide, Add with its License menu, Install Options, Revisions, Manage Catalog add/preset/edit/import/export/remove dialogs, empty marketplace offers and management, marketplace registration, marketplace confirmation (component only) and contribution review (component only, scrolls). Dialogs over installed inventory leave fragments of the page beside them, with or without the size gate.

Not probed: native consent prompt, catalog plugin install targets, offers with rows and offer inspection, second removal confirmation, update-all.

### Fitting 80 × 24 (superseded by 140 × 50)

`packages/tui/src/dashboard/__tests__/fit.integration.test.js` renders each case at 80 × 24 with temporary fake clients (`fake-clients.js`) and requires the whole frame to fit, the named actions to be on screen, and the selected row to stay in view. Each case failed before its correction and passes after it: installed inventory, installed plugins, Manage Catalog with unreachable catalogs, Add filter values, contribution form, marketplace management, marketplace offers, and plugin install options. Short terminals (under 30 rows) place details beside lists, pin detail actions under the pane, and write filters and form fields on one line.

Probed afterwards, no test: the plugin action confirmation, both removal confirmations and a failed offer inspection fit or scroll. Not verified: update-all with available updates, the third-party command approval prompt, catalog plugin install targets (`renderCatalogPluginTargets`), and a real-PTY pass of these layouts at 80 × 24 and 120 × 42.

Difference from legacy, **approved by the user**: in Manage Catalog, when search hides the selected catalog, `↑` selects the last visible catalog; legacy `cycleIndex` from no selection selects the one before last.

E05 and E08 are covered in the next subsection.

### 140 × 50, E05 and E08 (worker `P2Resume`)

Development build from base `1693413` plus uncommitted P2 changes. **The minimum TUI size is 140 columns × 50 rows** (user decision; it supersedes every 80 × 24 statement in the P2 subsections above, which record earlier runs). P1 evidence is unchanged.

**Full-run failures of the previous handoff.** Both were fixed in the tests without changing assertions. "installed plugins fit 140 × 50" was reproduced under CPU load: the input settled before Ink's measured repaint (seen up to 329 ms later); the test now waits for the `CLIENT` column. "Escape while editing Add search" was **not reproduced**; the inferred cause, from Ink's source, is that it holds a lone Escape back, so it can be handled after the input settled. The test now waits for `40 results`. Three runs of both files under CPU load then passed. The two unrun `plugins.test.js` tests pass.

**Screens checked at 140 × 50** with temporary fake clients, never real installations: first run and guide, register-marketplace and Manage Catalog dialogs (up to 40 catalogs), both removal confirmations, installed preview and revisions, native command approval (including a long one), catalog plugin install targets, offer inspection, and update-all. Corrected, each with a failing test before the change:

- From `P2TUIc`'s last pass, not in its handoff: `r` on a selection hidden by search refreshed every catalog (also at `1693413`; `catalog-management.test.js`), Manage Catalog search matched internal ids (in the audit below), and a table row that did not fit could vanish from the middle of the list (`dashboard/workspace.js`; `primitives.test.js`, "table rows that do not fit are cut at the end").
- A skill with an update left no detail lines above the Installed actions.
- A long approval command pushed the panel out of bounds; it now scrolls.
- Manage Catalog dialogs with long catalog lists did not keep title and actions in view.
- Pre-existing at `1693413`: `r` on an unreachable catalog and Backspace in the removal and export dialogs crashed the dashboard; `R` discarded per-catalog errors. All now keep the dashboard open, and refresh shows the errors. Refresh-result presentation (E07a) stays in P3.

**E05 and E08**, RED before and GREEN after:

| Change | Test (RED → GREEN) |
| --- | --- |
| Installed Catalog search matches each term, in any order, against scope, catalog, kind, ID, name, status, description and issue codes and paths (TUI and Web) | `react-ui` `dashboard.test.js`, "inventory search matches every term": 1 failed → 32/32 |
| Final review shows source catalog and repository, revision (marked when selected from history) and target root (TUI and Web) | same file, "the final review names its source, revision, and target": 1 failed → 35/35 |
| A closed preview that resolves or rejects late no longer replaces a newer dialog (TUI and Web) | same file, "a closed preview that … late": 2 failed → 34/34 |
| Escape in the preview file search clears it and restores the previous pane (TUI) | `source-inspection.test.js`, "Escape abandons the file search": 1 failed → 9/9; the mounted assertion in `input-ownership.integration.test.js` that pinned the kept filter is updated |

**Shared-code audit.** Web is not size-gated; these are all the non-test differences from the base in `react-ui` and `web`:

| File | Change | Why; effect on Web |
| --- | --- | --- |
| `react-ui/catalog-management` | Search drops the internal `id` | Legacy TUI and Web match name and repository only |
| `react-ui/dashboard/index.js` | Pending-dialog identity; `roots` passed to the review; unused `navigation` prop removed | E08 and E05; Web `Enabled` never read `navigation` |
| `react-ui/dashboard/inventory.js` | Search terms (E05); detail actions can be pinned under a terminal pane | Web search changes as legacy Web; Web details markup unchanged (`terminalLayout` only, extra pane props ignored) |
| `react-ui/dashboard/marketplace.js` | `bounded` workspace in terminals; `navigation` removed | Terminal height only; Web ignores both |
| `react-ui/dashboard/operations.js` | Source, revision and target in the review | E05, intended on Web |
| `web/server/dashboard` | `GIT_TERMINAL_PROMPT=0` | Git must not ask for credentials on the server's terminal |

**Gates before the follow-up below:** `tui` 118/118 with coverage (lines 96.53%, branches 88.34%); `react-ui` 35/35; `pnpm --filter @grasdouble/kitia-local-web test` 68/68 (the earlier 29/29 came from `@grasdouble/kitia-web`, the root public website); `architecture:check`; `docs:test` 2/2; changeset format; `oxfmt` on modified JavaScript; `pnpm --filter @grasdouble/kitia build`.

**Real PTY**, built `packages/kitia`, the P1 fixture layout, keyboard only, at 140 × 50 and 180 × 60: two-term inventory search; Add, install options and final review with source, revision and target; shrink to 139 columns showing the warning and discarding `y`; restore, apply, and the installed file present; installed preview with file search and Escape; Manage Catalog refresh; marketplace; guide; `q` exits 0. Starting at 139 × 50, 140 × 49 and 12 × 3 showed the warning.

**Not verified:** real native clients; native-client screens and pointer input in this PTY pass (functional tests only); the local Web interface in a real browser.

**Open:**

- No user decision is pending. Approved: the Manage Catalog `↑` difference above, and keeping the Tag/Status/Sort filters in Add with their contract wording.
- Unchanged from base: a native action result prints as raw JSON.
- Unchanged from base's wide table, source reading: a marketplace offer row holding `Tab` focus shows no highlight.

### Follow-up: table rows, preview panes, overflowing plugin lists (worker `P2Resume`)

| Change | Test (RED → GREEN) |
| --- | --- |
| A table row that does not fit is cut at the end (fix already in place, now tested) | `primitives.test.js`: without `flexShrink: 0` rows 1, 3, 5, 7 showed → rows 1 to 4 |
| Preview panes cycle as in legacy (`workflow.mts`: source, audit, tree) and `Shift+Tab` goes backward. The candidate also ran `Tab` in the opposite order | `source-inspection.test.js`, "Tab cycles the preview panes": failed → passed |
| The wheel over a plugin, marketplace, or offer list longer than its pane moves the selection instead of the view. Arrows were already as in legacy: they wrap for installed plugins, stop at the ends elsewhere | `fit.integration.test.js`, "overflowing installed plugins": failed on the wheel → passed |

The three plugin tables now use the sticky window of the Catalog table (`useResourceWindow`) instead of a scrolled area, so client diagnostics stay under the rows and no `Scroll:` line is drawn. Rows outside the window stay mounted and hidden (`TableRows`): unmounting them changed the `Tab` order of the offer rows, caught by "marketplace offers fit" (`Shift+Tab` reached `offer-18` instead of `offer-40`), and would have dropped their number keys. The marketplace and offer wheel assertions passed before the change too; they are regression guards.

**Gates after the follow-up**, all after that follow-up's last code edit: `tui` 121/121 with coverage (lines 96.71%, branches 88.43%); `architecture:check`; `docs:test` 2/2; changeset format; `oxfmt --check` on modified JavaScript; `pnpm --filter @grasdouble/kitia build`. `react-ui` and Web have no edits in this follow-up and were not rerun. One earlier coverage run failed in "Manage Catalog dialogs with long content": the input settled before the pasted import text was drawn; the test now waits for it, with the same assertions.

**Real PTY**, rebuilt `packages/kitia`, fake clients with 40 rows, at 140 × 50 and 180 × 60, after the last code edit: SGR wheel to both ends of the installed plugins, marketplace management, and offer lists with the selection in view; client diagnostics under the rows; offer number outside the window; `Shift+Tab` to the last offer; `q` exits 0. This run predates the changes in the next follow-up. Preview `Tab` and `Shift+Tab` and arrow wrap in installed plugins passed in an earlier pass at both sizes, before the row-mounting change, which touches neither.

### Follow-up: marketplace page keys and `Tab` order (worker `P2Resume`)

| Change | Test (RED → GREEN) |
| --- | --- |
| In marketplace management and offers, `PgUp`/`PgDn` move the selection by the listed rows when the details cannot page (`plugin-screen.mts`). Installed plugins page only their details, as in legacy | `fit.integration.test.js`, "marketplace management fits" and "marketplace offers fit": the selection did not move → passed. The overflowing-details case and the installed plugins `PgDn` assertion passed before too; they are regression guards |
| Installed inventory rows keep their `Tab` order after the list scrolls, and a row outside a list window is no `Tab` stop (also in the plugin tables). The inventory now keeps those rows mounted, as the offer table does; a hidden row renders nothing | `list-navigation.integration.test.js`, "Installed inventory Tab stops": `local-04` instead of `local-12` → passed. "marketplace offers fit": `Shift+Tab` reached `offer-40` outside the window → passed |
| The revision chooser, which also sliced its rows at `1693413`, keeps them mounted the same way | `source-inspection.test.js`, "TUI revision chooser Tab stops": picked `r06`, `r05` instead of `r00`, `r33` → passed |
| Numbered details actions in marketplace management are cleared and rendered together. Selecting the current row again could clear them without rendering them | `plugins.test.js`, "same grouped source states": no browse call once the page keys re-selected the row → passed. The arrows could re-select the row the same way at `1693413`; not reproduced inside the dashboard |

One coverage run failed in "Installed inventory fits": the input settled on a layout that was not yet measured. The test now waits for the description, with the same assertions. Twelve runs under CPU load did not reproduce it, with or without the `Tab` order change.

Keeping rows mounted costs something in long lists. With 500 installed skills, the median arrow press took 13 ms when rows were unmounted, 68 ms with every hidden row rendered, and 32 ms with hidden rows rendering nothing (one probe, not a test).

**Gates**, all after the last code edit: `tui` 124/124 with coverage (lines 96.75%, branches 88.75%); `architecture:check`; `docs:test` 2/2; changeset format; `oxfmt --check` on the JavaScript changed from the base; `pnpm --filter @grasdouble/kitia build`. `react-ui` and Web have no edits in this follow-up and were not rerun. The page keys and `Tab` order were not checked in a real PTY.

### Handoff: Catalog and Manage Catalog audit batch (final P2 state)

The audit rows are those of `agent://CatalogScreensAudit` (A1–A15, B1–B30). Worker `P2Resume` started the batch and stopped on user request; worker `P2Screens` finished it.

| Rows | State |
| --- | --- |
| B1–B5 | Done, RED/GREEN (`P2Resume`). |
| B7, B8, B9, B28, clone origin check | Done; "Catalog audit phase B" below. |
| A1–A15 | Done; "Installed Catalog screen" below. |
| B6, B10–B27, B29, B30, `name[folder]` labels | Done; "Manage Catalog screen" below. |

No finding was rejected as wrong. A12, which the audit flagged as possibly stale, is covered with the installed screen. TUI tests that add a catalog must use `packages/tui/src/__tests__/local-repositories.js`, or they clone from GitHub.

**Open for P3:**

- Web default order of the installed inventory (A5): Web keeps the inventory's own order, while legacy Web sorts by scope, catalog, kind and ID.
- Web default order of Manage Catalog (B15): legacy Web defaults to the order of addition (`app/src/web/client/catalog-management.tsx`), while Web sorts by name and offers no Default.
- `createCatalogManagementRoute` (`packages/web/src/server/catalog-management`) saves without indexing. Its only consumer is its own test; the live server does not mount it.
- Unchanged from base: a native action result prints as raw JSON, and a marketplace offer row holding `Tab` focus shows no highlight.
- Not verified: real native clients; the local Web interface in a real browser; the layouts for update-all with available updates, the third-party command approval prompt and catalog plugin install targets.

### Catalog audit phase B and the clone origin check (worker `P2Screens`)

Recorded in the CLI contract, the feature matrix and `.changeset/clear-local-inspection.md` (the release entry for the new package).

| Rows | Behaviour | Tests |
| --- | --- | --- |
| B7 | Dashboard add, preset and edit index the repository before saving, and save nothing when that fails. The TUI reports the resource count; local Web only confirms the change | `application` catalog-management: indexed before it is saved, preset indexed, not saved when indexing fails, edit indexed before saving. `node-adapters` `catalog-actions.integration.test.js`: an added catalog is listed with its resources. TUI: waits while a new catalog is indexed, then reports the count |
| B8 | Dashboard removal deletes the definition, index and Kitia's clone; a rename drops the former ones | `application`: a removed catalog is forgotten, a renamed one leaves no index. `node-adapters`: a removed name can serve another repository |
| B9 | The dashboards export and import the version-1 registry format (`catalog_version`, `sources`); `{version, catalogs}` files are no longer accepted | TUI configuration transfer; Web `configuration import submits the chosen catalogs`; CLI and Web "never save a registry that cannot be read back" |
| B28 | Import results list added, ignored (with reasons), refreshed and failed catalogs. CLI `Ignored:` lines give the specific reason | `application`: ignored with a reason, indexes what it adds and keeps what fails. `node-adapters`: an import indexes the added catalogs. CLI: `.git` suffix |
| Pre-existing at `1693413` | A user `url.<base>.insteadOf` rule made every existing clone fail with `origin does not match` (`remote get-url` shows the rewritten URL). The check now reads the stored URL | `node-adapters`: "editing a catalog reindexes its existing clone under a rewritten repository URL" |
| Follow-up to that fix | `config --get` returns the last of several origin URLs while `git fetch` uses the first, so such a clone passed. Every stored origin URL, from any configuration file, must now be the configured one | `catalogs.test.js`, "refuses a checkout that … makes fetch from another origin URL" for the checkout, the global configuration and an included file: 3 failed → passed |

Legacy has no counterpart to the origin check: it clones into a new temporary directory for every index (`app/src/core/catalogs/repository.ts`).

**Cutover journeys.** `package-cutover.test.js` had not run since the minimum size changed: its PTY driver now defaults to 140 × 50 and the Ink journeys follow the large layout. The three inventory journeys at 60, 80 and 124 columns, sizes that now only show the warning, are one journey with a long inventory at the minimum size. The Add journey at 80 columns is now "keeps the Add catalog search and local preview keyboard journey": the same keys at 140 × 50, with preview checks that follow the side-by-side panes.

**Gates**, all after the last code edit, with isolated configuration and fake clients: with coverage, `tui` 129/129 (lines 96.83%, branches 89.37%), `domain` 27/27, `application` 78/78, `node-adapters` 119/119, `react-ui` 36/36, CLI 74/74, Web 70/70; `architecture:check`; `oxfmt --check` on the JavaScript changed from the base; `docs:test` 2/2; changeset format and status; `@grasdouble/kitia` contract 11/11 (builds the package) and `test:cutover` 55/55, one of which reruns the contract suite against the installed executable. The phase B behaviour had no separate real-PTY pass.

**Since this run:**

- CLI `catalog remove` kept the clone, so `catalog add` of another repository under the same name failed with `origin does not match` (reproduced with the built package; present at `1693413`). The CLI now adds, imports and removes through the shared use cases; `catalog-files.integration.test.js` covers removal and a leftover clone on add and import: three cases failed, then passed.

### Installed Catalog screen, audit rows A1–A15 (worker `P2Screens`)

The terminal screen is `packages/tui/src/inventory/screen.js`; local Web keeps its own layout and facet options. None of these rows changes the CLI. The view model shared with Web also searches every term over more fields, as the feature matrix records.

| Rows | Behaviour in the terminal | Local Web |
| --- | --- | --- |
| A1–A4 | Cards count both scopes, with managed/unmanaged and current/warning breakdowns. No page title; bordered toolbar; **Hide unmanaged** beside the scope switch | Unchanged |
| A5 | Unmanaged copies first, then catalog, kind and ID | Unchanged: it keeps the inventory's own order, while legacy Web sorts by scope, catalog, kind and ID (`application/snapshot.ts`, source reading). Open for the Web alignment |
| A6, A7, A14 | Capitalized statuses; selected row white on blue, `›` on the scope, other rows in their kind colour; `No matching resources.` | Unchanged |
| A8, A9 | Paged record: catalog, license, revision, clients, paths, readable issues, unmanaged note and source. Legacy action order and labels | Unchanged |
| A10, A11 | `D` hides the details; `K`, `C`, `L` cycle the filters; `Delete`, or `Backspace` with an empty search, removes. The hints name these keys | Unchanged |
| A12, A13, A15 | Legacy `Tab` order with the list as one stop; search, filters, sort, selection, details and visibility kept across pages; one line per unreadable inventory | Unchanged |
| Facets | Each menu offers only what the other facets leave listed; `C` cycles the catalogs of the selected kind (`helpers.mts`) | Unchanged: every value is listed |
| Scope switch | Another scope starts from no search, filter, sort or selection; unmanaged and details visibility stay (`dashboard.mts`) | Unchanged |

Audit correction to A10: legacy `C`, `K` and `L` cycle the filters; they open no menu (`app/src/tui/dashboard.mts`).

Tests: `installed-screen.integration.test.js`, eleven cases. Against the sources as staged before this screen, eight failed, each at its first changed behaviour: breakdowns (A2), action order (A9), unmanaged path and client (A8), `D` (A10), hints (A11), the tab bar in the `Tab` order (A12), empty wording (A14), and default order in the Manage Catalog round trip (A5). A1, A13 and A15 sit behind those first assertions; they rest on the audit and the passing cases. The facet and scope switch cases were also observed failing, then passing. The case keeping `Delete` and `Backspace` from removing while the search is focused passed without a change.

**Real PTY** at 140 × 50 and 180 × 60, rebuilt `packages/kitia`, isolated configuration and stub clients, with skills whose `SKILL.md` carries the metadata legacy reads. At both sizes: cards, default order, hints, the whole shortcut panel with the five-action outdated row selected, `PgDn` down to `SOURCE PATH`, `K` cycling, and the User/Project switch clearing the Kind filter. Legacy on the same files shows the same record on the first details page at both sizes, and the same update count. At 140 × 50 only, in an earlier run: `C`, `D`, `Backspace` opening the uninstall review (not confirmed), and `PgDn` reaching the unmanaged note below the fold. Legacy keys were not exercised. The driver strips colours, so A7 rests on source. `Tab` order, state kept across pages and the unreadable inventory were checked by the integration tests only.

The `name[folder]` label of custom catalog resources, left open here, is recorded below.

**Gates**, with isolated configuration and fake clients (none was invoked). After the last code edit: with coverage, `tui` 140/140 (lines 97.04%, branches 89.9%), `react-ui` 36/36 and Web 70/70; `architecture:check`; `oxfmt --check` on the JavaScript changed from the base; `docs:test` 2/2; changeset format; `@grasdouble/kitia` contract 11/11 and `test:cutover` 55/55. Run before that edit, which touches only `react-ui` and a TUI test, with coverage: `domain` 27/27, `application` 78/78, `node-adapters` 119/119, CLI 77/77.

### Manage Catalog screen, audit rows B6, B10–B27, B29, B30 (worker `P2Screens`)

The terminal screen is `packages/tui/src/catalog-management/` (`screen.js`, `dialogs.js`, `wizard.js`, `transfer.js`, `modal.js`), rewritten against `app/src/tui`. CLI and local Web are unaffected unless the row says otherwise.

| Rows | Behaviour in the terminal | CLI and local Web |
| --- | --- | --- |
| B6 | `D` hides and shows the details; `Delete` or `Backspace` opens removal | Unchanged |
| B10 | The preset picker shows each repository. Presets save as `Anthropics`, `matt-pocock`, `github-awesome-copilot` and `blender-skills` | CLI `catalog add <preset>` and Web preset additions save the same names |
| B11 | An unreachable catalog is `UNAVAILABLE` with a short reason and keeps its cached resource count; a refresh reports the full error. A catalog never indexed asks for a refresh, also in the installed screen's warning line | Web shows the same reason and count. CLI unaffected |
| B12 | The list appears at once with cached counts; each row shows a sleeping cat until its repository is checked | Unchanged |
| B13 | One refresh and refresh all show a working dialog, then counts, with failures behind `S` | Output unchanged; the shared refresh use cases also report `resources` |
| B14, B16, B17 | `Tab` goes through section tabs, search, sort, buttons and the list as one stop. Selection, search, sort and details visibility stay across pages. The search shows a cursor and `Escape` clears it | Unchanged |
| B15 | Default (order of addition), Name, Status, Resources, Installed | Web keeps its sort options and re-sorts the listing, which now arrives in order of addition |
| B18–B21, B23–B25 | Legacy no-match message with an empty details pane; installation cards; `CONNECTED CATALOGS N`; legacy buttons and status words; paged `catalog` details without names or mapping JSON; legacy shortcut hints | Unchanged |
| B22 | Status, selection, action and dialog colours by meaning | Unchanged |
| B26 | Add and edit check each step: name, HTTPS GitHub URL, Basic or Custom with the arrows, then a list of entries (`A` adds, `Delete` removes) | Unchanged |
| B27, B29, B30 | Removal preselects, confirms, waits and reports, with key hints at each step; `Escape` in the import review returns to the pasted text; export reports one line and shows the JSON only when the clipboard fails | Unchanged |

**Custom labels.** A resource of a custom catalog is labelled `name[folder]` in the installed screen's list filter and details (`inventory/catalog-labels.js`, from the saved mappings now returned with the dashboard inventory). As in legacy, folders installed in either scope decide how same-named ones are told apart; a case covering that failed, then passed. Web and CLI are unchanged. The terminal and Web `installedFor` mappings differ on purpose (legacy terminal names, order and ` · ` separator against the Web's sorted, comma-separated labels), so they are not shared.

Tests: `catalog-management.test.js` and `catalog-management-navigation.integration.test.js` in `packages/tui` cover the rows, with `catalog-management-colors.test.js` for B22; `catalog-labels.test.js` and `installed-screen.integration.test.js` cover the labels; `application` covers preset names and refresh counts, `catalog-actions.integration.test.js` the unindexed warning. Against the previous screen (`catalog-management/index.js` and `chrome.js` as staged before it), 16 of the 18 screen cases and 8 of the 13 navigation cases fail; the others guard kept behaviour (refused refresh, export without a clipboard, wrapping and wheel, removal preselection). Each case fails at its first changed behaviour, so not every row was seen failing on its own. The colour case (B22) also fails against that screen, and the shortcut hint assertion (B25) fails with only the old hint line restored. The cutover journeys follow the new screen: `Delete` for removal, clicks on **Sort by**, the default order, and a report to close after refresh all.

**Real PTY** at 140 × 50 and 180 × 60, rebuilt `packages/kitia`, isolated `HOME` and configuration, local Git repositories, a stub clipboard: list, unreachable and never-indexed catalogs, details toggle, sort, search, both refreshes with their errors, a Custom add with a refused URL and path, presets, edit, export, import with its review, removal, and selection and sort kept after leaving. Colours were read from the emulator for the selected row, `UNAVAILABLE`, **Add catalog**, **Remove** and the card titles. At 140 × 50 an unreachable or unindexed catalog's details take two pages. Legacy was not run again for this screen: the comparison rests on the audit's PTY observations and `app/src/tui` source. Pointer input was not exercised in this pass.

**Gates**, all after the last code edit, with isolated configuration and fake clients: with coverage, `tui` 152/152 (lines 97.48%, branches 90.71%), `domain` 27/27, `application` 80/80, `node-adapters` 119/119, `react-ui` 36/36, CLI 77/77, Web 70/70; `architecture:check` and `architecture:test` 15/15; `oxfmt --check` on the JavaScript changed from the base; `docs:test`; changeset format; `@grasdouble/kitia` contract 11/11 and `test:cutover` 55/55.

## PR readiness

- [ ] TUI code/test audit and development scenarios are complete; the validated TUI revision and evidence are recorded for the third plan.
- [ ] The separate local Web alignment against the accepted TUI is complete, and the CLI documented contract is verified; no required case remains `Not verified`.
- [ ] Every observed gap is verified fixed or explicitly accepted; comparative evidence has been reviewed.
- [ ] The supported minimum TUI dimensions and below-minimum behavior have passed the resize and input cases.
- [ ] Q07 — TUI self-update and dashboard reopening were traced in legacy and verified from an isolated eligible global installation.
- [ ] Short tarball acceptance passed from an isolated installation: CLI, PTY TUI (including compact Add) and browser local Web.
- [ ] Relevant gates passed; the matrix and release notes reflect the verified contract. Only then is the branch ready for a PR to `main`.
