# Remove the legacy application

[ADR 0001](0001-parallel-package-architecture.md) kept the legacy source in `app/` as a read-only reference, also after cutover. On 2026-12-29 the user approved its removal. The published package is built from `packages/`, the public website no longer depends on `app/`, and the [differences between the two terminal dashboards](../migrations/tui-visual-parity/tracker.md) are fixed or accepted. Keeping a second implementation only cost installs, tests, and rules.

## Recovery

The annotated Git tag `legacy-app-final` marks commit `ad55d82`, the last one that has `app/`. The tag was created locally; until the user pushes it, use the commit.

```sh
# Read one file
git show legacy-app-final:app/src/kitia.ts
# Build and run it outside this worktree
git worktree add ../kitia-legacy legacy-app-final
```

Do not restore `app/` in the tree. The architecture check still refuses any import of it from `packages/*`.

## Considered options

- Keep `app/` as a reference: rejected because the tests of `packages/*` now describe the behavior to keep, and Git has its source.
- Move it to another directory or package: rejected because it would keep the same cost.

## Consequences

- The release history stays in `packages/kitia/CHANGELOG.md`, which was identical to `app/CHANGELOG.md`.
- Kitia 5.3.3, already published, links its update notice to `app/CHANGELOG.md` on `main`. That page is missing once this change is on `main`; the update itself is not affected.
- Tests of code that no longer exists are gone. Before the removal, behavior that only legacy tests covered got tests in `packages/*`: audit rules, custom license expressions, source highlighting, the published lock schema, a failed collection rollback, a case-only catalog rename, and an unavailable version check.
