# Deferred local Web alignment plan

**Status:** Superseded on 2026-12-29. `kitia web` now shows the [terminal dashboard itself](web-terminal/plan.md), so there is nothing left to align. The rest of this document is the record of the previous browser interface, whose code was removed once the user had validated the new one: the files it names no longer exist.

**What remains, now followed in the [tracker](web-terminal/tracker.md):**

- **W05 and W09, real native clients:** no run with real Claude Code, Copilot CLI, or Oh My Pi is recorded, in the terminal or in the browser. See [release verification](release-verification.md).
- **Acceptance by the user** from an installed package, in the browsers and systems listed in the tracker.

W01 to W04, W06 to W08, and W10 to W14 no longer apply: their screens and routes are not reachable. Nor do the differences to keep, which the user agreed to lose. The [shared changes](#shared-changes-that-already-apply-to-the-local-web) are covered by the terminal dashboard.

**Accepted TUI comparison baseline:** Updated on 2026-12-29, after the [TUI parity work](tui-visual-parity/tracker.md), in which the user answered every open decision. It replaces commit `18744bd`, recorded on 2026-12-27 when the user closed the TUI and CLI scope. No visual review by the user is recorded.

- **Revision:** commit `951522ff931b4779e227511cc86dbdd965ede92e`, package version 5.3.3. The version alone does not identify it: npm already has a 5.3.3, built from the legacy code.
- **Tarball:** SHA-256 `0bcd384d6dd8259c69394d27fc4abe6e232c8c88086bbc5e3e79b96a3a546b64` (495,226 bytes, 48 entries), from `pnpm --filter @grasdouble/kitia pack --pack-destination <directory outside the repository>` on the clean commit. Two packs in a row, each with its own build, gave the same hash on one machine (macOS 27.2.1 arm64, Node 26.13.0, pnpm 12.23.0). Another machine or toolchain was not tried. The command behind the hash recorded for `18744bd` was not written down.
- **Build and tests:** the build passed as part of each pack. `KITIA_BROWSER_CHANNEL=chrome pnpm --filter @grasdouble/kitia run test:cutover` passed 78/78, 0 skipped, on the first run, on the same machine with Google Chrome 159.0.8154.113 and fake native clients. The suite packs and installs its own tarball.
- **Validated TUI workflows,** with automated tests and captures compared with the legacy dashboard:
  - **Resources:** Add with keyboard and mouse, for skills and agents in Project and User and instructions in Project; update, rollback to a chosen commit, uninstall and unmanaged removal; update all, which starts at once and skips a skill with a local change or a blocked audit; a local change is only replaced after a question, asked again if the file changes.
  - **Inspection:** full-screen preview and audit, and the revision list.
  - **Catalogs and marketplaces:** Manage Catalog; marketplace registration, refresh and removal; plugin actions, where Cancel is selected first.
  - **Contributions:** standalone and plugin proposals to a local repository, with a file tree, patches, file exclusion, and a personal fork created only after the last question.
  - **Application:** first-run guide, loading and failure screens, self-update through npm and pnpm, and behavior below the minimum size.
- **Accepted differences from legacy:** the [decisions D1 to D25](tui-visual-parity/tracker.md#decisions) are all answered; the [plan](tui-visual-parity/plan.md#decisions-for-the-user) gives the reasons. Five entries stay different by decision: no GH REQUESTS OVERWRITE dialog (D2), no lost wheel steps (D4), a repository without resources is accepted as a catalog (D22), some legacy defects are not copied (D23), and a resource can be installed without a network from the saved copy of its repository (D24). Other decisions keep a detail of an entry that otherwise matches. Accepted earlier: the minimum terminal size is 140 columns × 50 rows; Tag, Status and Sort stay in Add. The `↑` difference accepted earlier in Manage Catalog no longer arises, because a search now selects its first match.
- **Not verified:** real native clients, submission or fork creation on real GitHub, Linux and Windows. See [release verification](release-verification.md).

**Local Web candidate baseline:** Not yet recorded. When resuming, enter the commit SHA and build command/result here.

## Goal and boundary

Align the packaged local Web interface with the accepted TUI behavior, adapting layout and accessibility for browsers. Preserve appropriate browser-specific interactions; do not pursue pixel identity. This work is separate from TUI/CLI closure. The public website and its simulated terminal demo are out of scope.

Do not mark cases complete based only on the preserved observations below. Re-run each applicable scenario against the baselines recorded above, with isolated fixtures and real browser interaction. Record fixture, dimensions, steps, result, and evidence. Fix or explicitly accept each confirmed gap. Check affected CLI callers when shared behavior changes.

## Shared changes that already apply to the local Web

The parity work (`e8d8ed4`, `6d056e6` and `951522f`) changed shared packages, so the local Web already behaves differently from `18744bd`. The code and its automated tests confirm the changes below. None has been checked in a manual browser session: verify each one when resuming. The [CLI contract](../cli-contract.md) and the [feature matrix](../feature-matrix.md) describe the behavior.

| Area | Now in the local Web | Check in the browser |
| --- | --- | --- |
| Secrets in a proposal (D18, D25) | A web address in a file no longer blocks a proposal. A possible secret still does, and so does a password in a URL, whatever the scheme, in the files and in the title and description. Placeholders such as `<password>` do not. | Submit a file with a link; refuse `https://user:password@host` in a file, in the title and in the description. |
| Title and description | The default description is no longer empty, and the default title of an update is `fix(...)`. The title is one line of at most 256 characters, the description at most 65,536. | Read the defaults for an addition and an update; try an invalid title. |
| Personal fork (D21) | Without write access, the review finds the fork of the account or announces `fork will be created`. **Submit pull request** creates it; **Preview only** does not. | Both buttons, with and without an existing fork. |
| Account and commit | Contributions always go to github.com. Git pushes with the login of `gh` only, not with the user's other credential helpers. The commit has the GitHub name and `noreply` address, without local hooks or signature. | Pushed account and commit author when the local Git identity differs. |
| Retry | The same proposal gets the same branch, so a retry after a failed pull request reuses it. GitHub refusals have readable messages. | Fail the pull request once, then submit again. |
| Plugin proposal (D17) | The marketplace manifest is edited in place and keeps its layout. A new entry has the version of its package; an update changes only a version that the entry already declares. An invalid version, or a directory managed by a client, is refused. | Manifest text in the review, for an addition and an update. |
| Unverified source (D19) | The sentence reads `a full commit SHA and a valid package path`. | Inspect an offer from an external source without a full SHA. |
| Copilot in a project | `.github/copilot/settings.json` declares the marketplace in the format that Copilot reads, and keeps an existing declaration. The confirmation names the file. | Declare two plugins of one marketplace, then read the file. |
| Claude uninstall | The confirmation warns that saved plugin data can be deleted. | Cancel, and check that nothing ran. |
| Marketplaces | Every form of one GitHub source shares a row, also `GitHub: owner/name`; registering it in another client keeps an SSH address (D16). A built-in source can be registered in other clients only when a catalog declares it, and a pinned one cannot. Search also matches the source. | Grouping, search and **Register selected clients** with several clients. |
| Marketplace offers | Add also lists plugins that are installed but no longer offered, without an install action, and names the clients that cannot be read. | See W05. |

## Web and TUI differences to keep

Do not align these without a decision of the user. Only D12 is a decision of the user about such a difference. The others are how the code works today: the parity work left the Web unchanged on purpose, and the user has not been asked about them for the Web.

- **Pinned source (D12):** the Web still reads the pinned source of a catalog plugin before it installs it, and stops if that read fails. The TUI does not. In both, an audit finding does not block a native plugin.
- **Catalog plugin installation:** the Web installs in several clients at once and asks for the installation, then for each registration. The TUI takes one client at a time and asks for the registration first. In both, nothing changes until both are accepted.
- **Update all:** the Web shows one review of every file first; the TUI starts at once.
- **Installed revision:** the Web lists the commits beside the source and goes through **Install this revision**; the TUI goes from the commit list to the update confirmation.
- **Contributions:** the Web has text fields where the TUI lists catalogs, copies and directories. It shows file contents instead of patches, has no control to leave a file out, and sends from **Submit pull request** without another question.
- **Command approval:** the Web asks to type the SHA-256 digest of a command that Claude wants approved; the TUI shows the command to its last page and asks for a confirmation.
- **Search in Add:** the Web filters by the row label; the TUI searches every field and sorts by relevance.
- **Manage Catalog:** the Web shows why a repository is unavailable, and keeps the exported configuration on screen when the clipboard fails. The TUI does neither, to match legacy.

## Preserved browser observations

The observations predate the current baseline, and the shared React code has changed since. None counts as verified on `951522f`. Notes marked **Code at `951522f`** come from reading the source, not from a browser.

Evidence came from a real browser session against the local executable, using separate fixture project/home at 1200 × 850 and 390 × 844 CSS pixels. Observations below preserve the steps and outcomes needed to resume. The captures of Add and its install dialog are in `docs/migrations/web-follow-up-evidence/`; they are not required to execute this follow-up. The private session URL is omitted.

| ID | Observation and follow-up | P1 status |
| --- | --- | --- |
| W01 — Long list and install options | Inventory → Add; select off-screen `skill-40`, filter License to MIT and search for `skill-40`, open Install, resize to 390 × 844, cancel. Search, license, selection and responsive layout were retained; no horizontal overflow (`scrollWidth == innerWidth`). Re-run against the accepted TUI at both widths. | Verified for this case only; not full Web acceptance. |
| W02 — Details and action parity | Browser shows kind/catalog inline, description, Preview/audit and Revisions; Install is row-level. License, install state and pin information were not visible in Details at either width; Search is labeled “Filter catalogs” while filtering resource IDs. **Code at `951522f`:** unchanged in the Web, while Add in the TUI now shows where a resource is installed, its pinned source and the state of a plugin in each client. Review information order and metadata against the accepted TUI. Row-level Install is an existing browser adaptation, not automatically a regression. | Open. |
| W03 — Dialog focus | Preview/audit for pinned `skill-40` showed source tree, numbered source and clean `1/1` audit. For `project-local`, DOM focus stayed on `BODY`; immediate Escape did not close the modal; after Tab and Escape, focus returned to `BODY`, not the invoker. Install Cancel also left focus on `BODY`. **Code at `951522f`:** the shared dialog still does not move, contain or restore focus. The Manage Catalog dialogs are separate and do not handle Escape; the contribution and catalog plugin installation views are not dialogs. Verify focus entry, containment, Escape behavior and focus return for every dialog type using real keyboard input. | Open accessibility gap. |
| W04 — Inventory, catalogs and guide | Inventory defaulted to User; Project switch and Hide unmanaged preserved totals 3/2/0; Manage Catalog showed Fixture, current, 52 resources, 0 installed, Edit/Remove/Refresh; Getting started opened and closed. Registry writes, transfer, clipboard, installed revision replacement and contribution review were not verified. | Reads/toggle/navigation only; remaining workflows unverified. |
| W05 — Native client failures | With isolated home, installed plugins and management views showed Claude empty, Copilot command failures and malformed Oh My Pi marketplace-list output. Add showed zero results without those diagnostics. **Code at `951522f`:** Add now lists each client whose marketplaces or installed plugins cannot be read under **Client / marketplace issues**. Verify that these diagnostics are visible in Add, with no offers and with some. Successful rows/offers and client/scope mutations were not verified in the real browser. | Changed in shared code, not verified in a browser; successful native paths unverified. |
| W06 — Inventory and catalog ordering | Web kept its own inventory order; legacy Web sorted by scope, catalog, kind and ID. Manage Catalog sorted by name and offered no Default option, while legacy Web defaulted to order of addition. **Code at `951522f`:** unchanged; the TUI defaults to order of addition in Manage Catalog. Compare both screens with the accepted TUI, preserving browser-appropriate sort controls where intentional. | Open; re-check against the selected baseline. |
| W07 — Catalog route and indexing | At audit time, `createCatalogManagementRoute` saved catalog definitions without indexing; its only consumer was its test and the live server did not mount it. **Code at `951522f`:** still true. The live Web calls `/api/dashboard` actions instead (`catalogAdd`, `catalogEdit`, `catalogPreset`, `catalogImport`), and those index: an addition, edit or preset is indexed before it is saved, while an imported catalog is saved first and reports a failed index. Verify that production route end to end: add/edit/preset/import must update the index as required, report partial/failure results, and avoid persisting invalid state. | Not verified in the live route. |
| W08 — Native layouts and interactions | Real browser coverage did not verify update-all with available updates, the third-party command approval prompt (a typed digest, see the differences above), or catalog plugin install targets. Exercise each in the packaged local Web interface, with cancellation and no-write checks where relevant. | Not verified. |
| W09 — Native client and pointer coverage | Real native clients and successful marketplace rows/offers, client/scope mutations, and real pointer interactions were not fully verified. Fixture-backed commands are not proof of installed native-client behavior. | Not verified. |
| W10 — Marketplace offer keyboard focus | An offer row showed no visible highlight while receiving `Tab` focus. Verify with real keyboard navigation in a browser and ensure the focused offer has a visible, accessible focus indicator. | Open. **Code at `951522f`:** the stylesheet still has no focus rule, so the row depends on the browser default. |
| W11 — Blocked or refused contribution | Code only. A review blocked by a possible secret answers `Contribution review contains blocked findings` without naming the file: the server drops the findings. The user cannot leave the file out either. A refused submission shows only its code, such as `Not submitted: secret-message`, and drops the sentence that explains it. | New; not verified in a browser. |
| W12 — Offer preview after Cancel install | Code only. In marketplace Add, **Cancel install** replaces the options by **Install plugin** and **Preview / audit**. That preview calls `previewOffer`, which the Web does not provide, so it can only show `Inspection failed`. **Inspect** in the install options uses another path. | New; not verified in a browser. |
| W13 — Manage Catalog removal and failures | Code only. **Remove** removes the catalog, its index and its local clone at once, without the confirmation of the TUI. A failed removal or refresh is not shown. A failed preset addition, export or import sets an error that only the add and edit form shows; export and import also stay on their loading text, without a Close button. | New; not verified in a browser. |
| W14 — Native action result | Code only. The result of a plugin action is shown as raw JSON. The TUI tells it in words. | New; not verified in a browser. |

W11 to W14 come from reading the code at `951522f`. W12 to W14 already behaved this way at `18744bd`, and so did W11 for a blocked review. A refused submission already showed only its code there, such as `stale-review`; the parity work added the `secret-message` and `invalid-message` codes, and the sentence that the Web drops.

## Deferred acceptance work

1. Fill in the local Web baseline at the top of this document, including revision and build evidence.
2. Re-run W01–W14 where applicable in the current local Web interface, and every row of [the shared changes](#shared-changes-that-already-apply-to-the-local-web). Record browser dimensions and interaction method; distinguish runtime evidence from source-only findings.
3. Exercise registry import/export and clipboard failure, installed revision replacement, contribution review, successful native installed/offer rows and client/scope mutations, and focus containment/return across dialog types.
4. Check applicability across skills, agents, instructions and native plugin cases. Update all applicable implementation paths and regression coverage; document intentional Web-specific adaptations.
5. For each confirmed gap, record a reproducible functional RED and the same scenario GREEN, plus directly affected caller checks. Do not treat fixture client commands as proof of real native-client behavior.
6. Update the capability inventory and release notes for any user-facing changes. Run relevant package checks after the final correction. Include browser-based installed-artifact verification.

## Distribution acceptance

The prior tarball evidence established that CLI, TUI and local Web entry points launch outside the workspace. No manual acceptance run of the local Web from an installed artifact is recorded. `test:cutover` drives the installed Web in headless Chrome, with fake clients: inventory, installation, catalogs, contributions, native plugins and self-update, already at `18744bd`, and a fork since the parity work. That is regression coverage, not the recorded acceptance check below. Before local Web acceptance, pack the published Kitia package, install outside the workspace, launch the packaged `web --no-open` entry point, then perform and record one critical browser interaction plus applicable W01–W14 checks, including keyboard focus visibility where applicable to the installed artifact. Record package filename/version, exact commands, isolated install location, browser dimensions, fixture, interaction and outcome. This check is in addition to the full Web scenarios above.

Close this follow-up only after each applicable required case is verified fixed or explicitly accepted, all relevant checks pass after the last edit, and installed-artifact Web verification is recorded. Until then, local Web acceptance and any release gate requiring it remain pending.
