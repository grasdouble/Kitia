# AI Agent Rules for `packages/*`

These rules apply to every agent task in `packages/*`. Before changing code, read `AGENTS.md`, [development rules](development-rules.md), [change-safety rules](change-safety.md), and the document that owns the work under `docs/migrations/`, if there is one. Files in `docs/migrations/_archives_/` are a historical record: do not update them and do not use them as current instructions.

## Task contract

Every assigned task must state:

- the package and capability being changed;
- allowed source paths and directly related test paths;
- the target behavior and applicable interfaces;
- package dependency boundaries;
- acceptance scenarios and edge cases;
- scoped verification commands;
- the functional assertion and command expected to produce RED;
- the [rules for safe tests and probes](../AGENTS.md#safe-tests-and-probes), for any task that runs the dashboard or another interactive program;
- dependencies on earlier tasks or iterations.

Do not silently expand the task. If another package, interface, rule, threshold, exclusion, or unrelated production file must change, stop and request an explicit scope update before editing it. Directly related tests and callers are in scope when required to preserve the agreed behavior.

## Iteration workflow

When work is split into iterations, run them sequentially, one at a time, and record each one before starting the next. For each iteration, record its starting SHA, the implementation worker session name, and acceptance evidence in the document that owns the work under `docs/migrations/`. When no document owns the work, put them in the final report.

## The website is read-only, and legacy is only a reference

Do not modify implementation files of the public website in `web/`, and do not import or re-export its source from `packages/*`. This includes relative and aliased imports, type-only imports, dynamic imports, and re-exports. The website is out of scope for `packages/*` work and is not a behavior reference. The legacy application was [removed](adr/0002-remove-legacy-application.md): read it at the local Git tag `legacy-app-final`, only to discover past CLI, TUI, and packaged local-Web behavior, and do not restore it in the tree.

Keep the Node/browser boundary explicit: shared Node I/O belongs in `node-adapters`, and the CLI, TUI, and Web server composition roots assemble those adapters. `domain`, `application`, `react-ui`, and `web/client` may not import `node-adapters` or Node built-ins. Web server and browser client tests must be checked as separate module graphs. CI fixtures must prove these forbidden imports fail for ordinary, type-only, dynamic, and re-export forms.

Do not solve a task by copying a legacy module into a new package. Extract the target behavior as an explicit scenario, write the test first, and implement it using the agreed package and capability boundaries. Duplication reports are review signals; they do not replace behavioral reasoning.

Only a task explicitly scoped to that change may touch package metadata, build wiring, or dispatch entry points. It must meet packed-artifact acceptance criteria.

## TDD and verification

For behavior changes, follow RED/GREEN and record both in the document that owns the work under `docs/migrations/`, or in the final report when there is none:

- **RED:** exact scoped command plus the functional assertion that fails before implementation.
- **GREEN:** the same command and scenario passing after implementation.
- Then run relevant caller tests and the package gates required by the task.

Compilation, import resolution, setup, or test discovery failures do not count as RED. If behavioral TDD is not applicable, record the reason and the verification used. Do not report a check as passing unless it was run after the last edit.

Do not change architecture checks, complexity limits, coverage thresholds, exclusions, or their contract tests in the same task as ordinary feature work. Such a change requires an explicit task, a written rationale, failing and passing guardrail tests, and an independent review. Guardrail tests must prove rejection of forbidden normal imports, type-only imports, dynamic imports, and re-exports, including imports from `node-adapters` into `react-ui` or `web/client` and Node built-ins into the browser client.

## Reviewable structure

Keep code organized by capability within the package boundary. Keep domain rules, application use cases and port contracts, shared Node adapters, and renderer-specific adapters in their respective packages, close to the capability they implement. Reuse one Node adapter implementation per shared port instead of reimplementing the same I/O in CLI, TUI, and the Web server. Avoid catch-all `utils/` modules, broad barrels, oversized multi-capability modules, and one-package-per-widget splits.

Keep new functions within the agreed complexity and nesting limits. Do not split code mechanically to satisfy a line count; explain responsibility boundaries in the diff when moving code across files or directories. A duplication detector finding requires a reasoned review, not automatic acceptance or automatic rejection.

## Completion report

For each task or iteration, record the branch, starting SHA, files/packages changed, acceptance scenarios, RED and GREEN evidence, relevant gate results, and any intentional behavior differences. Record them in the document that owns the work under `docs/migrations/`, or in the final report when there is none. If a gate is blocked or fails, report the exact command and observed result; do not mark the work complete.
