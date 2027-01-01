# Release verification

**Status:** Not done.

| Section | Status |
| --- | --- |
| [Native clients](#native-clients) | Not done |
| [Live contribution](#live-contribution) | Not done |
| [Other platforms](#other-platforms) | Not done |
| [Known gaps in automated coverage](#known-gaps-in-automated-coverage) | Not done |
| [Decided differences](#decided-differences) | Done |
| [Independent review of the restored rules](#independent-review-of-the-restored-rules) | Done |

The first three need something the automated tests do not have: a real client, a real remote repository, or another operating system. The fourth lists missing or unreliable tests, the fifth the differences from Kitia 5.3.3 that the user decided on, and the last one the defects that a review of the restored rules found. Each section keeps its own status and results. The document is done only when all six are.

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

## Decided differences

**Status:** Done. The user decided on all of them on 2026-12-30.

A review of the business rules compared Kitia 5.3.3 with the new packages and listed the differences that could be wanted. Eight return to 5.3.3, and one stays with exceptions.

| Subject | Decision | Now |
| --- | --- | --- |
| `install --audit --dry-run --json` when the audit finds something | As 5.3.3 | Exit code 1, with an `AUDIT_BLOCKED` error |
| Installing an agent or instruction that is already there | As 5.3.3 | An identical file is adopted, with exit code 0. `install --force` replaces a different one, also of a skill. |
| Case of the repository in the installation lock | As 5.3.3 | Kept as the catalog names it, and compared without its case, so a lock in lower case still works |
| License warnings when installing from the CLI | As 5.3.3 | On standard error, or in the `warnings` of a JSON plan |
| `--dry-run` without `--json` | As 5.3.3 | Prints the plan as text |
| Unquoted text that looks like a secret in a contribution | Not reverted | Still blocks, except an obvious placeholder or a reference to a variable |
| Limits of a contributed plugin package | As 5.3.3 | 2 MiB per file, 8 MiB in total, 512 entries |
| `show` and `preview` | As 5.3.3 | Print the source path and the upstream address |
| Scope of a catalog plugin for Claude Code and Oh My Pi, without `--scope` | As 5.3.3 | Refused, for every plugin action |

Two facts found with the real 5.3.3 build:

- **`install --force`:** 5.3.3 only replaced a different skill. For an agent or an instruction, its error asked for `--force`, and the option then changed nothing. The decision is applied to the three kinds.
- **Teams that use both versions:** 5.3.3 reads the lock and updates and uninstalls its agents and instructions. It still cannot update or uninstall a skill that the new version installed or updated, whatever the case of the repository: it looks for metadata that the GitHub CLI adds to `SKILL.md`, and the new version installs the file as the catalog has it. It reports the skill as locally modified.

## Independent review of the restored rules

**Status:** Done on 2026-12-30, on macOS, from commit `96d5253` and the decisions above.

Each defect has a test that failed first. The commands are `node --test <file>` in the package that is named. `file-safety` is `packages/cli/src/installations/__tests__/file-safety.integration.test.js`.

| Defect | Test | RED, before the fix |
| --- | --- | --- |
| Removing `.agents/skills/SKILL.md` removed every skill | `node-adapters` `unmanaged-removal.test.js` | The file was listed as the skill `SKILL.md` |
| Removing `Review` removed the tracked skill `review` | `node-adapters` `unmanaged-removal.test.js` | `Review` was listed as unmanaged |
| Removal through a linked directory | `node-adapters` `unmanaged-removal.test.js` | Missing expected rejection |
| An update dropped `SKILL.md` and made the inventory invalid | `file-safety` | Exit code 0 instead of 1 |
| An update replaced a file that it could not prove it installed | `file-safety` | Exit code 0 instead of 1 |
| `install --force` recorded a file of the user, which `uninstall` then removed | `file-safety` | The review did not name the file |
| Another link prevented `update` and `uninstall` | `file-safety` | `Unsafe inventory path` |
| File names that are not ASCII | `file-safety` | `Invalid catalog source path` |
| A name that only changes its case or its Unicode form | `file-safety` | `Installation destination already exists` |
| An older copy stayed behind after another one was added | `file-safety` | The copy kept the old text |
| A file that becomes a directory, or the reverse | `file-safety` | `Unsafe installation path` |
| A failed removal said that the rollback was incomplete | `file-safety` | That message instead of the cause |
| `uninstall` failed when an empty directory had to stay | `file-safety` | `EACCES` |
| Identifiers that no inventory can hold | `file-safety`, `domain` `lock.test.js` | Exit code 0; the inventory was accepted |
| A pasted text answered a removal | `tui` `paste.integration.test.js` | The second question was shown |
| A paste that lost a part kept the keyboard | `connection.test.js` in `packages/web` (`@grasdouble/kitia-local-web`), and the installed Web in `package-cutover.test.js` | Escape did not close the dialog |
| The late rest of a paste answered a removal | `tui` `pointer.test.js` and `paste.integration.test.js`, and the installed Web in `package-cutover.test.js` | The second question was shown |
| Adding a copy made an older one look proven: files of the user were removed or replaced | `file-safety` | The review did not name the file |
| An update removed the file that it had just written under another case or Unicode form | `file-safety` | The new file was missing |
| Some of these changes could never be finished, also with `--force` | `file-safety` | `Installation target changed since review` |
| A failed update kept the new name of a directory | `file-safety` | The names were not the ones before |
| A failed update said that the rollback was incomplete when it was not | `file-safety` | That message instead of the cause |
| An operation that failed between two names of one file lost that file | `node-adapters` `rollback.test.js`, which fails at every write in turn | The file was missing |
| `Ref` that becomes `ref/x.md`, or the reverse | `file-safety` | `Unsafe installation path`, or `changed since review` |
| A link into `.git` let a skill install a Git hook | `file-safety` | Exit code 0 instead of 1 |
| A linked registry whose file is missing was replaced | `node-adapters` `registry-changes.integration.test.js` | Missing expected rejection |
| A Google key that ends with a dash | `domain` `contributions.test.js` | Not a secret |
| A default value on the next lines, or far away | `domain` `contributions.test.js` | Not a secret |
| Catalog changes made at the same time were lost, and a linked registry was replaced | `node-adapters` `registry-changes.integration.test.js` | Catalogs missing; no link any more |
| The description of an instruction with a BOM | `node-adapters` `real-repositories.integration.test.js` | `---` |

Six rules had no test that failed without them, and now have one: a linked skill directory, a catalog name that means another repository, a changed executable bit, the last look at the files before the first one is replaced, the hidden and ignored files of an older inventory, and the size of an import before it is read.

The second review found four more, which now have one: only the copies that are written are marked as proven, created directories are removed before a file comes back, an agent of another repository needs `--force`, and a skill of another repository is refused also with `--force`.

Choices made for safety, which the user can still change:

- **A file without a proof:** when the installed revision can no longer be read, an update of a skill from Kitia 5.3.2 or older can ask for `--force` for files that the catalog did ship.
- **A copy without a revision of its own:** next to a copy that has one, it has no proof either, and its files are treated the same way.
- **A link into `.git`:** a client directory that is a link into a `.git` directory is refused, as Git runs the files of some of its directories. Kitia 5.3.3 followed it. A Git directory with another name is not recognized.
- **A linked registry without its file:** a change of the catalogs is refused until the file is back or the link is removed, instead of creating the file.
- **Names of skills:** a skill whose directory is not named with lower-case letters, digits, and dashes is listed, and its installation is refused. Kitia 5.3.3 refused its whole catalog.
- **An adopted file:** an agent or instruction that was already there, identical to the catalog's, belongs to Kitia once it is installed, so `uninstall` removes it, as in 5.3.3.
- **Secrets that are not seen:** a password made only of the words of a placeholder, such as `change-my-real-password`, a value written like the name of a variable between `%`, and a value in a comment after a reference to a variable.
