# Release notes

- Before creating a changeset, check whether this branch already contains one for the current work. If it does, update that file; create a new changeset only when none exists. Keep iterations on the same work in one changeset, not one changeset per iteration.
- Never edit `CHANGELOG.md` manually. For every package change that should appear in release notes, add or update a `.changeset/<name>.md` file with the correct package and semver bump. Changesets generates the changelog during versioning.
- For every feature, verify its applicability to the CLI, TUI, and local web interface. Implement it in every applicable interface and document any intentional interface-specific exception.
- Maintain [the feature matrix](docs/feature-matrix.md) in the same change whenever a user-facing capability is added, changed, or removed. Check all three interfaces, record partial or missing support, and explain intentional exceptions, including scope or artifact-kind limits.
- For any change that can affect catalog artifact behavior, verify its applicability across all applicable combinations of skills, agents, and instructions; update all applicable code paths and regression tests, and document any intentional type-specific exception.

## Remote repository

- Never push anything to a remote: no `git push` in any form (branches, tags, commits, deletions, force pushes), and no other tool, script, subagent, or remote API call that creates or changes remote refs or content, including opening or updating pull requests.
- This applies to the director session and every worker; include it in worker briefs.
- Publishing is done by the user only.

## Safe tests and probes

- Never run `screen`, or anything else that resets the environment, such as `login` or `su`, for a test or a probe. On macOS, `screen` set `HOME` back to the real home, and a probe then deleted real files of the user.
- Run the dashboard, and any other interactive probe, only with a temporary home and fake native clients (`claude`, `copilot`, `omp`), and with `gh` and `npm install --global` faked or shadowed as well (`gh` can open a public PR or fork; the dashboard's new-version offer runs `npm install --global`, which would update Kitia on the user's machine). The temporary home contains neither. Before it starts, check from inside the child process that `os.homedir()` is that temporary home, and stop if it is not. Never read, write, or delete in the real home.
- This applies to the director session and every worker; include it in worker briefs.

## New package architecture

For work in `packages/*`, follow [development rules](docs/development-rules.md), [change-safety rules](docs/change-safety.md), and [AI agent rules](docs/ai-agent-rules.md).

Both migrations to this architecture are closed. Their plans and trackers are archived under `docs/migrations/_archives_/` as a historical record: do not update them. Open work is in `docs/migrations/`: [local Web as the terminal dashboard](docs/migrations/web-terminal/tracker.md) and [release verification](docs/migrations/release-verification.md).

The published package is built from `packages/`. Treat implementation code in `web/` as read-only. The workspace and format configuration for `packages/*` is in place; change it, package metadata, build wiring, or dispatch entry points only in a task explicitly scoped to that change. The legacy application is gone from the tree: see [ADR 0002](docs/adr/0002-remove-legacy-application.md).

## Interface boundaries

- `packages/cli/`, `packages/tui/`, and `packages/web/` MUST NOT depend on one another, including through type-only imports, dynamic imports, or re-exports.
- Put shared domain rules in `packages/domain/`, shared use cases in `packages/application/`, and shared formatting or rendering helpers in `packages/react-ui/`. These layers MUST NOT import interface code. Keep code used by only one interface in that interface.
- Compose and dispatch interfaces at the package entry point (`packages/kitia/src/package-entry.mjs`), not from inside another interface. This includes routing `kitia dashboard` to the TUI and `kitia web` to the local Web interface.

## Formatting

- After editing files, run `pnpm exec oxfmt <file>...` before handing off or committing. Pass only the files you modified that are covered by the repository's `format` script; do not run the workspace-wide formatter.

## Dashboard colors

- Source dashboard colors from `packages/tui/src/dashboard/theme.js`; screens and components MUST use theme tokens instead of defining color literals locally.
- Add or change semantic color roles in `DASHBOARD_THEME.semantic`, preserving their meaning; keep any renderer-specific ANSI mappings in `DASHBOARD_THEME` too, and title-gradient stops in its `titleGradientStops`.
- Selected rows MUST use the theme's selected color, overriding the row's semantic or fallback color.
