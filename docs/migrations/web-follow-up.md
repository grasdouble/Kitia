# Deferred local Web alignment plan

**Status:** Deferred. No local Web acceptance is implied. This document is the standalone backlog and acceptance record for deferred local Web work.

**Accepted TUI comparison baseline:** Recorded on 2026-12-27, when the user closed the TUI and CLI scope. No visual review by the user is recorded.

- **Revision:** not committed. It is the working tree on top of `f4834f625471f97904cab8bf8c8b54f7758424e8`, identified by the SHA-256 of its packed `@grasdouble/kitia` 5.3.3 tarball: `40ba3b55eb87f146142244cd8790dc683adf3f940c7b4d369ebec4f578730177`. Add the commit SHA here when the user commits.
- **Build:** `pnpm --filter @grasdouble/kitia run build` passed. `KITIA_BROWSER_CHANNEL=chrome pnpm --filter @grasdouble/kitia run test:cutover` passed 75/75, 0 skipped, from the installed tarball, on macOS with fake native clients.
- **Validated TUI workflows:** Add, with keyboard and mouse, for skills and agents in Project and User and instructions in Project; update, rollback, bulk update, uninstall and unmanaged removal; Manage Catalog; standalone and plugin contributions to a local repository; marketplace registration and removal, and plugin actions; preview and audit; self-update through npm and pnpm; behavior below the minimum size.
- **Accepted differences from legacy:** the minimum terminal size is 140 columns × 50 rows; in Manage Catalog, `↑` selects the last visible catalog when search hides the selected one; Tag, Status and Sort stay in Add.
- **Not verified:** real native clients, submission to a real GitHub repository, Linux and Windows. See [release verification](release-verification.md).

**Local Web candidate baseline:** Not yet recorded. When resuming, enter the commit SHA and build command/result here.

## Goal and boundary

Align the packaged local Web interface with the accepted TUI behavior, adapting layout and accessibility for browsers. Preserve appropriate browser-specific interactions; do not pursue pixel identity. This work is separate from TUI/CLI closure. The public website and its simulated terminal demo are out of scope.

Do not mark cases complete based only on the preserved observations below. Re-run each applicable scenario against the baselines recorded above, with isolated fixtures and real browser interaction. Record fixture, dimensions, steps, result, and evidence. Fix or explicitly accept each confirmed gap. Check affected CLI callers when shared behavior changes.

## Preserved browser observations

Evidence came from a real browser session against the local executable, using separate fixture project/home at 1200 × 850 and 390 × 844 CSS pixels. Observations below preserve the steps and outcomes needed to resume. The captures of Add and its install dialog are in `docs/migrations/web-follow-up-evidence/`; they are not required to execute this follow-up. The private session URL is omitted.

| ID | Observation and follow-up | P1 status |
| --- | --- | --- |
| W01 — Long list and install options | Inventory → Add; select off-screen `skill-40`, filter License to MIT and search for `skill-40`, open Install, resize to 390 × 844, cancel. Search, license, selection and responsive layout were retained; no horizontal overflow (`scrollWidth == innerWidth`). Re-run against the accepted TUI at both widths. | Verified for this case only; not full Web acceptance. |
| W02 — Details and action parity | Browser shows kind/catalog inline, description, Preview/audit and Revisions; Install is row-level. License, install state and pin information were not visible in Details at either width; Search is labeled “Filter catalogs” while filtering resource IDs. Review information order and metadata against the accepted TUI. Row-level Install is an existing browser adaptation, not automatically a regression. | Open. |
| W03 — Dialog focus | Preview/audit for pinned `skill-40` showed source tree, numbered source and clean `1/1` audit. For `project-local`, DOM focus stayed on `BODY`; immediate Escape did not close the modal; after Tab and Escape, focus returned to `BODY`, not the invoker. Install Cancel also left focus on `BODY`. Verify focus entry, containment, Escape behavior and focus return for every dialog type using real keyboard input. | Open accessibility gap. |
| W04 — Inventory, catalogs and guide | Inventory defaulted to User; Project switch and Hide unmanaged preserved totals 3/2/0; Manage Catalog showed Fixture, current, 52 resources, 0 installed, Edit/Remove/Refresh; Getting started opened and closed. Registry writes, transfer, clipboard, installed revision replacement and contribution review were not verified. | Reads/toggle/navigation only; remaining workflows unverified. |
| W05 — Native client failures | With isolated home, installed plugins and management views showed Claude empty, Copilot command failures and malformed Oh My Pi marketplace-list output. Add showed zero results without those diagnostics. Verify unavailable-client diagnostics remain visible in Add. Successful rows/offers and client/scope mutations were not verified in the real browser. | Open gap; successful native paths unverified. |
| W06 — Inventory and catalog ordering | Web kept its own inventory order; legacy Web sorted by scope, catalog, kind and ID. Manage Catalog sorted by name and offered no Default option, while legacy Web defaulted to order of addition. Compare both screens with the accepted TUI, preserving browser-appropriate sort controls where intentional. | Open; re-check against the selected baseline. |
| W07 — Catalog route and indexing | At audit time, `createCatalogManagementRoute` saved catalog definitions without indexing; its only consumer was its test and the live server did not mount it. Verify the current production route end to end: add/edit/preset/import must update the index as required, report partial/failure results, and avoid persisting invalid state. | Not verified in the live route. |
| W08 — Native layouts and interactions | Real browser coverage did not verify update-all with available updates, the third-party command approval prompt, or catalog plugin install targets. Exercise each in the packaged local Web interface, with cancellation and no-write checks where relevant. | Not verified. |
| W09 — Native client and pointer coverage | Real native clients and successful marketplace rows/offers, client/scope mutations, and real pointer interactions were not fully verified. Fixture-backed commands are not proof of installed native-client behavior. | Not verified. |
| W10 — Marketplace offer keyboard focus | An offer row showed no visible highlight while receiving `Tab` focus. Verify with real keyboard navigation in a browser and ensure the focused offer has a visible, accessible focus indicator. | Open; unchanged from the audited baseline. |

## Deferred acceptance work

1. Add the commit SHA to the accepted TUI baseline at the top of this document, and fill in the local Web baseline, including revision and build evidence.
2. Re-run W01–W10 where applicable in the current local Web interface. Record browser dimensions and interaction method; distinguish runtime evidence from source-only findings.
3. Exercise registry import/export and clipboard failure, installed revision replacement, contribution review, successful native installed/offer rows and client/scope mutations, and focus containment/return across dialog types.
4. Check applicability across skills, agents, instructions and native plugin cases. Update all applicable implementation paths and regression coverage; document intentional Web-specific adaptations.
5. For each confirmed gap, record a reproducible functional RED and the same scenario GREEN, plus directly affected caller checks. Do not treat fixture client commands as proof of real native-client behavior.
6. Update the capability inventory and release notes for any user-facing changes. Run relevant package checks after the final correction. Include browser-based installed-artifact verification.

## Distribution acceptance

The prior tarball evidence established that CLI, TUI and local Web entry points launch outside the workspace; it did not exercise a critical local Web interaction from that installed artifact. Before local Web acceptance, pack the published Kitia package, install outside the workspace, launch the packaged `web --no-open` entry point, then perform and record one critical browser interaction plus applicable W01–W10 checks, including keyboard focus visibility where applicable to the installed artifact. Record package filename/version, exact commands, isolated install location, browser dimensions, fixture, interaction and outcome. This check is in addition to the full Web scenarios above.

Close this follow-up only after each applicable required case is verified fixed or explicitly accepted, all relevant checks pass after the last edit, and installed-artifact Web verification is recorded. Until then, local Web acceptance and any release gate requiring it remain pending.
