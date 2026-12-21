# Release notes

- Before creating a changeset, check whether this branch already contains one for the current work. If it does, update that file; create a new changeset only when none exists. Keep iterations on the same work in one changeset, not one changeset per iteration.
- Never edit `CHANGELOG.md` manually. For every package change that should appear in release notes, add or update a `.changeset/<name>.md` file with the correct package and semver bump. Changesets generates the changelog during versioning.
- For every feature, verify its applicability to the CLI, TUI, and local web interface. Implement it in every applicable interface and document any intentional interface-specific exception.
- Maintain [the feature matrix](docs/feature-matrix.md) in the same change whenever a user-facing capability is added, changed, or removed. Check all three interfaces, record partial or missing support, and explain intentional exceptions, including scope or artifact-kind limits.
- For any change that can affect catalog artifact behavior, verify its applicability across all applicable combinations of skills, agents, and instructions; update all applicable code paths and regression tests, and document any intentional type-specific exception.

## New package architecture

For work in `packages/*`, follow [development rules](docs/development-rules.md), [change-safety rules](docs/change-safety.md), and [AI agent rules](docs/ai-agent-rules.md). Keep the [migration plan](docs/refactor-code-with-rules-plan.md) and [iteration tracker](docs/refactor-code-with-rules-tracker.md) current.

During construction, treat implementation code in `app/` and `web/` as read-only. The first infrastructure iteration may update root workspace/format configuration; only an explicitly scoped final cutover may change package metadata, build wiring, or dispatch entry points. Do not delete legacy implementation files.

Run every migration iteration in an Orca-managed child worktree based on `refactor-code-with-rules`, with only one active iteration worktree at a time. Advisor is session-scoped in `omp`: start it without the iteration brief, run `/advisor on` then `/advisor status`, and send the brief only after status confirms it is enabled. Alternatively, set `advisor.enabled: true` for new sessions in `~/.omp/agent/config.yml`, but still verify status before every brief. Record the worktree path, `omp` session, and verified status in the migration tracker. If status does not confirm Advisor is enabled, do not send the brief and report the blocker. Follow [the official Advisor instructions](https://omp.sh/docs/advisor).

## Interface boundaries

- `app/src/cli/`, `app/src/tui/`, and `app/src/web/` MUST NOT depend on one another, including through type-only imports, dynamic imports, or re-exports.
- Put shared domain rules in `app/src/core/`, shared use cases in `app/src/application/`, and shared formatting or rendering helpers in `app/src/presentation/`. These layers MUST NOT import interface code. Keep code used by only one interface in that interface.
- Compose and dispatch interfaces at the package entry point (`app/src/kitia.ts`), not from inside another interface. This includes routing `kitia dashboard` to the TUI and `kitia web` to the local Web interface.

## Formatting

- After editing files, run `pnpm exec oxfmt <file>...` before handing off or committing. Pass only the files you modified that are covered by the repository's `format` script; do not run the workspace-wide formatter.

## Dashboard colors

- Source dashboard colors from `app/src/tui/colors.ts`; screens and components MUST use theme tokens instead of defining color literals locally.
- Add or change semantic color roles in `DASHBOARD_THEME.semantic`, preserving their meaning; keep renderer-specific ANSI mappings in `terminalAnsi` and title-gradient stops in `titleGradientStops`.
- Selected rows MUST use the theme's selected color, overriding the row's semantic or fallback color.
