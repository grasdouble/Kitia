# CLI, TUI, and local web feature matrix

This matrix tracks what is implemented in this checkout, not what has shipped or passed platform acceptance. **CLI** means Kitia commands; **TUI** means `kitia dashboard`; **Web** means the packaged local browser interface started with `kitia web`. The public website and its simulated demos are not part of the matrix.

- **Yes**: available in this interface. A cell may name the command or control.
- **Partial**: available with the stated limitation or through an indirect workflow.
- **Missing**: no equivalent is exposed; this is a gap to assess, not a commitment to implement it.
- **N/A**: intentionally interface-specific. The reason belongs in the Notes column.

## Inventory and discovery

| Feature | CLI | TUI | Web | Notes |
| --- | --- | --- | --- | --- |
| Responsive workspace navigation | N/A | N/A | Yes — sidebar on desktop, top navigation on narrow screens | Browser-specific presentation; commands and terminal navigation are unchanged. |
| Sleeping mascot and loading status | N/A | Yes — startup, previews, revision history, resource changes, catalog operations, contribution, and visible checks | Yes — initial views, previews, revision history, resource changes, catalogs and maintenance | Contribution keeps the dashboard header visible while loading. Background catalog checks do not block navigation. Web animations respect reduced motion. Package updates themselves run after the interactive session closes and report progress in the launch terminal. CLI commands keep their existing progress output. |
| Project and User inventory, with installation status and issues | Yes — `check --scope` | Yes — Inventory | Yes — Inventory, User by default | Update availability is computed offline from installed content and the last catalog refresh for skills, agents, and instructions. CLI checks one scope per invocation. The web scope switch and totals list User before Project. |
| Manually rescan installed artifacts | Yes — rerun `dashboard --non-interactive` | Yes — Refresh inventory below the filters, or `R` | Yes — Refresh inventory below the filters | Rescans Project and User without changing installed files or fetching catalog indexes. Dashboard filters and shortcut hints stay visible during startup and rescans; short terminals show fewer hints when space is limited. |
| Interactive inventory search and kind, catalog, and license filters | Partial — `check --catalog` | Yes | Yes | CLI `list` and `search` operate on catalogs, not on installed artifacts. |
| Select a resource to view its details | N/A | Yes — keyboard selection | Yes — click any cell in the row or activate the resource name with the keyboard | Applies to Inventory and Browse resources, for every artifact kind. |
| Hide or show unmanaged artifacts without changing totals | N/A | Yes — Unmanaged filter or `H` | Yes — Show unmanaged resources | Hidden by default for all kinds and scopes in both interactive inventories. CLI `check` still reports unmanaged artifacts. |
| Inspect installed files and local audit results | Missing | Yes — Inventory preview with a searchable, selectable file tree and source line numbers | Yes — Preview / audit with a collapsible tree and file-type icons | CLI `preview` reads the pinned source, not the installed copy. Both interactive interfaces group files by directory for every resource kind. The dashboard adds keyboard file search, source line numbers, and mouse focus for the Source and Audit panes when both are visible. |
| Browse catalogs with search, kind, catalog, and license filters | Yes — `list`, `search` | Yes — Browse resources | Yes — Browse resources | Catalog discovery reads configured indexes. |
| Filter catalog results by tag or status | Yes — `--tag`, `--status` | Missing | Missing | Interactive details can show metadata; there are no dedicated tag or status filter controls. |
| Inspect pinned source and its audit report | Yes — `preview --audit` | Yes — Browse preview with a searchable file tree and source line numbers | Yes — Preview / audit | Audit checks are deterministic but do not guarantee resource safety. In the dashboard's Inventory and Browse previews, scrolling the tree keeps the open file; click or press Enter to open another. |
| Browse the commit history of a resource's entry file | Yes — `versions` | Yes — Revisions (`V` in Inventory and Browse resources) | Yes — Revisions | Inventory lists the shortcut when the selected managed resource has a Revisions action. Supports skills, agents, and instructions. For skills, history is for `SKILL.md`, not companion files. |

## Installation and maintenance

| Feature | CLI | TUI | Web | Notes |
| --- | --- | --- | --- | --- |
| Install the catalog pin with one or more destinations | Yes — `install --destination` | Yes — Install options | Yes — Install options | Skills and agents support Project and User; instructions are Project-only. CLI defaults to Project; TUI and Web default to User for skills and agents. |
| Choose a revision for install or replacement | Yes — `install --ref`, `update --ref` | Yes — Revisions | Yes — Revisions | Interactive interfaces select listed commits. Replacing a tracked revision preserves its destinations and does not move the catalog pin. |
| Audit the source before a new installation | Yes — `install --audit` | Yes — required | Yes — required | An audited install blocks on findings or incomplete coverage. Inventory updates are not new audited installs. |
| Update one managed resource | Yes — `update <kind> <id>` | Yes — Inventory | Yes — Inventory | In the selected scope, skills use GitHub CLI to update to the latest upstream version, releasing the install pin when an update is applied. Agents and instructions use the catalog pin. |
| Preserve Git executable permissions on tracked source skill files | Yes | Yes | Yes | Applies on macOS and Linux when an install, revision replacement, or update writes the skill. GitHub must be reachable to verify the exact installed tree. Existing copies are not repaired by a no-op update; back up local edits and reinstall if no update is available. Windows does not track POSIX executable permissions. Source agents and instructions are installed as Markdown documents, not executable files. |
| Track the exact installed catalog skill payload | Yes | Yes | Yes | Locks include all safely installed regular files from the selected Git tree, including shipped dotfiles and ignored files. Retained local-only data stays out of the lock and survives uninstall. Reinstall and update replace the selected copy's fingerprints; a no-op update repairs a legacy lock only when the installed payload can be verified without changing local files. Agent and instruction locks still track their mapped Markdown files in full. |
| Update all managed resources in a scope in one operation | Yes — `update` | Missing | Missing | The interactive bulk action below is limited to skills marked Update available. |
| Update only skills marked Update available | Yes — `update --available-skills` in the requested scope | Yes — Inventory: Update all (`Shift+U`) in Project and User | Yes — Inventory: Update all in the active scope | The button shows the number of eligible skill installations in its scope, independent of display filters, and remains visible but disabled at zero. Updates tracked destinations without overriding local conflicts or refreshing catalog indexes. Current, unmanaged, and attention-required skills, agents, and instructions are excluded. |
| Uninstall a managed resource | Yes — `uninstall` | Yes — Inventory | Yes — Inventory | Applies to tracked destinations; locally modified files are protected by default. |
| Remove an unmanaged artifact | Missing | Yes — two confirmations | Yes — two confirmations | CLI `uninstall` requires a tracked resource; `--force` is not a standalone unmanaged removal command. |
| Retry a recoverable local update conflict | Yes — `update --force` | Yes — confirm retry | Yes — confirm listed files | The web retry binds consent to the reviewed file contents and refuses provenance or ownership conflicts. |
| Retry a GitHub CLI overwrite for one reported skill destination | Partial — `update --ref … --force` | Yes — confirm retry | Yes — confirm retry | Only explicit revision replacements can require the GitHub CLI install overwrite. Ordinary skill updates do not use that retry. |
| Dry-run a lifecycle operation and export a machine-readable plan | Yes — `--dry-run --json` | N/A | N/A | CLI automation; interactive review dialogs are not executable plans. |
| Choose an arbitrary project directory for an operation | Yes — `--target` | N/A | N/A | Interactive sessions are fixed to the launch project and the user's home directory. |

## Catalogs and sharing

| Feature | CLI | TUI | Web | Notes |
| --- | --- | --- | --- | --- |
| List, add, or remove configured catalogs | Yes — `catalog list`, `add`, `remove` | Yes — Manage catalogs | Yes — Catalogs | Removing a definition does not uninstall its artifacts. |
| Add from a catalog preset | Yes — `catalog add` preset commands | Yes — Presets | Yes — Presets | Presets supply repository and discovery defaults. |
| Create a Custom catalog with path mappings | Partial — `catalog import` | Yes — Custom setup | Yes — Custom setup | CLI direct `catalog add <name> <url>` uses Basic setup; import accepts Custom definitions. |
| Edit a configured catalog in place | Missing | Yes | Yes | There is no CLI `catalog edit` command. |
| Inspect index freshness without refreshing | Missing | Yes | Yes | Interactive views compare the local pin with upstream HEAD and report unavailable results. |
| Refresh one or all catalog indexes | Yes — `catalog refresh <name>` or `catalog refresh --all` | Yes — selected catalog: Refresh (`R`); toolbar: Refresh all (`Shift+R`) | Yes — row: Refresh; toolbar: Refresh all | Both interactive actions start directly. In the TUI, the loading dialog leaves the Shortcuts panel visible. Refresh updates indexes for skills, agents, and instructions without changing installed files. |
| Propose an unmanaged artifact to a configured catalog | Yes — `contribute`, with `--preview-only` for read-only preparation | Yes — Inventory, with a searchable file tree, numbered source preview, and a confirmation dialog | Yes — Inventory | GitHub only, for detected skills, agents, and instructions in either inventory scope. In the TUI, scrolling the tree keeps the open file; click or press Enter to open another. Inclusion and exclusion update locally and are validated on Continue. Both interactive interfaces can restore manual exclusions; automatic exclusions stay enforced. Requires a discovery directory or Basic layout, verified visibility, and confirmation. The commit and PR share a Conventional Commit title. The public demo does not publish. |
| Propose local changes to an installed artifact's source catalog | Yes — `contribute --installed`, with `--preview-only` | Yes — Inventory: Propose local changes | Yes — Inventory: Propose local changes | GitHub only. The recorded repository and path are fixed. The sole changed copy is selected automatically when all copies can be inspected; otherwise choose explicitly among verified changed copies. Non-interactive previews use `--copy` to choose. Skills include verified edits and deletions of shipped files, including dotfiles and ignored files. Skill additions ignore `node_modules/`, `.DS_Store`, and `__pycache__/` by default; the skill's own `.gitignore` rules can override defaults for visible additions. New hidden paths stay excluded except eligible `.gitignore` files. Older locks without a fingerprint still support provable `.gitignore` deletions. Agents and instructions affect one mapped file. Skills and agents support Project and User; instructions are Project-only. Instruction body edits work in both destinations; scope edits require the Claude copy. The public demo does not publish. |
| Import and export catalog configuration JSON | Yes — files | Yes — paste and clipboard | Yes — file or paste and download | TUI and Web allow selective import after review. CLI imports all non-conflicting definitions from the file. |
| Use a mouse in catalog dialogs | N/A | Yes — clickable options and action buttons | Yes — standard browser controls | The TUI still accepts keyboard shortcuts and requires text entry for names, paths, URLs, and pasted JSON. |
| Import and export pinned resource collections, with optional signatures | Yes — `collection import`, `collection export` | N/A | N/A | Intentional CLI-only workflow with explicit paths and trust decisions. Catalog configuration JSON is a different format. |

## Setup, diagnostics, and automation

| Feature | CLI | TUI | Web | Notes |
| --- | --- | --- | --- | --- |
| Reopen the getting-started guide | N/A | Yes — `?` | Yes — Getting started | Interactive only. The TUI and Web share a first-run marker. |
| Show the running version and announce a newer release | Missing | Yes | Yes | There is no standalone CLI `--version` flag; release notices are shown in the interactive interfaces. |
| Update the Kitia package itself | Yes — `self-update` | Yes — reopens the dashboard after success | Yes — starts a new session after success | Eligible global npm or pnpm installs only. Interactive sessions close before updating; Web preserves `--no-open`. The CLI command does not open an interface. |
| Apply an inventory format migration | Yes — `migrate` | Partial — guidance only | Partial — guidance only | Apply and dry run remain explicit CLI operations; there are no historical migrations currently shipped. |
| Strict catalog validation and environment diagnostics | Yes — `validate`, `doctor` | N/A | N/A | Intentionally CLI-only. Interactive inventories still surface relevant errors. |
| Stable machine-readable discovery and maintenance reports | Yes — `--json` | N/A | N/A | The local web API is not a public automation contract. |

## Native plugin packages

See the [native plugin guide](native-plugins.md) for operational choices and
the AI-Kit-Test walkthrough.

| Feature | CLI | TUI | Web | Notes |
| --- | --- | --- | --- | --- |
| Discover native plugins in registered Kitia catalogs | Yes — `list`, `search`, `--kind plugin`, one offer per client | Yes — Browse resources, grouped by verified package | Yes — Browse resources, grouped by verified package | Browse details show per-client native installation and activation state. Reading the catalog or inventory never registers a marketplace. Bundled components remain part of the package. |
| Count indexed catalog resources | Yes — refresh and import summaries | Yes — Manage Catalog and indexing summaries | Yes — indexing summaries | Totals count one resource per standalone artifact and one per grouped plugin package. Offers without a verified package path count separately. CLI `list` and `search` still return individual offers. |
| Preview and statically audit a catalog plugin | Yes — `preview plugin [--audit] [--version <version> \| --ref <sha>]`; `--path` distinguishes same-name packages | Yes — Browse resources, Preview / audit | Yes — Browse resources, Preview / audit | No client selection. Verified in-repository packages only; no native execution or installation. Incomplete coverage is reported. The public demo does not inspect native plugins. |
| Browse catalog plugin history and select a revision for preview | Yes — `versions plugin` | Yes — Browse resources, Revisions (`V`) | Yes — Browse resources, Revisions | Declared package and marketplace versions within 256 first-parent commits ending at the indexed pin. A revision affects inspection only; it does not pin native installs or updates. |
| Inspect installed plugins across native clients | Yes — `check --kind plugin` or `plugin list` | Yes — Inventory | Yes — Inventory | Native state stays separate by client and scope. On macOS and Linux, an unresolved asdf shim can fall back to another native executable. Unavailable output is not treated as empty inventory. |
| Register, browse, refresh, or remove native marketplaces | Yes — `plugin marketplace` | Yes — Marketplaces | Yes — Plugin marketplaces | One selected client per action. An explicitly registered local directory can live under `.agents` if it contains a manifest the selected client accepts. No automatic registration, installation, or activation. |
| Install, update, enable, disable, or uninstall a plugin package | Yes — kind `plugin` or native `plugin` commands | Yes — standard Install Options and confirmation dialogs in Browse resources; native management in Inventory | Yes — Browse resources and Inventory | Supports the [native operation and scope matrix](cli-contract.md#native-plugin-packages). Marketplace registration and installation are separately confirmed. Each mutation targets one client; native approvals still apply. No bulk plugin changes or Kitia revision pins. The public demo does not connect to native clients or expose these actions. |
| Declare Copilot plugin activation for a project | Yes — `install plugin --client copilot --scope project` | Yes — plugin Install Options | Yes — plugin install review | Git working tree settings and GitHub marketplaces only. Copilot resolves activation at session start. Other projects and user activation are unchanged; there is no separate install or version per project. Not available in the public demo. |
| Propose a new or updated marketplace plugin | Yes — `plugin contribute add` / `update`, with `--preview-only` | Yes — Plugins → Marketplaces (`C`) | Yes — Contribute plugin | [Supported marketplace and package manifests](cli-contract.md#contribute-a-plugin-to-a-marketplace) on an unpinned GitHub repository source. Review an editable package's complete file changes and confirm the pull request independently of native client state. Not available in the public demo. |

## Maintaining this matrix

When adding, changing, or removing a capability, update its row in the same change. Review all three interfaces, record applicable scope and artifact-kind limits, and explain any **Partial**, **Missing**, or **N/A** entry. Keep feature availability separate from release and CI status.

See the [CLI compatibility contract](cli-contract.md) for command syntax, destinations, and behavior; the [local web implementation plan](local-web-implementation-plan.md) tracks delivery and package acceptance.
