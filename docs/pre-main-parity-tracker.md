# Pre-main parity recovery tracker

**Status:** Not started. The existing I0–I9 tracker records migration delivery; this tracker records experience parity and readiness to open the PR to `main`.  
**Source of truth:** [Recovery plan](pre-main-parity-plan.md), [feature matrix](feature-matrix.md), and [CLI contract](cli-contract.md).

## Iterations

Iteration statuses: `Not started`, `In progress`, `Blocked`, `Done`. Before sending a brief, record the actual child worktree path, starting integration SHA, `omp` session ID and verified `/advisor status`. One Orca child worktree at a time; merge each iteration into `refactor-code-with-rules` before starting the next.

| ID | Branch | Status | Worktree / base / session / Advisor | Acceptance |
| --- | --- | --- | --- | --- |
| P1 | `refactor-code-with-rules-parity-01-audit` | Not started | Record before brief | Audit the three interfaces in development; start with TUI Add, long results, compact sizes, resize and mouse. Record exact differences, comparative captures, and candidate minimum evidence. No product changes. |
| P2 | `refactor-code-with-rules-parity-02-tui` | Not started | Record before brief | Address TUI blockers, pointer/keyboard gaps, size handling and UI differences from the audit. Record the confirmed minimum and run its boundary cases. |
| P3 | `refactor-code-with-rules-parity-03-interfaces` | Not started | Record before brief | Address remaining audited parity issues in the TUI, local Web or CLI as applicable without duplicating shared behavior. If no fixes are needed in an interface, cite the audit evidence. |
| P4 | `refactor-code-with-rules-parity-04-acceptance` | Not started | Record before brief | Review development evidence and approved exceptions; run short installed-artifact acceptance and record the PR readiness decision. |

Split correction work into additional sequential iterations if P1 shows independently reviewable workflows; assign them before P4 and do not defer a known gap to the final smoke check.

## Audit queue

These are audit targets, not verified results. Record scenarios per screen and applicable artifact kind, scope, or native client; expand this queue from the feature matrix rather than treating its summary rows as coverage.

| Target | Reference | Initial scenario | Status |
| --- | --- | --- | --- |
| TUI Add | Legacy TUI | Long list at `80 × 24` (candidate) and a larger size; scroll to an off-screen row, filter, open and cancel actions, and check restored state. Test keyboard and mouse separately. | User-reported rendering gaps; specifics not yet verified |
| TUI resizing | Global size contract in the plan | Test both axes around the confirmed limit, undersized launch, and shrink/restore with an open dialog and blocked background inputs. | Not verified |
| Remaining TUI screens | Legacy TUI | Compare labels, information order, filters, action placement, focus and state restoration; map pointer and keyboard actions, including dialogs and scrolling. | User-reported UI and mouse gaps; specifics not yet verified |
| Local Web | Agreed TUI workflows | Compare displayed information, filters, actions, ordering and outcomes; check keyboard accessibility and browser layout at representative widths. | Not verified |
| CLI | Documented target contract | Compare help, arguments, defaults, diagnostic streams, exit statuses and output shapes. | Not verified |

## Evidence records

For each case or gap, record an ID, interface and screen/command, reference and candidate revisions, fixture (including kind/scope/client), dimensions and input method where applicable, exact command or reproduction steps, expected and observed results, impact, and links to comparative evidence. Map each gap to its correction iteration. Distinguish `Not verified`, `Verified match`, `Open gap`, `Verified fixed`, and `Accepted difference`; an acceptance record names the decision, rationale and who approved it.

For behavioral corrections, record the exact failing functional RED command and assertion, the same scenario passing GREEN, and the final caller and guardrail results. For audit-only work, record observations and why behavioral RED/GREEN does not apply. Keep captures and transcripts free of credentials and personal fixture data.

## PR readiness

- [ ] Required development audit cases have results across TUI, local Web, and CLI; no required case remains `Not verified`.
- [ ] Every observed gap is verified fixed or explicitly accepted; comparative evidence has been reviewed.
- [ ] The supported minimum TUI dimensions and below-minimum behavior have passed the resize and input cases.
- [ ] Short tarball acceptance passed from an isolated installation: CLI, PTY TUI (including compact Add) and browser local Web.
- [ ] Relevant gates passed; the matrix and release notes reflect the verified contract. Only then is the branch ready for a PR to `main`.
