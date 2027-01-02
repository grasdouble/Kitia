# CLI compatibility contract

This document defines the public command-line contract, independently of the
catalog's resource content and the CLI's internal JavaScript organization.
Report version 1 identifies the JSON wire format and is independent of the
package version.

## CLI contract for the new package

The I9 package includes `inspect` and top-level `--version` and groups command
families in top-level help. It retains the documented command families and
version-1 report envelope, with the compatibility decisions below:

- No arguments still select `dashboard`, and `web --no-open` is retained. Update
  notices remain interactive only.
- `--non-interactive` is removed from every command and is an unknown option. Scripts
  accept a change with `--yes`. Selectors and the dashboard only open when standard
  input and standard output are both terminals.
- `migrate` remains an explicit maintenance command, including dry run and apply;
  it is now listed in top-level help. There are no historical migrations to apply.
- `preview` still inspects pinned catalog source; `versions` still reports catalog
  history. Native marketplace-offer previews stay in the dashboard. Installed
  plugins are inspected through native client inventory, not as arbitrary files.
- `--json` uses the existing command-specific formats. Discovery returns an array
  with standalone source fields in snake case and native plugin fields in their
  existing casing; JSON warnings go to stderr. Standalone `check`, `doctor`, and
  lifecycle dry runs use report v1. The immediate-directory inventory slice does
  not become a second public inventory command; `check` remains the inventory
  command.
- Standalone `versions` prints at most 500 entries with commit identifiers,
  committer dates, and subjects. It reads the pinned Git repository rather than
  calling `gh api`; it may need to fetch a missing checkout or object. It does
  not change the shared history limits or the native plugin history format.
- Standalone skills use the shared reviewed-file lifecycle instead of delegating
  to `gh skill`. Installs use the catalog pin. Ordinary updates use the upstream
  HEAD, including companion-only changes, without refreshing the catalog index.
  Dry runs now report the actual installed, overwritten or removed paths, not
  `delegate_install`/`delegate_update` commands. The v1 schema still applies, but
  automation that matched delegated actions or GitHub CLI errors must migrate.
  The Changeset requests a major bump for that behavioral change at cutover;
  `inspect` and `--version` by themselves are additive.
- Standalone `install`, `update`, and `uninstall` ask for
  [confirmation](#confirmation-and-scripts), which scripts give with `--yes`.
- Standalone `check` reports managed installations only, as the shipped command
  does. Pipe the dashboard, for example `kitia dashboard | cat`, to see unmanaged
  copies in both scopes;
  their presence does not affect the exit status. Catalog refresh saves skill
  trees and destination-specific agent and instruction fingerprints; `check`
  compares those with the installation record without fetching from a remote.
  A different commit with no comparable fingerprint is unknown, not available.
  There is no standalone runtime probe in `check`; native plugin checks remain
  delegated to their client.

The table maps public commands to package capabilities. Without a terminal, the
dashboard prints the inventory of both scopes. Internal handler records are not public
CLI output contracts.

| Shipped CLI commands retained | Private capability modules from I4–I7 |
|---|---|
| `dashboard` (default), `web`, `self-update`, `migrate` | Launchers and package maintenance remain host concerns; no I8 change |
| `check` | `inventory` lists immediate directories in one root; it is not the installed-inventory report. Native inventory uses the application plugin use cases. |
| `list`, `search`, `show` | `catalogs` filters configured catalog indexes, including per-client native offers |
| `preview`, `versions`, including catalog `plugin` variants | `source-inspection` handles pinned preview, audit, and revisions. The combined private helper is not the shipped history limit or output contract. |
| `install`, `update`, `uninstall`, including native variants; `enable plugin`, `disable plugin` | `installations` supplies reviewed standalone lifecycle; `plugins/lifecycle` supplies reviewed native lifecycle. Its consent and result records are not the public lifecycle dry-run report. |
| `catalog list/add/remove/refresh/import/export`, including preset additions | `catalog-management` calls the application registry use cases; edit and freshness helpers do not add public CLI subcommands |
| `plugin list`, `plugin marketplace list/browse/add/update/remove`, `plugin install/update/uninstall/enable/disable` | `plugins` wraps marketplace discovery, browsing and registration operations; the native application also supplies inventory and lifecycle operations |
| `contribute`, `plugin contribute add/update` | `contributions` supplies preview, review and confirmed submission for standalone and native requests |
| `doctor`, `validate` | `diagnostics` supplies diagnostics reports and human rendering; the host owns compatibility with the shipped report envelope and exit codes |
| `collection import/export` | `collections` supplies pinned collection file operations; existing signing and trust options are unchanged |

### Running version and help

`kitia --version` prints just the running package version and a newline to
stdout, exits 0, and does not start a dashboard, load configuration, or contact
the registry. It must appear alone; extra arguments produce a stderr diagnostic,
empty stdout, and exit 1. It has no short form. Top-level
`--help` and `-h` still work without loading configuration and describe the new
commands. The dashboard still displays the current version and check for
new releases in their normal interactive flows.

### Inspecting an installed copy

```sh
kitia inspect skill .agents/skills/review/SKILL.md
kitia inspect agent .claude/agents/review.md --scope user --file .claude/agents/review.md
kitia inspect instruction .github/instructions/review.instructions.md --target ../project
```

`inspect <skill|agent|instruction> <entry-path>` audits the current local bytes
without configuration, catalog access, or writes. It accepts both managed and
unmanaged copies. Unlike the file trees of the dashboard, CLI inspection
requires the exact entry path to identify one copy without an interactive
selector. Paths use forward slashes and are relative to the selected root. A
skill entry must be `<directory>/SKILL.md`; agents and instructions are Markdown
files. Skills audit the containing directory, including companion files; agents
and instructions audit only the selected entry.

Project scope defaults to the current directory and accepts `--target <dir>`.
`--scope user` uses the home directory and cannot be combined with `--target`.
Skills and agents support both scopes. Instructions are Project-only. Native
plugins are not supported by this command. Paths may not traverse outside the
root, and symlinked entries and directories are rejected. Local audit shares the
interactive inspection read limits, skip reasons, and findings. An audit is not
a safety guarantee.

The human-readable report on stdout shows audit coverage, findings and skips,
then the inspected file paths. `--file <path>` appends the preview of exactly
one listed root-relative path; without it, no source contents are printed. Exit
0 means complete coverage with no findings, 2 means findings or incomplete
coverage, and 1 means invalid arguments or an inspection failure (diagnostic on
stderr, empty stdout). No `--json`, catalog, revision, or contribution options
are accepted. `kitia inspect --help` prints usage and exits 0 without inspecting
anything. Use `preview` for pinned source and `contribute --installed` to propose
local changes; neither command changes meaning.

## Public surface and defaults

The public surface consists of the `kitia` command, documented options and
defaults, and the machine-readable output described below. In a repository
checkout, the executable is `packages/kitia/dist/kitia.js`; in the published package
archive it is `dist/kitia.js`. From a checkout, run
`pnpm --filter @grasdouble/kitia run build` before using
the executable. The other JavaScript modules in `packages/kitia/dist/` are implementation
details, not a supported JavaScript SDK.
Human-readable messages, terminal colors, spacing and interactive layouts are
not machine interfaces.

On interactive dashboard launch, Kitia checks npm for a newer stable release.
The dashboard header shows the Kitia mascot, wordmark, and installed version.
Section names and counts remain in the dashboard tabs and workspaces. A newer
release is announced in a separate modal; failed checks are silent. On matching
global npm or pnpm installations, choose **Update** to close the dashboard and
run the package manager. The dashboard reopens in the same terminal after a
successful update. Choose **Later** to keep using the installed version.
Other commands, and a dashboard launched without a terminal, skip the notice.
Press `?` in the dashboard to reopen the getting-started guide.

| Command family | Contract |
|---|---|
| `list`, `search` | Discover resources; support `--catalog`, `--kind`, `--tag`, `--status`, and `--license`; `--json` retains its existing array format |
| `show`, `preview` | Human-readable inspection, with the source path at its commit and its address on GitHub; an omitted kind uses the normal ambiguity rules |
| `install`, `update`, `uninstall` | Review the change, then ask for [confirmation](#confirmation-and-scripts) unless `--yes` or `-y` is passed, which still prints the review; `--dry-run` prints the plan and changes nothing, and `--json` makes it machine-readable |
| `versions <kind> <id>` | List up to 500 newest GitHub commits affecting a skill entrypoint or an agent/instruction Markdown file, with abbreviated SHA, committer date and commit subject; supports `--catalog` |
| `contribute <kind> <id>` | Review and propose an unmanaged artifact, or use `--installed` to propose local changes to its original GitHub catalog; `--preview-only` never sends files |
| `dashboard` | Interactive Catalog and Marketplace tabs, or a list of the inventory when standard input or output is not a terminal; `A` opens catalog or marketplace discovery, `G` manages source catalogs or native marketplaces; `U`/Delete request confirmed update/uninstall actions |
| `web [--no-open]` | Show the terminal dashboard in a browser, from a private local session |
| `self-update [-y \| --yes]` | Install the latest Kitia release using the package manager that owns the running global npm or pnpm installation; confirm first unless `--yes` or `-y` is passed |
| `check` | Report installation state; `--json` returns a versioned report |
| `doctor` | Read-only diagnostics; network probes require `--network` |
| `validate` | Strict validation of all catalog sources |
| `collection export`, `collection import` | Share versioned pinned references to selected resources; collections contain no resource content and do not install resources |

Top-level `kitia --help` prints help before configuration loading. `doctor
--network` enables GitHub authentication/repository probes; `check --network`
is an invalid argument.
Aggregate discovery loads each catalog index independently, retaining healthy
results and reporting warnings for only unavailable or invalid catalogs.
Targeted discovery loads only the selected index; explicit `validate` remains
strict across the complete configured set.

### Proposing an unmanaged artifact

Run `kitia contribute <skill|agent|instruction> <id>` with the identifier from
`kitia check`, or select the unmanaged artifact in the dashboard
inventory. The CLI defaults to project scope; use `--scope user` for the home
inventory or `--target <dir>` for a different project. Use `--catalog <name>`,
`--copy <path>`, and `--destination <dir>` to select a configured catalog, a
detected local entry file, and a catalog discovery directory. Repeat
`--exclude <path>` to omit optional skill files; a path that is not in the copy is
refused. A copy in a [hidden directory of a client](#user-registered-catalogs) is refused too.
`--preview-only` can run without
a terminal when these selections are supplied explicitly. `--title` and
`--body` can set PR text; the CLI cannot submit without a confirmation in a terminal.
The pull request title defaults to `feat(<kind>): add <id>`. It also serves as
the commit subject. Custom titles must follow Conventional Commits, for example
`feat(skill): add review`, on one line of at most 256 characters; the description
takes at most 65,536. A possible secret in either one is refused, as in the
files. The commit carries the name and the `noreply` address of your GitHub
account, not your local Git identity, and runs no local hook or signature.
Contributions use github.com, whatever host `GH_HOST` names, and Git logs in with
your `gh` account only.

Kitia proposes one new artifact at a time. An agent or instruction contributes
one Markdown file; a skill includes its required `SKILL.md` and reviewed
companions. Git-ignored companions, Git metadata, and common caches are
excluded by default. Review the exact paths and text, or the size and digest
for binary files. Detected secrets block submission; web addresses do not, unless
they contain a password (`scheme://user:password@host`). A placeholder such as
`password`, `<password>`, `${PASSWORD}`, `***`, or `xxx` is not a password. Secret
scanning does not guarantee that no secrets are present.

In a file, a value given to a name such as `password`, `token`, `secret`, or
`api_key` also blocks, with or without quotes, from 12 characters on. These do not:

- **A placeholder:** the forms above, `[REDACTED]`, and a phrase that only has the
  words of one, such as `your-api-key-goes-here` or `changeme-please`. One other word
  or digit is enough to block, as in `your-api-key-9f8Ab27cQe`.
- **A reference to a variable:** `$NAME`, `${NAME}`, `%NAME%`, `process.env.NAME`,
  `os.environ['NAME']`, `os.getenv('NAME')`, and the like. A default value beside it,
  as in `process.env.NAME || '...'` or `${NAME:-...}`, is checked like any other, also
  on the next lines. An expression too long to be read whole blocks.

Each file is limited to 2 MiB,
with an 8 MiB total and at most 512 entries per skill.

In the dashboard, the form lists the configured catalogs, the local copies, and
the directories where the chosen catalog finds new artifacts; `R` reads them
again. The review has three pages, which `Tab` goes through: the files with their
tree, the title and description of the pull request (`T`, `B`), and the excluded
files. `/` finds a file and `Space` leaves it out or takes it back. `S` checks
the files and the repository once more before the last question; if anything
changed, it shows the new proposal instead.

The catalog must already discover the selected directory or use the Basic
layout. Kitia does not change Custom mappings or replace cataloged artifacts.
The review shows the published identifier, the base branch and commit, and the
push repository, its visibility, and any planned fork. GitHub CLI authentication
is required. Confirm after reviewing: Kitia creates a ready-for-review pull
request from a dedicated branch in the target repository or a personal fork.
Without write access, Kitia uses your existing fork of the catalog, also a renamed
one, or plans a new one; the review says which. It creates that fork only after
you confirm the pull request, never for a review or `--preview-only`. A catalog
that forbids forks, or an internal one, needs write access or a fork that you
already have. If the pull request then fails, the next review reuses the fork and
its branch. Artifacts are visible in the push repository as soon as GitHub receives them,
even if opening the pull request fails. Changes to the proposal require a new
review. Retry the same proposal if a branch was created but the pull request
could not be confirmed. Kitia never merges the PR or changes the local copy;
it remains unmanaged after merge.

### Proposing changes to an installed artifact

Run `kitia contribute <skill|agent|instruction> <id> --installed`, or select
**Propose local changes** in the dashboard inventory. Use
`--scope user` for user skills and agents and `--catalog <name>` to disambiguate
recorded installations. Kitia selects the only changed copy automatically. If
multiple copies have eligible changes, or one copy cannot be verified,
explicitly choose a verified changed copy. In the dashboard, files of a skill can
also be left out of the proposal. Without a terminal, a preview lists
those choices and requires `--copy <path>`; it also accepts `--copy` to inspect
a specific recorded copy without inspecting the others. If nothing eligible
changed, Kitia stops without publishing.

Add `--preview-only` to review without sending anything. The installation lock
fixes the repository and artifact path; `--destination` cannot override them.
The original GitHub catalog must still be configured with the same repository
and artifact mapping.

The result is indexed as a refresh would do before it can be sent. A proposal
that would make the catalog unreadable, or change which other artifacts it
offers, is blocked with the reason.

Review the exact additions, modifications and deletions before confirmation.
Kitia records all safely installed regular files from the exact catalog skill
revision, including shipped dotfiles and files matched by `.gitignore`. Files
left in the destination that are not in that revision stay out of the lock.
A no-op update repairs an older lock only when the installed payload can be
verified without changing local files. If verification fails, Kitia leaves the
lock unchanged and recommends backing up edits before reinstalling.

Shipped files can be edited or deleted in a proposal, including `.gitignore`.
For installed skill additions, Kitia defaults to ignoring `node_modules/`,
`.DS_Store`, and `__pycache__/` at any depth. The skill's root and nested
`.gitignore` rules take precedence; Git negation cannot re-include a file
without re-including its ignored parent directory. Project and global ignore
rules do not apply. Local-only hidden paths remain excluded except for new
`.gitignore` files in eligible directories, even if a rule tries to re-include
another hidden path.
Agents and instructions affect only their mapped file, never other files in
the installation directory. Kitia
does not publish GitHub CLI tracking metadata in skill entry files or native
installation headers in instructions. Edit a Claude instruction copy to
propose changes to instruction scope; body edits work in both destinations.

Kitia will not overwrite a changed upstream file or guess missing provenance.
If the original installation baseline cannot be verified, back up your edits,
install again from the original catalog, and reapply them. GitHub permissions
determine whether the branch is created in the source repository or a personal
fork. Confirm to send the reviewed proposal and receive the PR URL. Your
installed copy and project working tree are not changed.

`kitia web` binds only to `127.0.0.1` on a system-assigned port. It prints a
private, per-launch session URL and attempts to open it in the default browser
unless `--no-open` is supplied. Keep the URL private. The project is fixed to
the working directory at launch, and the user scope is the user's home
directory.

The page shows the terminal dashboard, drawn by the running command: the same
screens, keys, and mouse as `kitia dashboard`, described below. Everything this
document says of the dashboard applies to it. What differs is around it:

- **Session:** the dashboard starts with the first page that opens the URL.
  Reloading or closing the page keeps it running with the same screen. One page
  shows it at a time: the latest one takes over, and the previous one says so.
- **End:** leaving the dashboard, with `Q` for example, stops the command. So does
  `Ctrl+C` in the launch terminal. The page says why it ended.
- **Reload:** `F5` and `Ctrl+R` reload the page, on every system. The dashboard uses
  neither.
- **Links:** a link asks before it opens in a new page. The question names the site
  and shows the full address, and only `http` and `https` addresses open.
- **Size:** the font shrinks to keep 140 columns and 50 rows. In a window that is
  still too small, the dashboard says so, as in a terminal.
- **Copy and paste:** hold Shift, or Option on macOS, to select text with the
  mouse. `Ctrl+C` copies the selected text; without a selection it goes to the
  dashboard, which it leaves. Paste as usual in the browser. A large text is sent
  in parts, and the dashboard receives all of it, as in a terminal. If the command
  does not take what was typed or pasted, the page says so. In the browser and in a
  terminal with bracketed paste, which almost all have, a pasted text only goes into
  a text field: it does not answer a question or press a shortcut. When a paste stops
  before its end for 5 seconds, its text is dropped, and so is what comes next, until
  the end of the paste or 5 more seconds without input. `Esc` and `Ctrl+C` act at
  once, and end the paste. A pasted text, or the rest of it, is still read as keys:
  - in a terminal without bracketed paste;
  - when it comes after those 10 seconds without input;
  - when it comes after an `Esc` or a `Ctrl+C` that arrives on its own. Kitia cannot
    tell the key from the same character inside the copied text, when the terminal
    delivers that character apart from the rest and, for a plain `Esc`, nothing
    follows for 25 ms;
  - when it comes after the sequence that ends a paste (`ESC [201~`) inside the copied
    text, delivered apart from the real end.

  When the real end of a paste is cut after its first byte and the rest takes more than
  25 ms, Kitia reads an `Esc`, drops the text, and reads the rest of that sequence as
  keys. The browser page removes these characters from a copied text, and so do many
  terminals.
- **Clipboard export:** uses the clipboard of the machine that runs the command.
- **Not supported:** phones, screen readers, and a layout that follows the window.

The local HTTP API is internal and not part of the public CLI compatibility
contract.

For an eligible global installation, confirming an update closes the local
session before invoking the owning package manager. A successful update starts a
new session in the same project with a fresh private URL. Kitia opens the new URL
unless started with `--no-open`, in which case it only prints it. On failure,
Kitia reports the error in the launch terminal without restarting. Other
installations get manual update instructions.

`kitia self-update` leaves local dependencies, one-off caches, linked
checkouts, and installations of unknown or ambiguous origin untouched.
Confirmation is required; pass `--yes` or `-y` when no terminal is attached. If you
run Kitia without installing it, use `npx --yes @grasdouble/kitia@latest` or
`pnpm dlx @grasdouble/kitia@latest` instead. Restart Kitia after updating.
This command updates Kitia itself, not installed skills, agents, or instructions.



## Native plugin packages

See the [native plugin guide](native-plugins.md) for the distinction between
catalogs and native marketplaces, scope behavior, version pins, and the
AI-Kit-Test walkthrough.

Preview a catalog plugin at its indexed commit with
`kitia preview plugin <name|name@marketplace> --catalog <catalog> [--path <package-path>] [--audit]`.
A package shared by several clients needs no client selection. If a name refers
to different packages in the same catalog, select the repository-relative
package directory with `--path`. The optional `--client` filter is still accepted.
In the dashboard's **Catalog** tab, open **Add**, select
a plugin and choose **Preview / audit** directly. Choose the client only when installing.
The preview reads the verified package directory, not the native installation
or a floating branch. Choose **Revisions** from Catalog (`V` in the dashboard)
to see the commit date, SHA, and versions declared in the package or its
marketplace entries. Selecting a revision opens a read-only preview and audit.
The history follows the indexed package directory and first parent for up to
256 repository commits ending at the index pin. It does not follow directory
renames or inspect newer commits until the catalog is refreshed.

```sh
kitia versions plugin exemple-all --catalog AI-Kit-Test
kitia preview plugin exemple-all --catalog AI-Kit-Test --version 1.1.0 --audit
kitia preview plugin exemple-all --catalog AI-Kit-Test --ref 482231e --audit
```

`--version` matches a declaration, not a Git tag or an installed version. If
different package contents declare the same version, use `--ref` to choose
the displayed commit. A revision never changes the catalog pin or the native
installation target. The preview does not register a marketplace, install a
plugin, run code, or fetch dependencies. External and unresolved package paths
are not previewable.
Refresh an older index to collect package paths. Static audit warnings flag
configuration and code to review; binary or oversized files, symlinks, and
submodules can limit coverage. This report does not certify safety or attest
to the version a native client will install.

In the terminal dashboard, **Install plugin** from **Add** opens **INSTALL
OPTIONS**: choose one client and one of its scopes, then **Validate**. If the
marketplace is not registered in that client, a first confirmation shows its name
and source; the confirmation of the installation follows. Nothing changes until
you accept both, and `Esc` returns to the options. While a native operation is
running, the dashboard says so and ignores every key and click until it ends or
asks for a confirmation; `Ctrl+C` still quits. A command that Claude asks to
approve is shown in full, page by page when it is long, and can only be approved
from its last page. Kitia stops a client
command that does not finish within 45 seconds and reports it as an error.

Kitia catalogs discover supported native marketplace manifests alongside
standalone skills, agents, and instructions. Catalog add and refresh only
index metadata. The CLI lists each native offer separately so that scripts can
select its client and marketplace. The dashboard's Add view groups offers that resolve to the same package path and name in the same catalog
revision. The details show each client's installation state, scope, and
activation, or report that the native inventory is unavailable. Choose a client
before reviewing an install. Identical names alone do not group packages.
Refresh catalogs indexed before this feature to collect their package paths.
A package's bundled skills and agents are not copied as standalone Kitia installations.

```sh
kitia list --kind plugin --catalog ai-kit-test
kitia install plugin exemple-claude --catalog ai-kit-test --client claude --scope project
kitia check --kind plugin --client claude
```

For a native installation, if the selected client has not registered the
marketplace, Kitia asks to confirm the installation, then separately to register
its GitHub repository. Both confirmations come before any change: canceling
either one leaves that client untouched. A confirmed registration stays in place
if the installation then fails, or if you decline a command that Claude asks to
approve. Copilot Project activation uses
[repository settings](#copilot-repository-activation) instead. Kitia refuses
to reuse a same-named marketplace pointing elsewhere, and to install when it
cannot read the client's registrations. The index describes
the catalog revision; the native client selects and installs the package
version.

For Claude Code and Oh My Pi, `--scope` is required: each scope is another
installation, and Kitia does not choose one. Without it, `install`, `update`,
`uninstall`, `enable`, and `disable` name the scopes to choose from and stop before
any question. Only a Claude plugin that has no scope, such as a synced one, needs
none. For Copilot, `install` uses `user` by default, and the other actions take no
scope.

From the installed inventory, use the native plugin's client and scope with
`update plugin`, `uninstall plugin`, `enable plugin`, or `disable plugin`.
These actions use the installed plugin ID (for example
`exemple-claude@ai-kit-test`), without requiring a Kitia catalog.
`check --kind plugin --json` reports installed marketplace plugins and client errors,
not the standalone resource inventory report. Neither `check --kind plugin`
nor `plugin list` includes built-in or non-marketplace extensions.
There is no bulk update, forced mutation, or Kitia revision pin for plugins.
The `plugin` subcommands below also work with native marketplaces and
packages that are not in a Kitia catalog.

On macOS and Linux, if the selected asdf shim reports that no version is set,
Kitia tries the next native executable on `PATH` (or the default Homebrew
binary directory on macOS). A working shim keeps priority; other native
errors and policy refusals are not retried. Kitia does not change `.tool-versions`
or install another runtime.

`kitia plugin list [--client <claude|copilot|omp>] [--json]` shows installed
marketplace packages and marketplace information. Each client remains authoritative for
its registry and installed/enabled state. The JSON inventory includes per-client
issues; read failures do not imply that a client has no installations. The
command exits with status 2 if one or more requested reads fail. An enabled
setting does not guarantee that the current native session has loaded the package.

```sh
kitia plugin marketplace list
kitia plugin marketplace list --include-discovered
kitia plugin marketplace add ./.agents --client claude
kitia plugin marketplace add org/team-tools --client claude --client copilot --client omp
kitia plugin marketplace browse team-tools --client claude
kitia plugin install review-tools@team-tools --client claude --scope project
```

`plugin marketplace list --include-discovered` groups recognized sources across
clients and includes marketplaces detected in configured catalog indexes, even
before registration. With `--json`, these groups are in `groups`; the existing
`marketplaces` array still represents native registrations. The option is not
combined with `--client`. A marketplace that a client reports as built in shares
a group only when a configured catalog declares its source. In `marketplaces`,
`unsupportedContributionSource` marks a Claude registration that reads a custom
path, a sparse checkout, one commit, or a direct URL.

Registration requires an existing native marketplace manifest at the selected
source. `.agents` is a possible source directory, never a package install
destination; Kitia does not require a plugin subdirectory layout, rewrite a
catalog, extract components, or register or activate anything automatically.
`plugin marketplace update <name>` refreshes only the catalog, while
`plugin update <plugin>` updates one installed package. The CLI requires a
terminal and explicit confirmation; no unattended approval or `--force` is
provided. Repeat `--client` with `marketplace add` to confirm one source for all
selected clients. Registrations run independently, with one result per client.
The command exits with status 1 if any selected client could not be registered;
successful registrations are not rolled back. In the dashboard, manage installed
packages from the **Marketplace** tab, and use its **Manage Marketplace** subview to manage registrations
and browse offers. The dashboard groups recognized registrations
by source and offers by plugin name within each source. **Add to clients…**
reuses the source and confirms the whole selection once, with a separate result
for each client. Other native mutations still target one client at a time.
The dashboard **Add** view is the place to inspect Kitia-indexed packages. The
public website demo exposes the shared two-tab layout but explicitly marks native plugin and marketplace access
unavailable and includes no native fixtures.

`plugin marketplace` commands do not accept `--scope`. Kitia adds and removes
Claude marketplace registrations at user scope, including first-time
registration from Add before a project or local plugin install. Kitia never
removes project or local declarations; use Claude Code directly to manage those.

| Native client | Marketplace remove | Browse / refresh marketplace | Install / update / enable / disable / uninstall |
| --- | --- | --- | --- |
| Claude Code | User registration only, no selectable scope | Named marketplace, no scope | Marketplace install and maintenance at `user`, `project`, or `local`; `managed` is update-only. Synced plugins may support native toggles without a selectable scope. Inline and built-in entries do not expose package actions. |
| GitHub Copilot CLI | No selectable scope; built-in marketplace removal unavailable | Named marketplace, no scope | Install defaults to `user`; `project` declares repository activation for a GitHub marketplace. Native maintenance affects the shared installation; it does not take a scope. Kitia refuses ambiguous installed names. Built-in plugins expose toggles only. |
| Oh My Pi | No selectable scope | Named marketplace, no scope | Native marketplace packages use `user` or `project`. Installed npm, Git, and linked packages have no selectable scope. Marketplace package update uses native `upgrade`. |

### Copilot repository activation

```sh
kitia install plugin exemple-copilot --catalog AI-Kit-Test --client copilot --scope project
```

**Project** reviews a change to `.github/copilot/settings.json` at the root of
the current Git working tree. On confirmation, Kitia adds the plugin under
`enabledPlugins` and declares its GitHub marketplace in the same file if
needed. The change is shareable with collaborators. Copilot resolves and
activates the plugin on the next session in that project, subject to its own
policy. Kitia does not run a global install or change an existing user
activation. A project declaration does not create a separate installed copy or
pin a version. Repeat the action from each project that needs the plugin.

This works from dashboard Add. The native
marketplace install route also supports Project for a registered GitHub
marketplace. To remove a repository activation, remove its `enabledPlugins`
entry; native uninstall is a separate action on the shared installation.

Native installation otherwise uses a plugin offered by a registered marketplace. Unmanaged package
linking and temporary `--plugin-dir` session loads are not installation
workflows. GitHub Copilot CLI expects a registered marketplace for new installs;
Kitia does not use its deprecated direct-install syntax. Client versions
without the required output or flags report the unsupported read/action
instead of reporting an empty or successful result. Native command shapes
were verified with Claude Code 2.1.332, GitHub Copilot CLI 1.0.127, and Oh My Pi
19.7.0; these are verified versions, not minimum-version claims.

Before installation, update, or activation, Kitia shows provenance, client,
scope, and reported components or an unknown indicator. This is not a security
audit. If Claude requires approval for a particular command, Kitia shows the
command separately and accepts only its native digest after a second explicit
confirmation. Kitia does not bypass policy refusals. Removing the last
Claude marketplace declaration can uninstall its plugins and delete their
saved data; removing an Oh My Pi marketplace retains installed plugins.
Copilot CLI can refuse removal while plugins from that marketplace remain.
Kitia shows the consequence for the selected client before confirmation, and
refuses to remove a marketplace that the client reports as built in.
Native sessions may need a reload or restart to apply changes.

### Contribute a plugin to a marketplace

```sh
kitia plugin contribute add ./review-tools --client claude --marketplace team-tools \
  --destination plugins/review-tools --preview-only
kitia plugin contribute update ./review-tools --client claude --marketplace team-tools \
  --plugin review-tools --preview-only
```

Select an editable package directory, not an installed copy or marketplace cache.
For a new package, select an unused repository-relative package path. For an
update, select the existing marketplace entry by name; its repository directory
and package identity must already be verifiable. The edited directory is the
complete replacement tree, so an upstream file missing locally appears as a
deletion. Use a copy of the complete current package before editing. Files are
not extracted, built, loaded, or run.

Use a configured GitHub repository marketplace on its default branch and an
in-repository package. Kitia does not change pinned marketplace registrations,
sparse or custom-path registrations, local marketplaces, direct catalog URLs,
external package sources, repositories whose root is the plugin, submodules,
or manifestless packages.

| Client | Marketplace manifest (in discovery order) | Editable package manifest |
| --- | --- | --- |
| [Claude Code](https://code.claude.com/docs/en/plugins/marketplace-reference) | `.claude-plugin/marketplace.json` | `.claude-plugin/plugin.json` |
| [GitHub Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference) | `marketplace.json`, `.plugin/marketplace.json`, `.github/plugin/marketplace.json`, `.claude-plugin/marketplace.json` | Agent Plugins 1.0/1.1 at root `plugin.json`; legacy `.plugin/plugin.json`, `plugin.json`, `.github/plugin/plugin.json`, `.claude-plugin/plugin.json` |
| [Oh My Pi](https://github.com/can1357/oh-my-pi/blob/main/docs/marketplace.md) | `.omp-plugin/marketplace.json`, `.claude-plugin/marketplace.json` | `.claude-plugin/plugin.json`, `plugin.json`, `package.json` |

Review additions, modifications, deletions, and the target GitHub revision
and repository. A new plugin adds a marketplace entry; an update preserves the
entry's source and other metadata and updates an explicit catalog version to
match the package version. Unrelated entries are left untouched. If another
client uses that same package directory, its manifest is not edited. Binary
files are identified by their size and SHA-256. Symlinks, unsafe paths,
Git-ignored files, installed dependencies, and empty directories must be
resolved locally instead of omitting parts of a package. A package has the limits
of a skill: 2 MiB per file, 8 MiB in total, and 512 files and directories. A
detected potential secret blocks submission; review is not an exhaustive audit.

An authenticated `gh` session is required even for preview. `--preview-only`
does not create remote state. Omit it in an interactive terminal to review
and explicitly confirm the pull request. In the dashboard, open the **Marketplace**
tab (`M`), then press `G` for **Manage Marketplace** and `C` on the selected marketplace.
Choose the registration, a new plugin or an update, the editable directory, and
the package path or plugin name. The review then shows the changes as patches,
and offers the pull request on its last page.
The dashboard
uses the displayed suggested PR title and description; the CLI lets
you edit them. A stale package, target, or base requires a new review. Kitia
opens a pull request using the catalog repository or a verified fork, which it
creates only after you confirm. The marketplace manifest keeps its layout: a new
plugin adds one entry with its source and version, and an update changes only the
version that the entry already declares. Kitia never
merges, installs, updates, or activates a native plugin as part of this flow.

## Resource installation

The installation target defaults to the current directory; `--target <dir>`
overrides that base directory at project scope. A **destination** determines
where Kitia writes an artifact, not which clients can discover it. Skills
default to `standard`; agents and instructions default to `copilot`.

| Destination | Skills: project / user | Agents: project / user | Instructions: project only |
| --- | --- | --- | --- |
| `standard` | `.agents/skills/` / `~/.agents/skills/` | — | — |
| `copilot` | `.github/skills/` / `~/.copilot/skills/` | `.github/agents/<id>.agent.md` / `~/.copilot/agents/<id>.agent.md` | `.github/instructions/<id>.instructions.md` |
| `claude` | `.claude/skills/` / `~/.claude/skills/` | `.claude/agents/<id>.md` / `~/.claude/agents/<id>.md` | `.claude/rules/<id>.md` |
| `mistral` | `.vibe/skills/` / `~/.vibe/skills/` | — | — |

Repeat `--destination` on `install` to request multiple copies, for example
`--destination standard --destination claude`. Each shared skill copy serves
clients that discover `.agents/skills/`, including Mistral Vibe. Choose
`--destination mistral` only when you want a dedicated Vibe copy. Kitia uses
the default Vibe directories shown above, independent of `VIBE_HOME`.
`--tool` and `both` are no longer accepted. For old skill
commands, replace `--tool copilot` with `--destination standard` and
`--tool both` with `--destination standard --destination claude`. For agents
and instructions, use `--destination copilot` or
`--destination copilot --destination claude`, respectively. Replace
`--tool claude` with `--destination claude` for any resource kind.

`update` and `uninstall` act on all tracked destinations in the selected
scope. Updating does not add destinations or silently remove resources absent
from the catalog. `--force` remains explicit and does not bypass path safety,
operation locks, or unsupported inventory formats.

`install` can be repeated, for example by a setup script with `--yes`. An agent or instruction
that is already in its destination exactly as the catalog has it is recorded, and
the command succeeds. A missing tracked file is restored. A different file is
refused with `LOCAL_CONFLICT`; `--force` replaces it. For a skill, any existing file
of it is refused without `--force`, which replaces the files that the catalog ships
and leaves the others in the directory. The review names those that an older Kitia
recorded, and they leave the lock. `--force` never writes outside the chosen
destinations. Installing every tracked copy again after a catalog refresh brings
them to the new revision, for a skill with `--force` only; a choice that leaves a
tracked copy out is refused.

`install` warns on standard error about a resource that is marked Proprietary or
that declares no license. In a JSON plan, the warning is in `warnings`, with the
code `WARNING`, and the status stays `ok`.

`--dry-run` prints what `install`, `update`, or `uninstall` would do, one line per
resource and per removed file, and asks nothing. It fails as the operation would,
for example on a conflict or on an audit that blocks.

Neither `update` nor `uninstall` deletes a file that the catalog did not ship. Kitia up to 5.3.2
could record files that it found next to a skill. For a copy that such a version
wrote, Kitia compares the lock with the installed Git revision: other files stay
on disk, leave the lock, and are listed in the review as kept. When that revision
can no longer be read, `uninstall` only removes the skill's `SKILL.md`, and
`update` treats the other files as yours. The revision of one copy never stands for
another one: this also applies to a copy without a recorded revision of its own, next
to a copy that has one. An update restores a missing
file. It reports a file of yours, at a path the new revision
needs, as a conflict, which `--force` replaces. `uninstall` ignores missing files
and removes the directories of the skill that it leaves empty.

An update follows a file that becomes a directory, a directory that becomes a file,
and a name that only changes its case or its Unicode form, also on a disk that does
not tell those names apart. When it fails, the files and their names are as before.
A directory that holds other files is never removed to
make room, even with `--force`. When the new revision has no `SKILL.md` any more, the
update is refused and the skill stays: refresh the catalog, which then reports it as
removed.

A skill can hold two files that are one on your disk: names that only differ by
their case, such as `README.md` and `Readme.md`, or by their Unicode form, or a file
in the place of a directory, such as `Ref` and `ref/x.md`. `install` and `update`
then refuse the skill, name both paths, and write none of its files; `--dry-run` fails
in the same way, and `--force` changes nothing, as it could not keep both either. In
JSON, the code is `CATALOG_ERROR`. Directories that merge without losing a file, such
as `Docs/a.md` and `docs/b.md`, are accepted. An agent or an instruction is a single
file, so it cannot hold such a pair. A skill that an earlier version installed with one
can be removed, and updated once its catalog keeps one of the names, without `--force`;
until then, `check` reports it as modified.

The disk of the destination decides, not the operating system: one that holds both
files installs both. When a skill has such names, and only then, the review tries them
in a directory of their own, `.kitia-names-<random>`, in the nearest existing directory
of the destination, also for `--dry-run`, and removes it. When nothing can be written
there, the review fails and says what it could not check. The directory exists for a
moment only. It can stay when Kitia is interrupted or killed in that moment, and is then
safe to delete. Three cases are not detected:

- a name that is also the short name that Windows gives to another file, such as
  `README~1.MD`;
- a directory inside an installed skill that treats the case in another way than the
  skill;
- on an exFAT or FAT32 disk of macOS, a skill that ships both `A` and `._A`: macOS keeps
  its own data about `A` in `._A`, so one of the two can be lost.

A resource identifier has at most 64 lower-case letters, digits, and single dashes,
as the inventory of every version requires. A skill whose directory has another name
is listed, and its installation is refused.

`update` without a name updates what it can. It then names each resource that
left its catalog, or whose catalog cannot be read, and exits with `1`. The same
identifier cannot be installed from two catalogs.

The inventory in `.agents/kitia-lock.json` can come from a cloned project, so
Kitia refuses the whole file, and changes nothing, when it holds an unknown field
or a path outside the destinations of its resource. An inventory of a newer
version asks for a compatible version of Kitia. It names the repository with the
case that the catalog uses, as Kitia 5 needs, and is compared without it.

A client directory such as `~/.claude` can be a symbolic link to another
directory of the same root. A link that leaves the root or that leads into a `.git`
directory, the directory of a skill that is a link, and an installed file that is a
link are refused. `update` and `uninstall`
only look at the paths of the resources that Kitia manages, so another link in a
client directory does not prevent them.

JSON maintenance previews do not write files. Ordinary skill updates review the
upstream HEAD independently of the catalog snapshot. New installs use the
catalog pin; ordinary agent and instruction updates also use that pin.

Explicit `uninstall --catalog` resolves its selector against the selected
target's installed inventory, including catalogs no longer registered; other
catalog selectors remain limited to registered sources.

`kitia versions <kind> <id> [--catalog <name>]` supports skills, agents, and
instructions. It reads pinned Git history for `<source_path>/SKILL.md` for skills
and the exact Markdown file for agents and instructions. Supporting files are not
listed. Results are newest first, show committer dates, and are limited to 500
entries. A missing checkout or object may require a fetch.
`kitia install <kind> <id> --ref <sha-or-prefix>` and the corresponding
targeted `kitia update <kind> <id> --ref <sha-or-prefix>` use that commit for
this operation without changing the catalog index pin. This is an explicit
replacement, not a check for a newer upstream version. A later ordinary update
follows upstream for skills or uses the catalog pin for agents and instructions.
A hexadecimal prefix must be at least 7 characters and is resolved only against
the selected resource's listed history; ambiguous or unknown prefixes are
rejected. Full 40-character commit SHAs remain accepted.
`--ref` is supported only for GitHub source skills, agents, and instructions.

`check`, interactive inventory and skill update plans compare installations
with the last saved catalog indexes, without GitHub requests. A catalog
refresh records the full skill tree SHA and the expected installed-file
fingerprints for agents and instructions, as the commit holds them, whatever
the line endings of the local copy. It follows the default branch of the
repository and makes a damaged local copy again. Git never asks for credentials.
Unrelated commits do not count as
updates; changes to a skill's supporting files do. If an older index or
installation lacks the data for comparison, Kitia reports an unknown update
status instead of guessing. Refresh older catalogs to populate the fingerprints.
After a skill update, the inventory stores the reviewed source tree and does
not offer the same catalog tree again when it has already been checked.
An audited `install --ref` replacement of a tracked resource audits the selected
revision before any destination or inventory write. If the audit blocks, every
tracked destination in the chosen scope remains unchanged.
An ordinary agent or instruction install cannot advance a shared resource pin
while omitting a tracked destination, even with `--force`. Select all tracked
destinations or use `update`. When using `install --ref` to replace an already
installed resource, omit `--destination` to replace all its tracked copies, or
specify exactly those destinations. To add another destination, use `install`
without `--ref`.
Instruction scope is parsed from the pinned Markdown (`apply_to`, `applyTo`, or
`paths`); without frontmatter, the global default is `["**"]`. Destination
paths remain ID-scoped; runtime metadata and inventory describe the selected
content. Agent and instruction destination writes and inventory publication are
one staged transaction: inventory is published last, and a failure restores
previous destination bytes and modes. Bulk updates reuse one verified checkout
for each repository and commit within the operation.

`--audit` is opt-in and applies only to `preview` and `install` of pinned
source-catalog resources; it is not an update check. It is rejected for other
commands and for resources without pinned source metadata. Preview reports
findings and coverage but continues. An audited install is blocked if any rule
matches or coverage is incomplete, including skipped files. The deterministic
checks are intentionally limited and are not an exhaustive security analysis:
neither a complete scan nor an empty findings list guarantees that a resource
is safe. See the [resource audit guide](resource-audit.md) for the rules and
coverage limits.

`--scope project|user` is an additive option for `install`, `update`,
`uninstall`, `check`, and `doctor`. External source lifecycle commands use the
generic commands with `--catalog <source-name>`.
Omitting scope preserves project defaults. User scope supports skills and
agents, resolves the target with Node.js `os.homedir()`, and rejects `--target`.
Existing `.agents/skills/` installs are recognized as Standard without moving
files or rewriting their inventory.
Inventories and operation locks are target-local, so the two scopes are
managed independently. Inventory format upgrades are explicit; see
the [inventory migration guide](inventory-migrations.md).
Read-only commands and previews do not create home configuration directories.
Kitia uses `~/.config/kitia` unless `KITIA_CONFIG_DIR` names another directory.
Kitia no longer reads or copies `~/.config/kiti` automatically and leaves the
old files untouched. To keep using that configuration, copy `~/.config/kiti`
to `~/.config/kitia` only if the destination does not exist, or set
`KITIA_CONFIG_DIR` to the old directory instead. `kitia migrate` upgrades
installation inventories, not home configuration.
`dashboard` reads both scopes; if one inventory is unsupported, it displays the
other scope and reports the failing scope explicitly instead of rewriting it.
Dashboard actions require confirmation and use normal lifecycle checks,
operation locks, and conflict protections; they never imply `--force`.
Long-running dashboard operations show a centered blocking popup with an
animated spinner and progress label. Input is ignored until the operation ends.
Section tabs stay visible behind dialogs and progress popups when the terminal
has room for both. They cannot be activated while a dialog blocks navigation.
Resource actions keep the dashboard section from which they were started.
For example, after installing from **Add** or updating from **Catalog**, the
dashboard refreshes the installed state in Catalog without switching sections.
Operations that can block run in a worker thread so rendering and animation
continue during the work.
When Catalog or Add selection details are clipped, PageUp/PageDown moves the
detail viewport without changing the selected resource. Paging is available
while list or contextual-action focus is active; Search, filter menus, and modals
retain their own keyboard input. The footer and panel hint show the paging
shortcut only while the details pager can receive it.
Preview uses a dedicated screen below the dashboard header and opens directly
on source-file content, not an initial tree page. A left sidebar stacks
`SOURCE TREE` above `AUDIT REPORT`, and source files occupy the main pane on the
right. Press `S`, `A`, or `T` to focus source, audit, or tree; `Tab` cycles
source, audit, tree, and then the commits when they are listed, and `Shift+Tab`
cycles backward. Left/Right or PageUp/PageDown navigate only the focused pane.
Each pane retains its own page when focus
changes, and pagination adapts to the available pane width and height. Enter or
Esc closes Preview. `/` searches the files: `Enter` keeps the filter, while
`Esc` abandons the search, lists every file again, and returns focus to the
previous pane; the next `Esc` closes Preview. A preview that is still loading
when it is closed never replaces the screen or dialog opened after it.
The source pane groups its title, page counter, and filename into a distinct
header above a theme-colored divider. The audit and tree panes likewise separate
their existing title and page counter from the body with one divider row; they
do not gain filename rows. Header rows are reserved separately from each pane's
body pagination.
Preview preserves Markdown source bodies, including tables, rules, frontmatter,
and fenced examples. Source-only syntax colors distinguish Markdown headings,
emphasis, links and code, plus comments, keywords, strings and other supported
code tokens. Colors do not render Markdown or alter source characters, whitespace,
line wrapping, page boundaries, filenames, audit text or tree text. Tokenization
covers each complete logical file before wrapping and pagination, so multiline
comments, strings and fenced blocks retain their syntax state across pages.
Unmatched Markdown emphasis delimiters remain literal and do not carry syntax
color into a later paragraph, heading, or table; valid nested and multiline
emphasis within a paragraph remains highlighted without changing source text.
Catalog Preview uses upstream file boundaries: the `SKILL.md` entrypoint
followed by files declared in the source tree. Catalog agent and instruction
previews remain single source files with their provenance metadata.
In the installed Catalog, `P` previews the bytes currently installed in the selected local
skill, agent, or instruction and audits those same local files using the
deterministic audit rules. Findings retain their local path and line attribution;
coverage lists every detected file and any skipped path/reason. Binary,
unreadable, oversized, invalid-UTF-8, or otherwise unsupported content is
explicitly skipped rather than audited as a display placeholder. Missing or
unsafe paths still fail Preview. A clean result is not a safety guarantee.
Add `P` and the `kitia preview` command continue to use pinned source
content and retain their existing audit behavior.

Supported filename extensions are Markdown (`md`, `markdown`, `mdown`, `mkd`),
JavaScript (`js`, `mjs`, `cjs`, `jsx`), TypeScript (`ts`, `mts`, `cts`, `tsx`),
JSON/JSONC (`json`, `jsonc`), Python (`py`, `pyw`), shell (`sh`, `bash`, `zsh`,
`ksh`), YAML (`yaml`, `yml`), markup (`html`, `htm`, `xml`, `svg`), CSS (`css`),
Go (`go`), Rust (`rs`) and SQL (`sql`). Shell startup filenames `.bashrc`,
`.bash_profile`, `.bash_login`, `.profile`, `.zshrc`, `.zprofile`, `.zshenv` and
`.zlogin` also select the shell grammar.
Markdown backtick and tilde fences select a grammar only for an explicit
supported language: `md`/`markdown`, `js`/`javascript`/`jsx`,
`ts`/`typescript`/`tsx`, `json`/`jsonc`, `py`/`python`,
`sh`/`shell`/`bash`/`zsh`/`ksh`, `yaml`/`yml`,
`html`/`markup`/`xml`/`svg`/`mathml`, `css`, `go`/`golang`, `rs`/`rust` or
`sql`. Unknown filenames and unknown or unlabeled fenced languages remain plain
source; content is never used to guess a language. Fence recognition covers
top-level fences with up to three leading spaces, not fences nested inside
blockquote or list containers. Shell aliases use the Bash grammar, and SQL uses
a generic SQL grammar rather than dialect-specific parsing. These lexical source
colors are not a rendered CommonMark or MDX view.
This presentation does not change CLI output, JSON output or command syntax.
The compact header is followed by section tabs and responsive controls.
The terminal-rendered tabs are `Catalog` and `Marketplace`.
Catalog shows installed resources; its **Add** subview browses candidates from
configured Kitia indexes, including verified plugin packages. Marketplace shows
installed native plugins by default; its **Add** action opens offers from native
marketplace registrations, and **Manage Marketplace** opens registration
management. Native marketplace offers are separate from app extensions. The selected
tab has a thin underline. Catalog and Marketplace have separate management
subviews. In Catalog and Add, the Project and User cards report managed and
unmanaged counts; Updates counts the pending updates of managed resources in both
scopes, with their current and warning totals.
Catalog and Add combine a bordered Search field with outlined Kind,
Catalog, and License selectors, in that visual order. Rounded outlined action
buttons use semantic primary, danger, and neutral emphasis. Keyboard navigation
follows the visible control order, except in installed Catalog (see below). These
are terminal-rendering conventions.

Catalog and Add use joined list/details workspaces. Installed Catalog columns are
`RESOURCE`, `KIND`, and `STATUS`; Add columns are `RESOURCE`, `KIND`, `CATALOG`,
and `INSTALLED`. The User/Project switch is separate from the table; there is no
scope column. The list and selection details share a divider. Installed Catalog
details list the catalog, license, seven-character installed revision,
installation destinations, installed paths, issues, the unmanaged removal note,
and the source repository and path, with the resource actions below them. Add
details include description, catalog, license, installed scopes,
and pinned source. Long values wrap instead of being silently truncated;
PageUp/PageDown paginate clipped details without changing selection.

Manage Catalog uses a searchable, sortable table under the installation cards.
Search matches catalog names and repository URLs, and `Escape` clears it.
`Sort by` cycles through Default (the order in which catalogs were added), Name,
Status, Resources, and Installed. The list appears at once with the cached
resource counts and shows each catalog's state (`CHECKING` while its repository
is read, then `UP TO DATE`, `OUTDATED`, or `UNKNOWN` when it cannot be reached).
Details for the selected catalog, which `D` hides, hold its Edit, Refresh, and
Remove actions; Back to Catalog, Add catalog, Presets, Refresh all, Import, and
Export remain above the table. `Tab` goes through the section tabs, search,
sort, actions, and the list, and the selection, search, sort, and details
visibility stay while other pages are visited. A search selects its first match.
Only `Delete` opens the removal, not `Backspace`. Marketplace shows
installed native plugins; Add opens native offers,
and Manage Marketplace handles registrations, refresh, removal, and contribution.

Rows use semantic theme colors: skills are yellow, agents cyan, and instructions
green. Selected rows use the blue selection surface and `›` marker in Catalog
and Add; the selected catalog-management card uses the same blue surface with a
white foreground. Unknown kinds use the status-based installed Catalog fallback
or the proprietary-license Add warning color. CLI text tables retain their
existing format.

The dashboard groups keyboard hints into Actions, Filters, Display, and
Navigation in the bordered `SHORTCUTS` panel. Search shows its own filtering
hints, and modals keep their context-specific shortcut panels.
Use `I` for Catalog and `M` for Marketplace from any dashboard section. In Catalog, `A` opens Add and `G` opens Manage Catalog.
In Marketplace, `A` opens marketplace offers and `G` opens Manage Marketplace. Press `Esc` from Add or a
management subview to return to its parent list. Use `Q` to quit the dashboard.
Letters also work with Shift or Caps Lock, except where the capital has its own
command: `Shift+U` updates every skill, `Shift+R` refreshes every catalog or
reloads the marketplaces, and `Shift+I` imports catalogs in Manage Catalog.
In Manage Marketplace, `A` registers a source, `+` adds the selected one to other
clients, `R` refreshes it, `Delete` removes it, and `C` proposes a plugin to it. These
dashboard navigation changes do not alter CLI commands.
`↑`/`↓` wrap from one end of a list to the other in installed Catalog, Add,
installed plugins, Manage Catalog, and the revision chooser; they stop at the
ends in Manage Marketplace and marketplace offers. They also move the selection
while a list's search field is being edited. The mouse wheel moves the selection
one row per notch and stops at the ends, except in Manage Catalog, where it
wraps. In Manage Marketplace and marketplace offers, `PgUp`/`PgDn` scroll the
details when they do not fit their pane; otherwise they move the selection by the
number of rows shown and stop at the ends. `Tab` stops only at the rows a list
currently shows, in list order; the installed Catalog list is a single stop.

The dashboard needs at least 140 columns and 50 rows. Below either size it shows
only **Terminal too small** with the current and required dimensions and, when
they fit, how to quit. Keys, clicks, and the wheel are discarded and never
replayed; `q` or `Ctrl+C` quits. Growing the terminal back restores the screen,
filters, selection, and any open dialog or editor. Longer lists and details
scroll. `kitia web` shrinks its font to keep this size.

The colors of the title move when the dashboard starts, and stop after 5 seconds
without a key, a paste, or a click, so that an idle dashboard uses almost no CPU. The
next one moves them again, wherever the click is. The wheel, a resize, and a reload of
the page in `kitia web` do not.

Preview uses the same panel: `Display` lists source, audit,
and tree controls; `Navigation` lists pane focus, pagination, and close
controls. The panel reserves its full height before pane pagination is sized.
These presentation changes do not change CLI command syntax, options, output
contracts, or audit semantics.
Human-readable CLI tables also adapt to terminal width; piped output retains
complete values.
The dashboard is the interactive resource-management interface. CLI-only
`validate` and `doctor` provide strict catalog validation and environment/
installation diagnostics for terminal automation; `--json` provides stable
machine-readable discovery and maintenance reports. These automation and
diagnostic commands intentionally have no dashboard equivalents.
Collection import/export remain CLI-only because they require explicit file
paths and optional signing keys or trust decisions; dashboard catalog transfer
is intentionally limited to catalog configuration, not resource collections.



Dashboard inventory includes known install locations for skills, agents, and
instructions. Files without a Kitia installation record appear as unmanaged
artifacts and can be explicitly removed after confirmation; they are not
updated or uninstalled as managed resources.
Catalog shows unmanaged artifacts by default. Use the **Hide unmanaged** /
**Show unmanaged** button beside the scope switch or press `H` to toggle them.
The setting applies to all kinds and scopes and combines with the other Catalog
filters. It changes only the result list and selection, not inventory totals,
installed files, or the output of the CLI.

In installed Catalog, `Tab` starts at the tab bar, where `←`/`→` change section,
then visits the scope switch, **Hide unmanaged**, the search and filters, the
toolbar, the actions of the selection, and the list as one stop. `D` hides or
shows the details, `K`, `C`, and `L` cycle the Kind, Catalog, and License
filters, `U` updates the selection, and `Delete` uninstalls it or removes an
unmanaged copy; `Backspace` does too once the search query is empty. The default
order lists unmanaged copies first, then tracked resources by catalog, kind, and
ID; **Sort by** also offers Name and Kind. Search, filters, sort, selection,
details, and unmanaged visibility are kept while you visit other pages.
Switching between User and Project clears the search, filters, sort, and
selection.

In the dashboard, new skill and agent installs default to **User**. Open
**Scope** to see **User** first and choose **Project** if needed. If the
selected scope cannot be scanned, Install Options shows the inventory error
and blocks review for that scope. Instructions have a read-only Project scope.
The CLI still defaults to project scope.

In Install Options, **Destinations** looks like a Catalog filter but
accepts multiple values. Open it with a click, `Enter`, or `Space`. Use the
arrows to move through the menu and `Space` to toggle an
available destination; already installed copies are marked and cannot be
selected. `Esc` or an outside click closes the menu without clearing choices.
`Tab` closes it and moves to the next control. Project and user selections
are independent. Click **Validate** to open confirmation with the full paths,
**Replace** to review a revision replacement, or **Cancel** to return to the
originating Catalog or Add view. These buttons also work with `Tab` and `Enter`
or `Space`; `Esc` cancels when no menu is open. Validate and Replace do not
execute anything until confirmed. After installing, Catalog keeps
the active filters and selected resource.
A key pressed with Alt answers no question of the dashboard and starts no action, such as
updating every resource. Terminals send `Escape`
followed at once by another key in the same way, so that key is ignored too.
Before you can see a question, a key or a click does not answer it; only `Escape` and
`Ctrl+C` act, and leave it. For that, the dashboard asks the terminal for a cursor position
report after it draws the question, and takes no answer until the report comes. This also
holds in the browser, and when a slow connection separates your terminal from the
dashboard, with two exceptions:

- **A terminal multiplexer on the remote machine**, such as tmux or GNU Screen, sends the
  report itself as far as we know, before your own terminal shows the question. What you
  type ahead over a slow connection can then still answer it. This was reproduced with a
  stand-in that answers in this way, not with a real multiplexer.
- **A terminal that never sends a report** gets its first question answered after about
  5 seconds. From then on, a key counts as soon as the question is drawn.

What you send once a question is shown is an answer, however soon, and so is a key that you
still hold. A double click does not accept two dialogs in a row where the second one removes
files for good, approves a command of Claude Code, uninstalls a plugin, or imports catalogs:
its button is not where the previous one was. A double click on a commit in the list of
revisions is not covered: it can choose the commit and accept its update. The update to a
chosen commit starts on **Cancel**, which `Enter` then takes.
Update and uninstall confirmations show the tracked destination paths. The final
review of the dashboard also names the source catalog, resource,
and repository, the source revision (marked as selected, with the catalog pin
unchanged, when it was chosen from history), and the target root.
Instructions remain project-scoped. In Add, `F` enters
search mode; while searching, all typed characters—including `T`, `S`, `L`, `Q`,
`I`, `M`, and `?`—are query text, and no page shortcut acts. `↑`/`↓` still move
the selection, while `PgUp`/`PgDn` do not scroll the details. `Enter`, `Tab`, or a
click on a control ends the search and keeps the query. `Esc` while searching
clears the query and License filter, preserves Catalog and Kind, and stays in
Add. Outside search mode, `F` starts search, `C`/`K`/`L`/`T`/`S` cycle catalog,
kind, license, tag, and status, and `O` cycles the sort order. Search and all
filters intersect when selecting visible resources, and changing the query or a
filter selects the first result. License matches as `--license` does: `MIT` also
lists `MIT OR Apache-2.0`. It offers the values that can match the active Catalog
and Kind, and changing either one resets License to `ALL`. Each
filter also opens a menu under its control with a click, or with `Enter` or
`Space` once it has `Tab` focus: arrows move, `Enter` or `Space` chooses, `Esc`
or an outside click closes it without a change, and `Tab` closes it and moves to
the next control. Reopening Add restores the query, filters, sort, and selection
for as long as the dashboard runs.
Installed Catalog search matches every
space-separated term, in any order and ignoring case, against the scope,
catalog, kind, ID, name, status, description, and issue codes and paths.
Each installed Catalog filter menu offers only the values that the other filters
leave listed. `K` and `L` cycle through the same values as their menus; `C`
cycles the catalogs of the selected kind. All filters intersect with the search
text. `Esc` from Catalog search clears only the text query; it preserves Catalog,
Kind, License, and unmanaged visibility. While search is active, `L` and `H` are
query text.
`V` on a skill opens its pinned commit history.
Choosing a commit in Add applies that full SHA to this install only; choosing
one in installed Catalog applies it to the confirmed update. Neither
changes the catalog pin. `D` toggles the selected resource's details panel.
Add `P` previews the selected pinned source and reports
deterministic audit findings and coverage in the same screen's audit pane,
replacing the separate Audit action. Catalog skills, agents, and instructions
use the same source-first layout and independent pane navigation. If no audit
result was returned, the audit pane explicitly says
`Audit report unavailable; no result was returned.`; an absent report is not a
clean audit. Dashboard installations always audit pinned source content first
and are blocked on findings or incomplete coverage; audit results
are warnings, not a safety guarantee. These interactive presentation changes do
not change CLI command syntax, options, output contracts, or audit semantics.
Selected-resource details expose license status and, when source provenance is
available, the pinned repository/path/commit. Missing license metadata is shown
as undeclared; incomplete pin metadata may show as unknown. An installation
records the license in its lock as `license_status`, and each update refreshes it.
Installed Catalog shows the license that the catalog tells, or the recorded one
once the catalog no longer lists the resource. A lock written without a license
stays valid. The License filter of installed Catalog matches as in Add.

In installed Catalog, `INSTALLED FOR` lists the destinations matching the selected
artifact's recorded or detected paths, including unmanaged copies in recognized
locations. The field is omitted if none of its paths match an installation
destination. The paths themselves remain visible in `INSTALLED PATH`.

Installed Catalog selection details show a `CATALOG` label for tracked artifacts with
source-repository metadata. Custom user catalogs include the folder selected by
the saved path mapping, such as `MattPucock[engineering]`. Browse keeps catalog
identity in both its `CATALOG` column and selection details. Untracked artifacts
and managed records without a source association display `-`.

In Catalog, use **Refresh inventory** (`R` in the dashboard) to rescan both
project and user installations without changing their files or refreshing catalog indexes.
The CLI equivalent is a dashboard whose output is piped, for example
`kitia dashboard | cat`, which prints the inventory.
**Update all** below the filters updates only managed skills marked **Update
available**, regardless of display filters. It covers both scopes in the
dashboard (`Shift+U`). It does not override
local conflicts or refresh catalog indexes. Use `kitia update --available-skills`
for the CLI equivalent in the project scope, or pass `--scope user` for the
user scope, with `--yes` in a script. `--dry-run` prints a plan; `--force` is not supported
with this selector. Plain `kitia update` also updates managed agents and
instructions.
From installed Catalog, `U` updates the selection and `Delete` uninstalls it or
removes an unmanaged copy. Use `A` to open Add from Catalog and `G` to open Manage Catalog. There, `A`
adds a catalog, `P` opens the preset picker for Anthropics, Matt Pocock, GitHub
Awesome Copilot, or Blender Skills, `Delete`
removes the selected catalog, `E` edits its name, repository, setup mode and
custom paths, `R` refreshes the selected catalog, `Shift+R` refreshes all catalogs,
`Shift+I` opens a multi-line JSON text area for import, and `X` copies the
current configuration to the system clipboard. Removal preselects the selected
catalog and asks for confirmation. A refresh shows a working dialog and then the
number of resources indexed; `S` shows the failures.
In the preset picker, which shows each repository, use `↑`/`↓` to choose a
catalog, `Enter` to add it, and `Esc` to cancel.
Paste a complete JSON object in the version-1 registry format (`catalog_version`,
`sources`) and press `Ctrl+S` to review its catalog list.
Use `↑`/`↓` to navigate, `Space` or `Enter` to toggle a catalog, then press
`Ctrl+S` again to import the selected entries. Existing names or repositories
are marked and excluded from the selection; use `Esc` to return to the pasted
configuration or cancel.
Clipboard export requires the platform clipboard utility (`pbcopy`, `clip`,
`wl-copy`, or `xclip`).
The management screen compares each local index's commit with its repository's
default-branch HEAD; unreachable repositories keep their cached resource
count, and show `UNKNOWN`.
Refresh updates metadata indexes only; use `U` in installed Catalog to update
installed resources.

The edit dialog is prefilled from the selected catalog. In custom mode, use
`↑`/`↓` to select a path, `Delete` to remove it, `A` to add a file or directory,
then `Enter` to save and rebuild its index. Editing does not change installed
resources; use `U` in installed Catalog to update an installed resource.

Custom user catalogs accept repository-relative files or directories. A skill
mapping can point to one skill directory containing `SKILL.md` or to a parent
directory containing multiple nested skills. Agent and instruction mappings can
point to a Markdown file or a directory of Markdown artifacts. Resource IDs are
derived from skill directory names or Markdown filenames.

Inventory labels use the saved mapping path, not the resource ID. A directory
mapping uses its basename when it directly contains resource folders; if a
mapping covers skills nested at least two folders below it, each resource is
grouped by the first folder below the mapped directory (so a `skills` mapping
labels `skills/engineering/review` as `Catalog[engineering]`). A skill
directory mapping uses that directory's name; a mapping ending in `SKILL.md`
uses the containing category folder for a nested skill, falling back to the
skill folder when there is no category level. An agent or instruction file
mapping uses the file's containing directory. The most-specific path mapping
for the resource kind wins. An explicit mapping ID matches only resources with
that ID, even when other resources share its source path; it does not rename
the folder label. If configured folders share a basename, the shortest
trailing path that distinguishes them is shown inside the brackets within the
same resource kind. Basic catalogs, custom resources without a matching saved
mapping, and catalogs whose saved custom configuration is unavailable retain
the plain catalog name.


For automation, specify the kind and source catalog when selecting a
user-managed resource: `install skill <id> --catalog <source-name>`. Adding
catalog content can make an unqualified ID ambiguous. Unknown kinds are never
reinterpreted as another kind.



### Confirmation and scripts

For a skill, an agent, or an instruction, `install`, `update`, and `uninstall` print a
review and ask for confirmation. The review names the target root, the source revision,
the files to change, the files that Kitia keeps, and the local changes that `--force`
replaces. `--yes`, or `-y`, prints the same review to standard output and applies the
change without asking, also when `install --ref` replaces a tracked copy. It does not
replace `--force`: a local conflict, files of another resource, or a requested audit
that blocks still stop the command, before any review is printed.

A question needs a terminal on both standard input and standard output. Without one and
without `--yes`, the command changes nothing, names `--yes` in its error, and exits
with `1`. A `--dry-run`, and a command with nothing to change, print no review and ask
nothing.

`-y` is the only short option besides `-h`. Native plugins, marketplaces, and
contributions refuse both forms: they always ask in a terminal.

## User-registered catalogs

In Manage Catalog, `A` adds a user catalog by asking for a name, an HTTPS GitHub
URL, and a setup mode (chosen with `←`/`→`), then, for Custom, a list of kind
and path entries; each step is checked before the next one. `Delete` removes the
selected catalog after confirmation. A preset is saved, from the CLI or the
dashboard, as `Anthropics`, `matt-pocock`, `github-awesome-copilot`, or
`blender-skills`.
The dashboard indexes the repository before saving an added
or edited catalog, including one added from a preset, and saves nothing when that
fails; it reports the number of resources indexed. A rename
drops the index and clone kept under the former name. Removal in a dashboard
deletes the definition, the index, and Kitia's clone of the repository. Installed
artifacts from that source stay in place.

- **Basic** discovers nested `skills/**/SKILL.md` entries and Markdown resources
  in `agents/`, `.agents/agents/`, `.claude/agents/`, `.github/agents/`,
  `.copilot/agents/`, `instructions/`, `.agents/instructions/`, `.claude/rules/`,
  and `.github/instructions/`. Agent and instruction IDs come from the basename.
  Basic and Custom also discover supported native marketplace manifests at
  the repository root or the applicable native metadata path, independently
  of the standalone resource mappings. Instructions without scope frontmatter
  apply globally (`["**"]`); `apply_to`, `applyTo`, or `paths` narrows that scope.
  For standalone artifacts, **Custom** indexes only user-added entries with
  an explicit kind and repository-relative path. Skills use the directory
  containing `SKILL.md`; agents and instructions use a Markdown file. IDs come
  from the basename.
- **Frontmatter** that is not strict YAML, such as `description: Use when: it breaks`,
  does not exclude a skill or an agent: its `name`, `description`, and `license` are
  read line by line, and nothing else. Without a `name` and a `description`, the
  refresh of the whole catalog fails and keeps the previous index. The frontmatter
  of an instruction must be strict YAML, because it decides where the instruction
  applies; otherwise the refresh fails too. Preview, audit, and installation use the
  file as it is.

The dashboard inventory scans the project and user installation locations
listed above, plus `.agents/agents/` and `.agents/instructions/` for unmanaged
discovery only. Files without a Kitia installation record appear with catalog
`-` and status `unmanaged`; Kitia does not update or uninstall them as managed
resources. Their detected paths appear in the description. A `SKILL.md` directly in
a skills directory is not a skill. A directory whose name starts with a dot, at any
depth below one of these locations, belongs to the client, such as `.trash`,
`.staging`, or `.system` in a skills directory. Kitia does not list, remove, or
propose the skills, agents, and instructions in it, also when you gave the directory
its name: rename it without the dot to manage its content. A hidden link to a directory
is ignored in the same way, and never followed. The rule covers directories, not files:
a hidden Markdown file directly in an agents or instructions directory, such as
`.draft.md`, is still listed. Any other symbolic link in an agents or instructions
directory stops the inventory with an error. A resource that Kitia
installed is not affected, as no identifier it installs starts with a dot, and neither
are the hidden files of a visible skill, which are removed with it. Catalog
repositories are read in full, hidden directories included: their authors publish
skills there, as in `skills/.curated/`. The dashboard refuses to remove an unmanaged copy
through a symbolic link, or a directory that holds a file tracked by Kitia, whatever
the case of its name. It reads the files before the first of its two questions, and
again after the second answer: it removes nothing if they differ.

`kitia catalog add <name> <https-github-url>` performs Basic setup without the
dashboard. Both paths clone the repository into `source-catalogs/repositories/`
under `~/.config/kitia/` (or `$KITIA_CONFIG_DIR`) and pin the index to its
current commit. The registry and indexes hold only metadata and user path
mappings; artifact bodies stay in the repository and its clone. Kitia reuses a
clone only when its stored origin is exactly the configured repository URL: a Git
`url.<base>.insteadOf` rule still applies to network access without affecting
that check, while a clone with another or an additional origin URL is refused
with `origin does not match`.
Each source is independent; `catalog list` displays user-managed sources, and
`catalog remove <name>` removes a user source definition, its index, and Kitia's
clone of the repository, so the name can be registered again for another
repository. It does not remove already-installed artifacts; tracked
installations can still be removed with `uninstall <kind> <id> --catalog <name>`.
`catalog add` and `catalog import` also replace any clone left under the name of
the catalog they register.

`kitia catalog export <file>` writes the version-1 catalog registry
(`catalog_version`, `sources`), including Basic/Custom modes and path mappings,
without repository contents. The dashboards export and import the same format;
other shapes, including `{version, catalogs}`, are refused.
`kitia catalog import <file>` refuses a file larger than 2 MiB, and the dashboard
refuses a larger pasted text. It validates the complete file and merges its
definitions into the current registry. Entries that conflict with an existing
catalog name or repository are skipped individually; non-conflicting entries
are imported. Changes of the registry made at the same time wait for each other, and
a registry that is a symbolic link stays one; when the file it leads to is missing,
the change is refused. Repositories compare without case, a trailing slash, or `.git`.
CLI output and the dashboard import summary identify added and ignored catalogs,
including the reason each entry was skipped; the dashboard summary also lists
refreshed catalogs with their resource counts. The import
refreshes newly added sources automatically. Refresh failures do not roll back
the saved definitions; they appear in the CLI/dashboard summary, and the CLI
exits nonzero if any new index could not be fetched. Retry with
`kitia catalog refresh --all`. Invalid catalog definitions reject the import
before registry changes.

### Resource collections

`kitia collection export <file> <catalog:kind:id...> [--signing-key <private-pem>]`
writes a version-1 resource-selection manifest for explicitly selected resources.
Each catalog reference includes its configured HTTPS GitHub repository and
mapping, full commit SHA, and each resource's kind, ID, repository-relative path,
and metadata. The manifest contains no upstream resource content. The optional
`--signing-key` reads an Ed25519 private PEM file and signs the canonical
version-1 manifest before writing it.

`kitia collection import <file> [--trusted-key <public-pem>]` refuses a file
larger than 2 MiB or that is not valid JSON. It validates the entire manifest and
all catalog conflicts before publishing any files. The optional public PEM file
is the importer's out-of-band approved key; the
manifest's `key_id` is its `sha256:` fingerprint (SHA-256 of DER/SPKI public
key bytes), not a key or trust assertion. Signed imports fail closed without
that key, on fingerprint mismatch, or after any signed-content alteration.
Supplying `--trusted-key` requires a signature; unsigned imports remain
compatible when the option is absent.

Signatures use Ed25519 over recursively key-sorted canonical JSON with a
versioned Kitia domain separator. Verification authenticates the approved
signer and manifest integrity; it does not establish resource safety or
independently prove upstream provenance. Import registers the referenced
catalogs and stages minimal pinned indexes for selected resources; publication
uses same-directory staging and rolls back published files on an I/O failure.
Collections contain references only, not offline content. Installation still
retrieves the pinned commit from GitHub; the commit may become unavailable, and
later refresh may advance the index. Import does not fetch or install resources.
[resource collections guide](resource-collections.md).


In the dashboard, **Refresh** starts a refresh for the
catalog it belongs to, and **Refresh all** is a separate toolbar action.
`kitia catalog refresh <name>` refreshes one source, and
`kitia catalog refresh --all` refreshes every user source. A refresh fetches the
current upstream commit and replaces that source's metadata index, including
resource fingerprints; configuration and already-installed artifacts remain
unchanged. The next inventory reads those fingerprints locally. Bulk refresh continues after
individual failures and exits nonzero if any source failed.

Discovery reads user indexes locally. Source resources resolve to the pinned
upstream commit: skills, agents, and instructions are fetched and installed
through Kitia's reviewed managed-file inventory. Multi-file
installs and updates stage all replacements before publication and roll back on
a write failure.


## JSON formats

Machine-readable schemas ship with the package:

- [Discovery arrays](../packages/kitia/schemas/cli-discovery-v1.schema.json)
- [Reports, version 1](../packages/kitia/schemas/cli-report-v1.schema.json)
- [Installation inventory formats and migrations](inventory-migrations.md)

Discovery schema versions are identified by the schema filename; the public
discovery payload remains an unwrapped JSON array. New optional discovery
properties are additive within version 1. Report envelopes include their schema
version in `schema_version`.

Reports and discovery keep their version-1 envelopes and arrays. Source-backed
resource identities include their configured catalog. External-resource
previews include source identity; unknown inventory versions and resource kinds
fail before any file operation.

`list --json` and `search --json` emit a single JSON array on stdout, including
an empty array when there are no results. Aggregate discovery entries include
the configured catalog name and source metadata where available.

`search` orders matches by relevance, prioritizing exact resource-identifier
matches. The relative ranking is part of the user-facing behavior, but score
weights and other internal ranking details are not a CLI contract.

`--license <value>` combines with other `list`/`search` filters. A single valid
SPDX license identifier matches when that identifier occurs anywhere in the
resource's recognized SPDX expression (for example, `MIT` matches
`MIT OR Apache-2.0`). A valid compound SPDX expression matches only the same
stored normalized expression; the filter is trimmed at its ends but is not
internally whitespace-normalized. A value that is not a valid single SPDX
identifier or expression matches the upstream `license_status` exactly against
the trimmed filter. Indexing preserves non-empty upstream `license_status`,
uses `not-declared` when the upstream value is missing or blank, and adds
normalized `license_spdx` only for a valid SPDX expression. An index or a
resource collection saved without `license_spdx` gets it from `license_status`
when it is read, without a refresh. Kitia never infers a missing license.


`check --json`, `doctor --json`, and `install/update/uninstall --dry-run --json`
emit one object with these required fields:

| Field | Meaning |
|---|---|
| `schema_version` | `1` |
| `command` | Requested operation; a source plan uses `install` or `uninstall` |
| `dry_run` | Whether this is an operation preview |
| `status` | `ok`, `attention`, or `error` |
| `resources` | Identities (`kind`, `id`, and `catalog` when source-backed), with `current`, `attention`, or `planned` status |
| `actions` | Planned action, target-relative `path` (or null), and resource identity (or null for shared inventory work) |
| `warnings` | Diagnostics containing a `code` and human-readable `message` |
| `messages` | Human-readable context; never parse this to determine behavior |
| `errors` | Diagnostics containing a `code` and human-readable `message` |

Check resource records include `issues` with `code` and affected `paths`.
Current issue codes are `MISSING_FILES`,
`LOCAL_MODIFICATIONS`, `REMOVED_FROM_CATALOG`, `DEPRECATED`,
`UPDATE_STATUS_UNKNOWN` and `UPDATE_AVAILABLE`.
Doctor reports additionally include `checks` with `id`, `status`
(`ok`, `warning`, `error`, `skipped`) and `message`. Older releases also
reported a `gh-skill` check; skills use Git, so it no longer exists.
Reports for an explicit `--scope` additionally include `scope` and the absolute
`target` root. Action paths remain relative to that root on every platform.
Older releases used `delegate_install` and `delegate_update` actions with
`command.program` and `command.args`. Standalone reviewed-file plans no longer
use those actions.
Standalone planned actions are `install`, `overwrite`, `unchanged`, `remove`
and `forget`. `forget` removes tracking for an already missing entry point and
has a null path.

Argument and execution errors in JSON mode also use the versioned report
envelope. Partial discovery is different by design: stdout remains an array,
stderr contains JSON warning records, and the command exits with `1`.
Ordinary report diagnostics are inside the report; child-process/runtime
diagnostics may still appear on stderr.

Resource, issue and action array order is not an execution contract. Match
records by identity, code or path rather than by position. A plan is not a
transaction or permission to manipulate files directly; run the CLI operation
so its ownership, conflict and path checks remain in force.

## Exit codes and errors

| Operation | Success | Attention required | Execution/argument failure |
| --- | --- | --- | --- |
| Human-readable `check` and `doctor` | `0` | `1` | `1` |
| JSON `check` and `doctor` | `0` | `2` | `1` |
| Lifecycle preview, as text or JSON | `0` | N/A | `1` |
| Discovery | `0` | `1` for incomplete sources | `1` |
| Other commands | `0` | N/A | Nonzero |

If an install finds another file in its destination, Kitia reports the conflict
and does not overwrite it without `--force`.

A doctor finding such as an unavailable executable is a diagnostic result
requiring attention, not necessarily a failure to execute doctor itself.

Defined codes include `INVALID_ARGUMENT`, `RESOURCE_NOT_FOUND`,
`AMBIGUOUS_RESOURCE`, `LOCAL_CONFLICT`, `AUDIT_BLOCKED`, `CATALOG_UNAVAILABLE`,
`OPERATION_LOCKED`, `STALE_OPERATION_LOCK`, `OPERATION_LOCK_CHANGED`,
`UNSUPPORTED_INVENTORY_VERSION`, `UNSUPPORTED_CATALOG_VERSION` and
`UNSUPPORTED_RESOURCE_KIND`.
Other catalog failures use `CATALOG_ERROR`; system failures can retain their
system code. Consumers must handle unknown error codes as errors, without
depending on the wording of `message`.

Commands that write files have no JSON mode, so a refused or interrupted
operation reports its lock failure as text and exits with `1`. `doctor --json`
reports a lock left on the target as an `OPERATION_LOCKED` warning, or
`STALE_OPERATION_LOCK` when the process that created it has exited.
`OPERATION_LOCK_CHANGED` means that the lock was replaced while an operation
ran: its files are written, and it appears only as a text error.

A targeted lifecycle preview fails when the catalog it needs cannot be read.
`check`, discovery and bulk updates warn with the same code instead:
`CATALOG_UNAVAILABLE`, `UNSUPPORTED_CATALOG_VERSION` or
`UNSUPPORTED_RESOURCE_KIND`. Lifecycle previews
can also warn with `WARNING` (a license to check), `LOCAL_MODIFICATIONS` (`--force` would replace or remove local changes) and
`CATALOG_RESOURCE_MISSING` (a bulk update skips a resource that left its
catalog). An audited install that would be refused is an `AUDIT_BLOCKED` error, with
exit code `1` and the findings in `messages`.

`doctor --json` repeats its failed checks in `warnings` and `errors`. Their
codes include `NODE_UNSUPPORTED`, `GH_UNAVAILABLE`, `MISSING_FILES`,
`LOCAL_MODIFICATIONS`, `INSTALLATION_LOCK_INVALID` for an unreadable inventory,
and the unsupported inventory codes above.

## Compatibility rules

Within report version 1:

- Do not remove a required field, change its type or meaning, or change the
  defined status/exit-code meanings.
- New optional fields are additive. Readers ignore fields they do not use.
- Kind, catalog, action, issue-code and diagnostic-code strings are extensible.
  Consumers must handle an unknown value explicitly rather than assuming a
  fixed exhaustive list.
- Resource content, metadata text and the number of discovery results are not
  frozen API data.
- A breaking JSON format requires a new schema version and an explicitly
  selected new format or a documented major CLI migration. There is currently
  no second report format. Never silently wrap existing discovery arrays.
- Removing commands/options, changing defaults, or changing existing option
  semantics requires a documented major CLI migration. Adding an opt-in
  command or option is additive.

The schema version covers the wire format; the package version covers the
implementation. Pin a full Git commit when callers need a reproducible CLI version.

## Catalog and inventory compatibility

Inventory schema and migration details are documented in the
[inventory migration guide](inventory-migrations.md). This contract only
defines the CLI-visible behavior: unsupported inventory versions require
explicit migration; unsupported resource kinds fail before any file operation.
Unsupported catalog versions are reported explicitly.
Discovery can preserve other available sources with a nonzero exit status;
operations requiring an unsupported source fail. Use a compatible CLI instead
of treating a newer format as corrupt.

Filesystem safety rules still apply after migration: legacy skill discovery
reads only `<skill>/SKILL.md` directly below each recognized skill directory,
does not recursively inspect skill auxiliary content or `node_modules`, and
checks symlinks at entry points, managed destinations and inventory-tracked
paths. These protections cannot retroactively change older binaries already
distributed.

## Regression gate

`pnpm --filter @grasdouble/kitia run test:contract` exercises the CLI
executable in isolated synthetic catalogs, validates complete JSON reports against
the schemas and compares stable fields against committed version-1 expectations. Human-readable text
and object/array ordering are deliberately not frozen.

Historical version-1 inventories are read from committed fixtures rather than
created by the current writer. Future-version and unsupported-kind scenarios
verify that files remain byte-for-byte unchanged even when `--force` is used.
The suite is included in `pnpm test` and therefore in the existing Node.js 26
Linux/macOS/Windows CI matrix.

Do not update a baseline merely to make a regression green. Explain whether a
change is additive or breaking, preserve old behavior where promised, and
update the contract/version/migration deliberately when a break is necessary.
