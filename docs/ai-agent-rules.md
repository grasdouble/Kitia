# AI Agent Rules for Architecture Iterations

These rules apply to every agent task in the `refactor-code-with-rules` migration. Read `AGENTS.md`, [development rules](development-rules.md), [change-safety rules](change-safety.md), the [migration plan](refactor-code-with-rules-plan.md), and the [tracker](refactor-code-with-rules-tracker.md) before changing code.

## Task contract

Every assigned iteration must state:

- the package and capability being changed;
- allowed source paths and directly related test paths;
- the target behavior and applicable interfaces;
- package and legacy dependency boundaries;
- acceptance scenarios and edge cases;
- scoped verification commands;
- the functional assertion and command expected to produce RED;
- dependencies on previous tracker iterations.

Do not silently expand the task. If another package, interface, rule, threshold, exclusion, or unrelated production file must change, stop and request an explicit scope update before editing it. Directly related tests and callers are in scope when required to preserve the agreed behavior.

## Iteration workflow

Run each remaining migration iteration (P2 to P4) in vibe mode: a director session drives persistent worker sessions, all in the current worktree on branch `refactor-code-with-rules-pro`. Do not create Orca child worktrees or intermediate iteration branches, and do not merge branches between iterations. Run iterations sequentially, one at a time. Each iteration records its starting SHA and acceptance evidence in the iteration tracker.

Advisor applies to the implementation worker, not the director session. Product code and tests are written only by the `good` vibe worker (the `task` agent), which must be advised: the omp setting `task.agentAdvisor` has `task` set to `on`, enabled via the `/agents` hub (task, advisor on). Before spawning the implementation worker of an iteration, the director confirms `cfg://task/agentAdvisor` reports `on` for `task`; if not, it does not send the implementation brief and reports the blocker. After spawning the implementation worker and before accepting any of its edits, the director confirms it has a live advisor: an `__advisor*.jsonl` transcript under the worker's directory in the director session's artifacts, with at least one review turn (Agent Hub lists it under the worker). If it is missing, the director does not accept the edits and reports the blocker; the fix is `advisor.enabled: true` plus `task.agentAdvisor` `task: on` then the check is redone. The director session may run with Advisor enabled. `fast` workers are limited to read-only reconnaissance, running checks, and process documentation. Record the starting SHA, the verified `task.agentAdvisor` value, the runtime advisor confirmation, and the implementation worker session name in the iteration tracker. See the [official omp Advisor documentation](https://omp.sh/docs/advisor).

## Legacy is a read-only reference

During package construction, do not modify implementation files in `app/` or the public website in `web/`, and do not import or re-export their source from `packages/*`. This includes relative and aliased imports, type-only imports, dynamic imports, and re-exports. Read `app/` code/tests only to discover CLI, TUI, and packaged local-Web behavior; the public website is outside migration scope and is not a behavior reference.

Keep the Node/browser boundary explicit: shared Node I/O belongs in `node-adapters`, and the CLI, TUI, and Web server composition roots assemble those adapters. `domain`, `application`, `react-ui`, and `web/client` may not import `node-adapters` or Node built-ins. Web server and browser client tests must be checked as separate module graphs. CI fixtures must prove these forbidden imports fail for ordinary, type-only, dynamic, and re-export forms.

Do not solve a task by copying a legacy module into a new package. Extract the target behavior as an explicit scenario, write the test first, and implement it using the agreed package and capability boundaries. Duplication reports are review signals; they do not replace behavioral reasoning.

Only an explicitly assigned final cutover task may change legacy package metadata, build wiring, or dispatch entry points. It must leave the legacy implementation files intact and meet packed-artifact acceptance criteria.

## TDD and verification

For behavior changes, follow RED/GREEN and record both in the tracker:

- **RED:** exact scoped command plus the functional assertion that fails before implementation.
- **GREEN:** the same command and scenario passing after implementation.
- Then run relevant caller tests and the package gates required by the task.

Compilation, import resolution, setup, or test discovery failures do not count as RED. If behavioral TDD is not applicable, record the reason and the verification used. Do not report a check as passing unless it was run after the last edit.

Do not change architecture checks, complexity limits, coverage thresholds, exclusions, or their contract tests in the same task as ordinary feature work. Such a change requires an explicit task, a written rationale, failing and passing guardrail tests, and an independent review. Guardrail tests must prove rejection of forbidden normal imports, type-only imports, dynamic imports, and re-exports, including imports from `node-adapters` into `react-ui` or `web/client` and Node built-ins into the browser client.

## Reviewable structure

Keep code organized by capability within the package boundary. Keep domain rules, application use cases and port contracts, shared Node adapters, and renderer-specific adapters in their respective packages, close to the capability they implement. Reuse one Node adapter implementation per shared port instead of reimplementing the same I/O in CLI, TUI, and the Web server. Avoid catch-all `utils/` modules, broad barrels, oversized multi-capability modules, and one-package-per-widget splits.

Keep new functions within the agreed complexity and nesting limits. Do not split code mechanically to satisfy a line count; explain responsibility boundaries in the diff when moving code across files or directories. A duplication detector finding requires a reasoned review, not automatic acceptance or automatic rejection.

## Completion report

For each iteration, update the tracker with the branch, starting SHA, files/packages changed, acceptance scenarios, RED and GREEN evidence, relevant gate results, and any intentional behavior differences. If a gate is blocked or fails, report the exact command and observed result; do not mark the iteration complete.
