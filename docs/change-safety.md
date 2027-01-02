# Change Safety Rules

For work in `packages/*`, change safety means preventing functional regressions, including regressions from the legacy behavior these packages replaced. It is distinct from adding new application security features. The security guarantees that the legacy implementation had remain part of the target behavior and must not be weakened.

## Target contract and legacy reference

The target contract is authoritative. The local Web interface shows the TUI itself, so the TUI contract covers its screens. The CLI has its own target contract and can intentionally add, change, or remove commands. Do not copy every existing interface difference into the new design.

The legacy implementation was [removed](adr/0002-remove-legacy-application.md) and can be read at the local Git tag `legacy-app-final`. Use legacy behavior as evidence for scenarios and existing guarantees, not as an implementation dependency or an automatic specification. Record intentional behavior changes and interface-specific exceptions in the relevant scenario and in `docs/feature-matrix.md` when they affect capability availability.

The public website and its simulated terminal demo are out of scope for these rules. “Web” in acceptance criteria means the packaged local Web interface in Kitia, not the root `web/` site.

## Test strategy

Use three complementary test levels:

1. Unit tests for pure domain rules, decisions, and deterministic transformations.
2. Integration tests for application effects and adapters, including filesystem and native-client mutations.
3. Contract tests for user-visible CLI, TUI, and local-Web scenarios.

Test the behavior of the dashboard in the terminal. Test in a real browser what the page adds or could break: access to the session, keys, mouse, colors, size, reload, another page, and the end of the session.

Cover every capability in the current feature matrix that remains in scope: CLI, TUI, and local Web, including applicable artifact types and native plugin workflows. The CLI contract may change, but each change must be a reviewed target decision with tests and release documentation.

## TDD evidence

For behavior changes, use RED/GREEN:

1. Add the functional assertion before implementation.
2. Run the exact scoped test command and record the failing assertion as RED.
3. Implement the smallest change that satisfies the target contract.
4. Run the same command and record the passing assertion as GREEN, then run relevant callers and package gates.

A compile error, missing dependency, test discovery error, or setup failure is not a valid RED. Preserve the command and assertion for both RED and GREEN in the document that owns the work under `docs/migrations/`, or in the final report when there is none. If a change cannot reasonably have a behavioral RED/GREEN test, document why and record an appropriate verification instead.

Tests for CI guardrails are themselves required. For example, an import-boundary checker must have fixtures proving that each forbidden import form is rejected. Fixtures must separately prove that `react-ui` and `web/client` cannot import `node-adapters` or Node built-ins. A task may not weaken a guardrail and use that changed guardrail as the sole proof of its own correctness.

## Coverage gates

Coverage is a per-package CI gate, not a repository-wide average. Measure both lines and branches, and include all production source files in each package denominator, even files that no test imports.

| Package | Line coverage | Branch coverage |
| --- | ---: | ---: |
| `domain` | 90% | 85% |
| `application` | 90% | 85% |
| `node-adapters` | 80% | 70% |
| `react-ui` | 80% | 70% |
| `cli` | 80% | 70% |
| `tui` | 80% | 70% |
| `web` | 80% | 70% |

The root `.c8rc.json` holds the settings that all packages share, including the pattern of the source files. Each `coverage` script holds only its thresholds, without shell quotes, because `cmd.exe` does not read single quotes as quotes. After c8, `scripts/check-coverage-files.mjs` fails the step when no source file was measured: c8 alone passes its thresholds in that case. Before c8, the same script with `--reset` deletes the summary of the previous run, so an old result is never accepted.

Coverage is evidence of exercised code, not proof of correct assertions. Do not add trivial tests solely to raise a percentage; test consumer-visible behavior and meaningful edge cases.

## High-risk regression scenarios

At minimum, preserve a regression scenario for a reviewed local file changing before a retry: the update must refuse to overwrite the new content and the test must assert that the changed content remains on disk. A test that only asserts that a confirmation dialog opens is insufficient.

Exercise the packed artifact outside the workspace before a release. Run the packaged CLI, TUI, and local Web paths and verify the actual behavior; a successful source build alone is insufficient.

## Security scanning scope

CI checks for newly introduced secrets and vulnerabilities. New findings block the change; pre-existing findings in untouched code are recorded separately and are not silently attributed to the new packages. Preserve current security behavior in the new target contract. Any exception to a new finding requires an explicit, reviewed rationale.
