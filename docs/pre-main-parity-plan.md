# Pre-main parity recovery plan

**Status:** Approved scope; audit not started.  
**Integration branch:** `refactor-code-with-rules`.  
**Execution:** [Parity tracker](pre-main-parity-tracker.md). The completed [I0–I9 migration tracker](refactor-code-with-rules-tracker.md) remains historical evidence, not proof of experience parity.

## Acceptance references

- **TUI:** the read-only legacy dashboard is the experience reference. Compare screen names and labels, information order, filter options and defaults, action placement, focus, navigation, and the state restored on return. Retain mouse interactions supported by the legacy TUI on compatible terminals, including clicking, selection, scrolling, filters, and dialogs. Text entry stays on the keyboard. Intentional differences require explicit approval; do not copy legacy implementation.
- **Local Web:** use the agreed TUI workflows as the reference for information, filters, actions, and outcomes, adapting layout and accessibility to the browser. Do not assume the reported TUI defects also exist on the Web.
- **CLI:** compare the new CLI with the [documented contract](cli-contract.md), including intentional differences from legacy. Check commands, options, defaults, help, exit status, stdout/stderr, and machine-readable output as applicable.
- The public website and its demo are out of scope. The [feature matrix](feature-matrix.md) is the capability inventory; a `Yes` is not evidence that a workflow has passed this audit.

## Audit and correction in development

Use workspace builds, not installed tarballs, for the comparative audit, correction loops, and targeted regression tests. Build the reference with `pnpm --filter @grasdouble/kitia-legacy build` and run `node app/dist/kitia.js dashboard`. Build the candidate with `pnpm --filter @grasdouble/kitia build` and run `node packages/kitia/dist/kitia.js dashboard`, `node packages/kitia/dist/kitia.js web`, or the CLI command under test from an isolated fixture directory (use absolute entry paths from there). Root `pnpm dev` runs the public site, not the local Web being audited.

Pin and record both build revisions. Use equivalent but independent fixtures and isolated homes/configuration so actions in one run cannot change the other's baseline. Cover applicable kinds, scopes, and native clients listed in the matrix. Begin with Add and a catalog larger than one viewport. Test keyboard and mouse independently: navigate beyond the first viewport, operate filters, select a resource, open and cancel a dialog, then verify the selection and filters are preserved. Compare compact and larger terminals and resize during the workflow. Extend the audit to all remaining in-scope screens and workflows, capturing comparative screenshots for visual discrepancies. Audit Web and CLI after the initial TUI comparison. A case not exercised is **Not verified**, not a pass.

Record reproducible discrepancies before changing product code: fixture, dimensions, input method, steps, expected reference behavior, actual behavior, impact, and proof. Prioritize blocked or unsafe workflows before cosmetic differences. Group corrections by workflow and follow [change safety](change-safety.md): a functional RED followed by the same scenario GREEN, plus directly affected checks. Update the feature matrix for changed capabilities or accepted interface-specific exceptions and use the repository Changeset policy. Keep architecture, complexity and coverage guardrails unchanged.

## Minimum TUI size

Treat **80 columns × 24 rows** as the first candidate, not a supported minimum until the audit establishes it. Choose one global minimum from observed results for essential screens and dialogs, independent of responsive breakpoints. At or above it, compact layout can reflow or scroll but must keep essential information and actions reachable. Below either axis, show a dedicated **Terminal too small** screen with current and required dimensions and a quit hint when space permits. When available space is extremely limited, prioritize the warning. Suppress inputs to the hidden screen and discard them; on resize back, restore the screen, filters, selection and any open dialog without replaying input. Test starting below the minimum, each axis just below and at the boundary, and shrinking and restoring an active workflow, including attempts at hidden keyboard and pointer actions. Document the confirmed dimensions.

## Iterations and merge gate

Use the [Orca iteration rules](ai-agent-rules.md#orca-iteration-isolation): one child worktree at a time, created from the current integration branch, with Advisor verified in `omp` and recorded in the tracker before the brief; integrate the iteration before starting the next. The audit is a separate iteration with no product fixes. Use its evidence to assign any additional correction iterations before final acceptance.

Before opening a PR to `main`, review comparative visual evidence and verify that every required case has been exercised and every observed gap has been verified fixed or explicitly accepted. Run a **short** distribution check with `pnpm --filter @grasdouble/kitia pack`: install the tarball in isolation outside the workspace and run the installed CLI, TUI and local Web entry points, including compact Add with an off-screen resource and a critical local Web interaction. Check that the installed artifact does not depend on workspace files. Do not replay the full development audit from the tarball; use an earlier installed-artifact test only when a defect is packaging-specific. Record the commands and results. Do not open, merge, or publish as part of drafting this plan.
