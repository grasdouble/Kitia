# Release verification

**Status:** Not done.

| Section | Status |
| --- | --- |
| [Native clients](#native-clients) | Not done |
| [Live contribution](#live-contribution) | Not done |
| [Other platforms](#other-platforms) | Not done |
| [Known gaps in automated coverage](#known-gaps-in-automated-coverage) | Not done |
| [Pending decisions](#pending-decisions) | Not done |

The first three need something the automated tests do not have: a real client, a real remote repository, or another operating system. The fourth lists missing or unreliable tests, and the last one the differences from Kitia 5.3.3 that the user still has to accept or refuse. Each section keeps its own status and results. The document is done only when all five are.

## Native clients

**Status:** Not done. No run with a real native client is recorded here.

Before a release, run Kitia against the real Claude Code, GitHub Copilot CLI, and Oh My Pi, with at least one install and one uninstall per client, in a disposable profile.

### Why it matters

Every automated test uses fake clients. They show which commands Kitia sends, not that a real client accepts them. Until 2026-12-27, Kitia ran `claude install <id>` instead of `claude plugin install <id>`; outside `plugin`, `install` acts on Claude Code itself. Update, enable, disable, and uninstall lacked `plugin` too, and so did the same operations for Copilot and Oh My Pi. Permissive fakes accepted the wrong commands, so the tests passed.

### Not covered by the installed-package tests, even with fakes

- **Claude Code:** plugin update, enable, disable and digest approval; a version whose help lacks `--json` or `--scope`; a marketplace change that Claude refuses.
- **GitHub Copilot CLI and Oh My Pi:** marketplace add, update and remove; registration consent; removal warnings.
- **Any client:** a command that reaches the 45-second timeout.

Package tests with fakes cover most of these cases, but not from the installed package. Give them priority here.

### Rules

- Never use a real profile. Use a disposable system account, virtual machine, or container, or a temporary home directory with its own `KITIA_CONFIG_DIR`.
- Use a disposable Git project for Project and Local scopes, and a disposable marketplace such as [AI-Kit-Test](https://github.com/grasdouble/AI-Kit-Test).
- Before the first change, run the client's own `plugin list` and `plugin marketplace list` in that environment. If they show anything from a real profile, stop: the environment is not isolated.
- Test the packed Kitia package, installed outside the workspace.
- After each operation, check the result with the client itself, not only with Kitia's message.

### Operations to run

Scopes come from the [CLI contract](../cli-contract.md#native-plugin-packages). The commands are `kitia plugin <operation>` and `kitia plugin marketplace <operation>`, with `--client`. They ask for confirmation, so run them in a terminal.

| Operation | Claude Code | GitHub Copilot CLI | Oh My Pi |
| --- | --- | --- | --- |
| Marketplace add | User registration; no scope to choose | No scope | No scope |
| Marketplace refresh (`marketplace update`) | No scope | No scope | No scope |
| Install | `user`, `project`, `local` | `user`; `project` declares the plugin in `.github/copilot/settings.json` and must not start a global install | `user`, `project` |
| Update | `user`, `project`, `local`; `managed` if an environment provides one | Shared installation; no scope | `user`, `project` (native `upgrade`) |
| Disable, then enable | `user`, `project`, `local` | Shared installation; no scope | `user`, `project` |
| Uninstall | `user`, `project`, `local` | Shared installation; no scope. Remove a `project` declaration by editing the settings file | `user`, `project` |
| Marketplace remove | User registration only | No scope; a built-in marketplace must be refused | No scope |

Also run these cases:

- **Claude digest approval:** install or update a plugin for which Claude asks to approve a command. Decline once and check that Kitia does not approve it. Then approve and check that Claude accepts the digest Kitia sends. If no available plugin triggers the request, record the case as not verified.
- **First-time registration:** for each client, at `user` scope, install a catalog plugin whose marketplace is not registered. Cancel at each of the two confirmations and check that nothing changed, then accept both.
- **Copilot project activation:** start a new Copilot session in the project and check that the plugin is active.
- **Copilot behind an asdf shim:** worth checking on a machine where an asdf shim without a version comes before a second Copilot on `PATH`. Kitia should use the second one and run each command once. Only script fakes have tested this.
- **Marketplace removal with a plugin installed:** Claude can uninstall the plugin and delete its data, Copilot can refuse, and Oh My Pi keeps the plugin. Check that Kitia's warning matches what happens.

### What to record

Add one entry per client to this file, with:

- the date, operating system, client version, and Kitia version or commit;
- how the profile was isolated, and the check that it was empty;
- the interface used (CLI or dashboard), the plugin, and the marketplace;
- for each operation and scope: the exact command, exit code, and state reported by the client afterwards;
- every failure or difference from the CLI contract, with the output;
- every operation that was not run, marked as not verified, with the reason.

Change the status only when all three clients have a recorded install and uninstall. List any remaining unverified operation beside the status.

## Live contribution

**Status:** Not done. No submission to a real GitHub repository is recorded here.

Before a release, submit one standalone contribution (`kitia contribute`) and one plugin contribution (`kitia plugin contribute add` or `update`) to a disposable GitHub repository, with an authenticated `gh`.

**Why it matters:** every recorded submission used a local bare repository and a fake `gh`. Authentication, permissions, fork creation, and the pull request itself have not been checked against GitHub.

**Rules:**

- This writes to a remote. Get the user's explicit authorization for the named repository first; without it, stop at `--preview-only`.
- Use a repository created for this check, never a shared catalog or marketplace.

**What to record:** the date, Kitia version or commit, `gh` version, and repository; the exact commands; the pull request URLs; whether each branch contains only the reviewed files, the default branch is unchanged, and the local copy is unchanged; and every failure or operation not run, with the reason.

## Other platforms

**Status:** Not done. No Linux or Windows result for the current code is recorded here.

Before a release, confirm Linux and Windows from CI on the pull request.

**Why it matters:** the recorded runs of the current installed-package journeys (`test:cutover`) were made on macOS only. The terminal journeys are skipped on Windows.

- **Linux:** the Ubuntu job runs the full `test:cutover` suite. It must pass.
- **Windows:** the Windows job runs the package tests, the contract tests, and the package smoke check, but not `test:cutover`. Those checks must pass. They do not cover the installed terminal and browser journeys, so record these as not verified on Windows unless they are run another way.

**What to record:** the pull request, commit, and CI run URL; the result per platform; and every skipped or missing journey.

## Known gaps in automated coverage

**Status:** Not done. Remove a line when it is done, and record the evidence here.

- **Real global update:** in a disposable environment, use a copy of this tree with a package version lower than npm's latest, pack it, and install that tarball globally with npm, then with pnpm. For each, reinstall the tarball before each update, run `kitia self-update` and the dashboard's **Update**, and check the installed version and, for the dashboard, the restart. Do not start from a published 5.3.3 or older: that runs the legacy updater. While npm's latest is still a legacy version, this checks only the new updater and the relaunch; repeat it between two versions of the new package once both are published. Every automated test fakes the update command.
- **Skill with several files from the TUI:** in the same file, extend the "installed Ink installs a … skill from below the first Add rows with the …" journeys with a skill that has companion files, and check every installed file and the lock entry.
- **Ambiguous `--ref` prefix in the CLI:** in `packages/cli/src/command-line/__tests__/error-codes.integration.test.js`, use a prefix that matches two listed revisions and check for `AMBIGUOUS_RESOURCE`, exit 1, and unchanged files. The code is in `packages/cli/src/installations/command.js`.
- **Possibly flaky facet menu test:** run "Add at 140x50 opens a facet menu under its control and applies the clicked option" in `packages/tui/src/catalogs/__tests__/catalog-input.integration.test.js` repeatedly under CPU load. It failed once in a full run. If it fails again, find the cause before changing the test.

## Pending decisions

**Status:** Not done. The user has not decided on any of these.

A review of the business rules compared Kitia 5.3.3 with the new packages. The regressions it found are fixed. What follows is a difference that can be wanted, so the current behaviour was kept and not changed.

| Subject | Kitia 5.3.3 | Current behaviour |
| --- | --- | --- |
| `install --audit --dry-run --json` when the audit finds something | Exit code 1, with an error | Exit code 0, with an `AUDIT_BLOCKED` warning. A CI job that only reads the exit code passes. The installation itself is still refused. |
| Installing an agent or instruction that is already there | An identical file is adopted, with exit code 0, and `install --force` replaces a different one | Refused with `LOCAL_CONFLICT`, exit code 1, also when the file is identical. `install --force` does not exist. A setup script cannot be run twice. |
| Case of the repository in the installation lock | Kept as configured (`Org/Tools`) | Stored in lower case (`org/tools`). Kitia 5.3.3 then reports the resource as removed from its catalog and refuses to change it, which matters to a team that uses both versions. `lock_version` is still 1. |
| License warnings when installing from the CLI | Warns that a resource is proprietary or has no declared license | Says nothing. Only the dashboard warns. |
| `--dry-run` without `--json` | Prints the plan as text | Refused: `--dry-run` requires `--json`. |
| Text such as `API_KEY=your-api-key-goes-here` or `password = process.env.DB_PASSWORD` in a contribution | Accepted: only a quoted value is a possible secret | Blocks the proposal, as an unquoted value is a possible secret too. |
| Limits of a contributed plugin package | 2 MiB per file, 8 MiB in total, 512 entries | 8 MiB per file, 64 MiB in total, 2048 entries |
| `show` and `preview` | Print the source path and the upstream address | Do not print them |
| Scope of a catalog plugin for Claude Code and Oh My Pi, without `--scope` | Refused: a native scope has to be chosen | `user` |
