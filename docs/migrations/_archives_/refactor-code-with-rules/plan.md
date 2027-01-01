# Refactor Code with Rules: Migration Plan

**Archived on 2026-12-27.** Historical record; do not update. Iteration instructions below describe how the work was run, not current rules.

**Status:** I0–I9 completed on `refactor-code-with-rules`. I9 passed installed tarball validation and was merged into the integration branch; see the [iteration tracker](tracker.md#i9-packaged-verification). Merging I9 did not publish the package.  
**Baseline:** `main` at `9d1a397` after the requested fast-forward pull.  
**Integration branch:** `refactor-code-with-rules`.

This plan is the migration contract for a new pnpm workspace architecture. The initial package work must not rewrite legacy implementation in `app/` or the public website in `web/`. New production code is built under root `packages/`, then becomes the production implementation after capability and package acceptance. Legacy implementation files remain available as a read-only reference and are not deleted by this migration.

## Scope

The migration covers Kitia CLI, TUI, and the packaged local Web interface. It does not migrate or change the public website or its simulated terminal demo in root `web/`.

The target must cover the in-scope capabilities recorded by the current [feature matrix](../../../feature-matrix.md), including standalone skills, agents, instructions, and native plugin/marketplace flows. The matrix remains the capability inventory; this plan does not freeze existing interface differences as the target contract.

## Target package graph

Initial package directories:

- `packages/domain` — pure domain rules and deterministic decisions.
- `packages/application` — shared use cases and explicit effect/port contracts, without Node built-in dependencies.
- `packages/node-adapters` — one Node implementation per shared application I/O port.
- `packages/react-ui` — shared React source composed over injected renderer primitives; no direct Ink or DOM imports.
- `packages/cli` — CLI commands and presentation adapter.
- `packages/tui` — terminal workflows, screens, and Ink primitives.
- `packages/web` — local Web server/client, routes, and DOM primitives.

Within each package, organize source by capability (`inventory/`, `catalogs/`, `plugins/`, `installations/`, `inspection/`, and related areas). Keep each responsibility local; do not create `utils/` as a catch-all. The TUI and local Web share React component structure, content order, filters, action placement, and target behavior. Web may adapt layout to viewport and accessibility needs. The TUI is the experience reference for Web. The CLI may intentionally evolve its command contract, with each change tested, documented, and versioned. Shared Node adapters implement each application I/O port once; Node composition roots in CLI, TUI, and `web/server` supply them. `web/client` and `react-ui` cannot import Node adapters or Node built-ins.

```mermaid
flowchart TD
  Domain["domain"]
  Application["application"]
  NodeAdapters["node-adapters"]
  ReactUI["react-ui"]
  CLI["cli"]
  TUI["tui and Ink host"]
  WebServer["web/server on Node"]
  WebClient["web/client in browser"]
  Application --> Domain
  NodeAdapters --> Application
  CLI --> Application
  CLI --> NodeAdapters
  TUI --> Application
  TUI --> NodeAdapters
  TUI --> ReactUI
  WebServer --> Application
  WebServer --> NodeAdapters
  WebClient --> ReactUI
```

Caption: permitted package dependency direction; the server and browser client are separate subgraphs.

Only the user-facing Kitia package is published. Private packages must be integrated into its distributable at cutover; the published package must not require private runtime packages from npm.

## Migration principles

1. **Target behavior over copied implementation.** Treat the TUI as the local-Web experience reference and the current CLI contract as evidence, not an immutable contract. Shared behavior is specified by scenarios; intentional changes are explicit.
2. **Legacy isolation.** New package source cannot import or re-export from legacy `app/` or `web/`, including type-only, dynamic, and re-export forms. Legacy can be inspected read-only. The final cutover may change packaging and dispatch wiring only; it must not rewrite or delete legacy implementation files.
3. **Capability-oriented decomposition.** Keep domain rules, application orchestration, and interface adapters in their own packages, grouped by capability inside each package. File size is a warning signal, not the basis for mechanical splitting.
4. **TDD and guardrails.** Behavioral tasks record a functional RED assertion and the same scenario passing GREEN. CI tests the architecture and complexity rules themselves, including negative import fixtures. A guardrail change needs an explicit reason and independent review.
5. **No silent UI drift.** Same capability, screens, information order, filters, action placement, and outcomes between TUI and local Web. Test native terminal and browser interaction separately.
6. **Changeset decision per iteration.** Before closing each iteration, inspect `.changeset/` for an entry already associated with the work and update it rather than creating a duplicate. Add a release Changeset for user-facing changes to the published Kitia package; repository-only changes use an empty no-bump Changeset. Record the decision in the tracker and run `pnpm changeset:format` and `pnpm exec changeset status`.
7. **Package acceptance.** Source/workspace success is not enough: pack Kitia, install the tarball outside the workspace, then exercise CLI, TUI, and local Web.

See [development rules](../../../development-rules.md), [change safety rules](../../../change-safety.md), and [AI agent rules](../../../ai-agent-rules.md) for executable task constraints.

## Iteration sequence

Run one iteration worktree at a time. Create each iteration as an Orca-managed child worktree from `refactor-code-with-rules`, merge its branch back before starting the next worktree, and update the [tracker](tracker.md) with its branch, child worktree path, dependencies, RED/GREEN evidence, and gates.

| Iteration                                               | Outcome                                                                                                                                                                                  | Main acceptance                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Governance and migration baseline                    | Rules, ADR, plan, tracker, and `AGENTS.md` references in place.                                                                                                                          | Documentation links pass; base branch is `refactor-code-with-rules` from the synchronized main baseline.                                                                                                                                                                                                                   |
| 1. Workspace and architecture gates                     | Add `packages/*` to pnpm workspace and root format globs; create package skeleton/build configuration; enforce dependency boundaries, function complexity, coverage, and new-risk scans. | No `app/` or `web/` implementation changes. Negative fixtures prove imports, `import type`, dynamic imports, and re-exports from legacy are rejected, and that `domain`, `application`, `react-ui`, and `web/client` cannot import `node-adapters` or Node built-ins. Coverage denominator includes every production file. |
| 2. Domain, application, and Node adapter foundation     | Establish pure domain rules, application ports, and shared Node adapter implementations organized by capability.                                                                         | Type/build gates and unit/integration tests pass; each shared I/O port has one Node implementation; no interface, browser, or legacy imports into shared packages.                                                                                                                                                         |
| 3. Shared React UI and host primitives                  | Implement the renderer-independent component source with injected Ink and DOM primitives.                                                                                                | The same component state/props render through both hosts; browser and terminal tests cover their own interactions and accessible/terminal semantics.                                                                                                                                                                       |
| 4. Inventory vertical slice                             | Migrate an end-to-end inventory capability through domain, application, CLI, TUI, and local Web.                                                                                         | Same target scenarios and filters; TUI/Web screen and control placement agree; legacy stays untouched.                                                                                                                                                                                                                     |
| 5. Catalogs and native plugins                          | Migrate catalog discovery, preview/history, plugin package/marketplace capabilities, and applicable catalog mutations.                                                                   | Feature-matrix scenarios cover skills, agents, instructions, and native plugin cases across all applicable interfaces, with explicit exceptions.                                                                                                                                                                           |
| 6. Installation and change-safety workflows             | Migrate install/update/remove operations, review/consent, and failure handling.                                                                                                          | An integration scenario proves a post-review file change is not overwritten; all applicable artifact kinds and native plugin scopes are covered.                                                                                                                                                                           |
| 7. Inspection, contribution, and remaining capabilities | Migrate inspection/audit, contribution, diagnostics, collections, and remaining in-scope rows from the feature matrix.                                                                   | No unaccounted capability or intentional difference; all applicable caller and interface tests pass.                                                                                                                                                                                                                       |
| 8. CLI target contract                                  | Finalize intentional command additions, changes, or removals.                                                                                                                            | CLI contract tests, help/output assertions, feature matrix, release notes, and semver changes agree.                                                                                                                                                                                                                       |
| 9. Distribution and cutover                             | Route the published package to the new implementation without deleting legacy source.                                                                                                    | `pnpm pack`; install outside workspace; run packaged CLI/TUI/local-Web journeys; update feature matrix and add the appropriate Changeset.                                                                                                                                                                                  |

The tracker records per-iteration status and evidence. Do not mark an iteration complete because a later package or interface is expected to cover it.

## Acceptance gates

- Per-package line/branch coverage: `domain` 90%/85%, `application` 90%/85%, and `node-adapters`, `react-ui`, `cli`, `tui`, `web` 80%/70%. Include every production source file, even files not imported by tests.
- Per-function cyclomatic complexity at most 8 and nesting depth at most 2 in new production code. No hard file-line cap; review responsibility boundaries.
- New secrets and newly introduced vulnerable dependencies block CI. Pre-existing findings in untouched legacy code are tracked separately.
- TUI/Web parity tests assert screen/section, information order, filter/action placement, outcomes, and capability states, not cross-renderer pixel identity.
- Import-boundary checker negative tests cover ordinary imports, type-only imports, dynamic imports, and re-exports, including bans on `node-adapters` and Node built-ins in `domain`, `application`, `react-ui`, and `web/client`. Any change to checker rules, thresholds, exclusions, or contract tests receives a separate justification and independent review.
- Packed artifact has no unavailable private runtime dependencies and works outside the pnpm workspace.
- Any user-facing capability change updates `docs/feature-matrix.md`; package release changes use Changesets, not manual changelog edits.

## Cutover boundary

`packages/kitia/` owns the only npm product, `@grasdouble/kitia`, including its entry points, bundle, release history, and installed-artifact tests. `app/` becomes the private `@grasdouble/kitia-legacy` reference; its existing implementation, build scripts, and tests are preserved. The public website in `web/` remains outside the migration: the demo still uses the legacy dashboard, and the release page reads the changelog of the published package.
