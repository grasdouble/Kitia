# Changelog

## 6.0.1

### Patch Changes

- 09cff42: Leave the hidden folders of AI clients out of the inventory
  - **User-Facing**
    - The dashboard, in the terminal and in the browser, no longer lists or offers to remove the copies that a client keeps in a hidden folder, such as `.claude/skills/.trash/` or `.staging/`. This applies to skills, agents, and instructions.
    - A hidden link to a folder among agents or instructions is ignored instead of making the inventory fail.
    - `contribute` refuses a copy from such a folder.
    - A skill, agent, or instruction that you put in a folder whose name starts with a dot is no longer listed either. Rename the folder without the dot to see it again.
- 09cff42: Stop the animated dashboard title when nobody uses the dashboard
  - **User-Facing**
    - The title of `kitia dashboard` and `kitia web` stops changing color 5 seconds after the last key, paste, or click, and moves again with the next one. An idle dashboard now uses almost no CPU instead of about a fifth of a core.

## 6.0.0

### Major Changes

- b768424: Rebuild Kitia around one dashboard for the terminal and the browser, with safer installs and updates
  - **User-Facing**
    - Breaking: `install`, `update`, and `uninstall` show a review and ask for confirmation in a terminal. In scripts, add `--yes` or `-y`: the same review is printed, and the change is applied without asking. Without a terminal and without it, they change nothing and fail. Local conflicts, ownership, and requested audits still stop them, and `--force` is still needed to replace a different file.
    - Breaking: `--non-interactive` is removed from every command. Use `--yes` to accept a change, and pipe the dashboard, for example `kitia dashboard | cat`, to print the inventory.
    - Breaking: `install`, `update`, and `uninstall` refuse an ambiguous identifier instead of opening a selector. Add its kind or `--catalog`.
    - Breaking: `kitia web` shows the terminal dashboard in your browser, with the same screens, keys, and mouse, instead of a separate interface. A reload keeps the screen, and a link asks before it opens. Phones and screen readers are no longer supported.
    - Breaking: the dashboard needs at least 140 columns and 50 rows. Below that, it only shows "Terminal too small" until you enlarge the terminal. In the browser, the font shrinks to fit.
    - Breaking: the dashboard has two tabs, Catalog (`I`) for installed resources and Marketplace (`M`) for native plugins. From Catalog, press `A` to browse and add resources (previously `B`) and `G` to manage catalogs (previously `M`).
    - Breaking: JSON dry runs of skills list the files to change instead of GitHub CLI commands. Update scripts that match `delegate_install`, `delegate_update`, or GitHub CLI errors. The version 1 report format is the same.
    - Breaking: a JSON dry run that adds a copy of an agent or instruction at another revision than the tracked ones reports `CATALOG_ERROR` instead of `SHARED_SOURCE_PIN`.
    - Breaking: a catalog configuration larger than 2 MiB is not imported, and a client directory that links into a `.git` directory is refused.
    - Teams: Kitia 5.3.3 cannot update or uninstall a skill that this version installed or updated, so upgrade together. Agents and instructions are not affected.
    - Skills are previewed, installed, and updated with Git, without the GitHub CLI. Only contributions and `doctor` still use it, and `doctor` no longer reports the `gh-skill` check.
    - Use `kitia inspect` to audit one installed skill, agent, or instruction, and `kitia --version` to print the running version.
    - In the dashboard, sort installed and available resources, and filter available ones by tag and status.
    - `update` and `uninstall` keep files that the catalog did not ship, also those that Kitia 5.3.2 or older recorded with a skill, and name them in the review. Updating such a skill can ask for `--force` when its installed revision can no longer be read.
    - `update` restores missing skill files, including `SKILL.md`. An install or update that fails puts the previous files back.
    - `update` without a name continues when a resource has left its catalog or the catalog cannot be read: it names the resource and exits with 1.
    - `install --force` also replaces a different agent or instruction, not only a skill.
    - The dashboard audits updates as well as installations, and refuses one with findings.
    - In the dashboard, a key or a click sent before a question is shown no longer answers it, and a double click no longer confirms a permanent removal. Early input can still answer in tmux on a remote machine or in a terminal that does not report its cursor position.
    - Removing a catalog and replacing a resource with a chosen commit start on Cancel, so Enter alone does not accept them. Keys pressed with Alt answer no question, and pasted text goes to text fields instead of acting as shortcuts in terminals with bracketed paste.
    - Removing an unmanaged resource stops if its files changed after you were asked.
    - Kitia keeps a local clone of each catalog repository in its configuration directory. Removing the catalog deletes it.
    - A skill whose folder name Kitia cannot install no longer makes its whole catalog fail. Refresh errors name the file by its path in the repository.
    - A catalog configuration file that is a symbolic link stays one, and simultaneous catalog changes no longer overwrite each other.
    - The dashboard still shows the license of an installed skill after its catalog is removed. Skills installed earlier show it once they are updated.
    - Contributions also block passwords in URLs and unquoted values that look like secrets in files. Obvious placeholders such as `your-api-key-goes-here` no longer block.

### Minor Changes

- 9d1a397: Manage Catalog can search and sort configured catalogs
  - **User-Facing**
    - Search catalog names and repository URLs, and sort by name, freshness status, resource count, or installed count across Project and User.
- 9d1a397: Manage native plugins and marketplaces across Kitia
  - **User-Facing**
    - Browse and manage native plugins from Claude Code, GitHub Copilot CLI, and Oh My Pi in the CLI and the dashboard, using User or Project scope where supported. Changes always ask for confirmation in a terminal.
    - Discover marketplaces from configured catalogs, register them across selected clients with per-client results, and browse shared offers grouped by marketplace and client.
    - Review provenance and exact targets before installing, updating, or enabling plugins. Preview and audit packages, including pinned commits and repository subdirectories, without installing or running them.
    - Installing a plugin whose marketplace is not registered asks you to confirm both before anything changes. Commands that Claude Code asks to approve are shown in full.
    - Activate Copilot plugins for one Git repository without changing user activation or other projects.
    - Propose plugin package changes to configured GitHub marketplaces by reviewing exact file changes before creating a pull request.
    - Change marketplace registrations without changing plugin scopes; Kitia edits only Claude user registrations and leaves project and local registrations untouched.
    - Before you uninstall a Claude Code plugin, Kitia warns that its saved data can be deleted.
    - Use an available native executable when an asdf shim cannot resolve a version, without changing project settings.
- 9d1a397: Show unmanaged artifacts by default in Catalog
  - **User-Facing**
    - Show unmanaged artifacts by default in Catalog, in the terminal and in the browser, with a button to hide them.

### Patch Changes

- 9d1a397: Clarify resource updates and revision choices
  - **User-Facing**
    - Switch the installed Catalog between User and Project with a single control. Update all applies only to the selected scope.
    - Choose User or Project directly in install and revision options, with the target path shown; instructions remain Project-only.
- ba49221: Refuse a skill with two files that your disk cannot both hold, instead of losing one of them
  - **User-Facing**
    - `install` and `update` refuse a skill with files such as `README.md` and `Readme.md` when they are one file on your disk, and name both. No file of the skill is written, and `--dry-run` fails in the same way. This also applies to names that only differ by their Unicode form, and to a file in the place of a directory.
    - `--force` does not accept such a skill, as it could not keep both files. In the dashboard, Update all skips it and says why.
    - A disk that distinguishes these names still installs both files. To know it, the review of such a skill tries the names in a temporary directory of the destination, also with `--dry-run`.
    - A skill that was installed with such names can be removed, and updated once its catalog keeps one of them, without `--force`.
- 9d1a397: Keep dashboard screens in place behind dialogs
  - **User-Facing**
    - Keep lists, details, and shortcut hints in place while a dialog is open, including during loading.
    - Scroll long dialogs with Shift+Up/Down or the mouse wheel without moving the screen behind them.
    - Keep contribution actions visible but inactive while a proposal is validated or submitted.

## 5.3.3

### Patch Changes

- 01415d3: Track every regular file shipped with an installed catalog skill
  - **User-Facing**
    - Include shipped dotfiles and files matched by `.gitignore` in change detection and contribution reviews without tracking retained local-only files.
    - Ignore local-only `node_modules/`, `.DS_Store`, and `__pycache__/` additions by default while honoring skill-specific ignore rules for visible files.
    - Fix older skill locks on reinstall or update, and leave the lock unchanged when a no-op update cannot verify the installed files.

## 5.3.2

### Patch Changes

- d169974: Keep hidden and ignored skill paths out of installation locks
  - **User-Facing**
    - Skill locks and installed contributions honor the skill's own root and nested `.gitignore` rules. Reinstalling or updating a copy clears old fingerprints for excluded paths without touching those files.
    - Hidden paths stay out of skill locks and contributions, except for verified additions, edits, and deletions of eligible `.gitignore` files in contributions.

## 5.3.1

### Patch Changes

- 63dfc5a: Preserve executable permissions when installing or updating GitHub source skills
  - **User-Facing**
    - Keep scripts executable on macOS and Linux, using the exact installed Git revision rather than the catalog's latest revision.
    - Back up local edits and reinstall an affected skill if no update is available, then reapply the edits before proposing them to the catalog.

## 5.3.0

### Minor Changes

- 01d657f: Propose local artifact changes to their original catalog
  - **User-Facing**
    - Review and submit changes to an installed skill, agent, or instruction from the CLI, dashboard, or local web interface.
    - See the exact GitHub repository, source path, and proposed additions, edits, or deletions before creating a pull request.
    - Respect skill-local ignore rules and keep unrelated files out of the proposal.
    - Select the only edited copy automatically, or choose explicitly if more than one copy changed or a copy could not be verified.

## 5.2.0

### Minor Changes

- 5e6c00d: Add the Blender Skills catalog preset
  - **User-Facing**
    - Add Blender Skills from the terminal dashboard or local web preset picker, or run `kitia catalog add blender-skills`.
- 5e6c00d: Refresh the installed inventory and apply available skill updates
  - **User-Facing**
    - Use Refresh inventory below the filters in the dashboard or local web interface to rescan project and user installations. Press R from the terminal Inventory view to do the same.
    - Update all shows how many managed skills are eligible, regardless of inventory filters, and stays visible but disabled at zero. Press Shift+U in the dashboard to update both scopes, or use Update all in local web to update the active scope. For scripts, use `kitia update --available-skills`.
    - Determine update availability in Inventory from the last catalog refresh, without contacting GitHub. Unrelated repository commits no longer affect availability.
    - Apply managed skill updates with `gh skill update`. Ordinary skill updates follow GitHub CLI's upstream version and release the installation pin when an update is applied. Explicit revision replacements, agents, and instructions still use pinned commits.
    - Pick up filesystem changes without modifying installed artifacts or refreshing catalog indexes. The refreshed list replaces the old one directly; any scan warnings or failures still appear.
    - Keep the dashboard's inventory filters and shortcut panel visible around the loading dialog at startup and during a rescan.

### Patch Changes

- d9c478d: Update dependencies.
  - **Technical**
    - Refresh workspace dependencies.
- 5e6c00d: Simplify catalog refresh in the dashboard and local web interface
  - **User-Facing**
    - Refresh a catalog directly from its own action, without choosing the catalog again or confirming.
    - Use the separate Refresh all toolbar action to rebuild every catalog index. In the dashboard, press R for the selected catalog or Shift+R for all catalogs.
    - Use the mouse to select options and activate buttons in dashboard catalog dialogs, including Close and Show details after a refresh.
    - Keep the Shortcuts panel visible while catalog operations load, with fewer hints when terminal height is limited.
- ce673b8: Show the Revisions shortcut in Inventory
  - **User-Facing**
    - The terminal dashboard lists `V revisions` when the selected installed resource has a Revisions action.

## 5.1.0

### Minor Changes

- ba37842: Propose unmanaged artifacts to configured GitHub catalogs
  - **User-Facing**
    - Open a pull request for an unmanaged skill, agent, or instruction from the CLI, dashboard, or local web inventory.
    - Review the exact files and repository visibility before sending, and leave the local copy unchanged.
    - Use a Conventional Commit title for both the pull request and its commit.
    - Review contributions in a dedicated dashboard screen with a searchable file tree and syntax-highlighted preview, then confirm publication separately.
    - Restore manually excluded files directly from the dashboard's Excluded tab; automatic exclusions remain enforced.
    - Include or exclude files immediately in the dashboard and validate the resulting proposal when you continue.
    - Show source line numbers in dashboard Preview and contribution review.
    - Keep the dashboard header visible and show the shared loading indicator while preparing or publishing a contribution.
    - Browse and search the same interactive file tree in dashboard Preview and contribution review; pagination stays within the selected file.
    - Click either visible dashboard Preview pane to move focus between Source and Audit without losing its page.
    - Scroll the file tree in Preview or contribution review without changing the open file; click a row or press Enter to open another file.

## 5.0.0

### Major Changes

- ef45f8d: Remove the standalone `kitia onboarding` command
  - **User-Facing**
    - The guide appears on first use in either interactive interface and is shared between them. Reopen it with `?` in the terminal dashboard or **Getting started** in the local web interface.

### Minor Changes

- ef45f8d: Browse and manage resources in a local browser session
  - **User-Facing**
    - Run `kitia web` to open your User inventory by default, switch to Project, or browse resources and manage catalogs in a responsive workspace.
    - Search and filter installed resources, review their metadata, and preview and audit the files on disk.
    - Show or hide unmanaged resources without changing inventory totals. They are hidden by default in both scopes.
    - Browse catalog resources, inspect pinned source files with audit results, and read their GitHub commit histories.
    - Navigate source previews with a collapsible file tree that shows folder and file-type icons.
    - Browse installed files in a nested source tree in the terminal dashboard instead of seeing repeated full paths.
    - Click anywhere on a resource row in Inventory or Browse resources to open its details.
    - See the sleeping mascot during loading and operations in both interactive interfaces, including source previews, commit history, installs, updates and removals. The local Web mascot stays still if reduced motion is enabled.
    - Open the terminal dashboard before the inventory and catalogs finish loading.
    - See Kitia’s cat wink, lick its paw, and scratch in the sidebar, just like in the terminal dashboard. The browser tab icon stays still.
    - Install pinned skills, agents, and instructions after reviewing the scope and destinations, then see the updated inventory. Instructions can only be installed in Project scope.
    - Update and uninstall tracked resources. Removing unmanaged files requires two confirmations.
    - Review local conflicts before retrying an update, and see live progress for installs and inventory actions.
    - Choose a listed commit for a new installation or replace the revision of an installed resource without changing its destinations.
    - Add, edit, refresh, remove, import, and export catalog definitions from the browser, including presets and custom mappings.
    - Open the getting-started guide or see migration instructions for affected inventories.
    - Update eligible global installations from the terminal dashboard or local browser; the same interface restarts automatically after a successful update.
    - Open the printed URL manually with `--no-open`, or stop the session with `Ctrl+C`.

### Patch Changes

- 4744c53: Recognize SPDX license references with exceptions.
  - **User-Facing**
    - Index and filter custom SPDX license references with exceptions in the CLI and dashboard for skills, agents, and instructions.
- 2a4c547: Update dependencies.
  - **Technical**
    - Refresh workspace dependencies.

## 4.1.0

### Minor Changes

- 6e5811a: Show or hide unmanaged artifacts in Inventory
  - **User-Facing**
    - Unmanaged skills, agents, and instructions are hidden by default. Use the Unmanaged selector or press `H` to show or hide them without changing installed files or inventory totals.

## 4.0.1

### Patch Changes

- 83d511e: Explain skill installation failures caused by an existing destination
  - **User-Facing**
    - When GitHub CLI refuses to overwrite a skill folder, identify the local conflict and explain how to preserve the existing files before retrying.
- 83d511e: Clarify the dashboard's Install Options buttons
  - **User-Facing**
    - Review an installation with Validate or a revision replacement with Replace. Both buttons sit next to Cancel on the right.

## 4.0.0

### Major Changes

- f71b48a: Choose one or more installation destinations in the CLI and dashboard
  - **User-Facing**
    - Skills default to the shared `.agents/skills/` directory, with dedicated GitHub Copilot, Claude Code, and Mistral Vibe locations available in project and user scope.
    - Replace `--tool` and `both` with repeatable `--destination` options. Use `--destination standard` to keep the location previously selected by `--tool copilot` for skills.
    - Select multiple destinations in a dropdown styled like the Inventory filters, add copies without replacing existing ones, and review full paths before installing, updating, or uninstalling.
    - The dashboard lists User first and selects it by default for skills and agents. Scope and Destinations use the same dropdown style. The CLI continues to default to project scope.
    - Use Review install to check selected paths before confirming, or Cancel to return to the catalog without installing.
    - Stay on the dashboard section that started a resource action, including after a Browse installation or update finishes.
    - Keep the dashboard section tabs visible during resource dialogs and progress popups when terminal space allows.
    - See the underlying inventory error directly in Install Options when a scope is unavailable.
    - See the selected artifact's installation destinations under Installed for in Inventory.
    - Existing tracked skills stay in place and require no inventory migration. Agents and instructions keep their native formats; instructions remain project-only.

### Patch Changes

- f71b48a: Improve resource audit accuracy and failure details
  - **User-Facing**
    - Do not flag references to existing ignore rules or explicit prohibitions against disclosing secrets as requests to override instructions or expose secrets.
    - Audited installs still block when rules detect a finding or coverage is incomplete.
    - Read coverage details and findings in the dashboard's installation failure popup, with paging for longer reports.

## 3.0.0

### Major Changes

- 909f895: Redesign the terminal dashboard, add self-update, and make catalog installs more reliable.
  - **User-Facing**
    - Replace direct calls to `cli/bin/kitia.js` and `cli/migrations/run.js` with `kitia` and `kitia migrate`. For direct execution, the new entry point is `dist/kitia.js` in the npm package and `terminal/dist/kitia.js` in a built checkout.
    - Kitia no longer reads or copies `~/.config/kiti` automatically. Set `KITIA_CONFIG_DIR` to the old directory or copy it to `~/.config/kitia` if that destination does not exist.
    - A human-readable source-skill install now reports a failed GitHub CLI command as `GH_INSTALL_FAILED` and exits with status `1` instead of forwarding the delegated status. Preview may still forward it.
    - From any dashboard section, use `I` for Inventory, `B` for Browse resources, and `M` for Manage Catalogs. Use `B` instead of `A` to browse installable resources from Inventory, and `Shift+I` instead of `I` to import catalog configuration.
    - Use `Q` to quit and `I` to return to Inventory. `Esc` still dismisses menus and dialogs, but no longer switches sections or quits.
    - Find keyboard shortcuts under Actions, Filters, Display, and Navigation, with `?` for the guide under Display. Section tabs show unfiltered counts.
    - Use the mouse wheel over resource lists, catalog cards, selection details, or the active preview pane. Clicking a visible row preserves the current scroll position, and reaching a list boundary or clicking the active tab no longer interrupts pointer input.
    - Search and filter with the keyboard or mouse. Filter menus open below their fields, and keyboard focus follows the visible control order.
    - Page through long Inventory and Browse details with PageUp/PageDown, including immediately after resizing the terminal. Long catalog labels wrap inside the details pane, and Browse shows the pinned source even on compact layouts.
    - See only the actions that apply to the selected resource, including Update only when available. Browse actions remain within the details pane at 120×24.
    - Manage connected catalogs from a card list with Add and Presets above the list and Edit, Refresh, and Remove on the selected card.
    - See the installed Kitia version in the dashboard header.
    - Update global npm or pnpm installations with `kitia self-update` or **Update** in the dashboard version notice. Use `--yes` to skip confirmation in non-interactive sessions. Local dependencies, launcher caches, linked checkouts, and installations of unknown origin are left untouched.
    - Audit selected-revision replacements before writing when an audit is requested. Restore agent and instruction files if inventory publication fails; use `--tool both` or `kitia update` to advance shared revisions without leaving a tracked client behind.
    - Apply instructions without frontmatter to all project paths and use the chosen revision's path patterns when installing or updating. Accept Windows line endings in resource frontmatter without changing the Markdown body.
    - Keep healthy catalogs visible when another index is missing or invalid, preserve indexes during case-only renames, and reject reserved names for new catalogs without invalidating existing inventories.
    - Keep installed skills tracked when other resource kinds share their IDs. Allow `uninstall --catalog` for removed catalogs and preserve the recovery backup if a collection import cannot restore a file.
    - Keep update results and retry details consistent with or without progress output. Dashboard failures retain warnings, audit details, and the actual inventory after partial failure.
    - Make top-level `--help` and `doctor --network` work as documented.
  - **Technical**
    - Reuse pinned checkouts for agent and instruction previews, installs, and bulk updates. Unaudited dry runs do not fetch source content, and asynchronous GitHub CLI operations remain non-interactive by default.

## 2.0.0

### Major Changes

- 47cd156: Raise the minimum supported Node.js version to 26
  - **User-Facing**
    - Require Node.js 26 or newer; Node.js 22 and 24 are no longer supported.
  - **Technical**
    - Align continuous integration with Node.js 26.

### Minor Changes

- 47cd156: Improve source catalog workflows and dashboard usability
  - **User-Facing**
    - Restore pre-existing managed files when a multi-file install or update fails partway through.
    - Audit pinned resources with per-file findings and explicit coverage; block installs when findings or skipped content are reported.
    - Export and import versioned resource collections with staged publication and rollback, optional Ed25519 signatures, and trusted-key verification.
    - Preserve normalized SPDX license expressions and filter `list` and `search` by license.
    - Search dashboard catalogs across metadata, tags, status, license, source provenance, and descriptions.
    - Filter Catalog by kind and license, and filter Inventory by license using source catalog metadata.
    - View complete locations, descriptions, pinned sources, and wrapped inventory URLs in dashboard detail panels.
    - Get contextual update errors and explicit confirmation before retrying GitHub CLI updates with `--force`, while retaining local-modification safeguards.
    - Replace a tracked source resource with a selected commit through existing update safeguards in the CLI and dashboard.
    - Avoid false update notifications from unrelated repository commits by comparing commits that affect each resource file.
    - See audit results and the source tree together in TUI Preview, replacing the separate Audit action.
    - Keep resource-collection import and export CLI-only when file paths, signing, or trust inputs are needed; dashboard transfer remains limited to catalog configuration.
    - Navigate source previews file by file with complete metadata, consistent label and value colors, and a distinct source, page, and filename header.
    - Paginate Preview by source file without treating Markdown table separators as filenames.
    - Read Markdown and code in TUI source Preview with syntax highlighting that prevents emphasis colors from bleeding across content, without changing source text or pagination.
    - Preview and audit current local files for managed and unmanaged Inventory resources, including multiple installations with navigable paths; missing or unsafe paths fail Preview. Catalog and CLI previews remain pinned-source based.
    - Use themed content headers and dividers across Inventory, Catalog, Catalog Management, and Preview panels, with table metadata and filters above the divider and shortcut category headings above their shortcuts.
    - Show a centered loader and factual GitHub CLI/file-update phases in the dashboard, relay sanitized GitHub output, and stop hung GitHub CLI installs or updates with an actionable timeout error.
    - Use dashboard tables that expand to available width and prioritize catalog names, IDs, and repositories over padding; terminal tables adapt while piped output retains complete values.
    - Keep confirmation modal borders intact on narrow terminals and render them in the warning accent color.
    - Keep known dashboard kind colors, show selected rows in blue, and retain inventory-status or proprietary-license fallbacks for unknown kinds.
    - Identify selected rows consistently with `›` across inventory, catalog browsing, and catalog management.
    - Exit the interactive dashboard when its input stream closes.
    - Skip the npm update lookup when the installed version is unknown.
    - See compact inline details and shortcuts on short stacked inventory screens so panel borders and complete issue paths remain visible.
    - Search Inventory on small terminals with a visible prompt and apply/clear hints.
    - Load packaged CLI dashboards successfully with the shared table-layout module included in the published package.
    - Keep dashboard semantic colors, modal RGB values, the title gradient, and terminal ANSI codes together in one editable theme module.
  - **Technical**
    - Keep all source catalog, file-resource, and dashboard flows on shared lifecycle and update safeguards.

## 1.1.1

### Patch Changes

- a87cce3: Track key interactions on the Kitia website.
  - Measure site visits and navigation actions with Google Analytics.
- d42f086: Publish a versioned changelog on the website.
  - Show release details beneath a concise summary.
  - Add a direct link to each release and its source commit.
  - Parse release notes correctly with Windows-style line endings.
  - Serve the changelog as a static HTML entry so GitHub Pages resolves `/changelog` directly.
- 3e186c6: Add ready-to-use catalogs for Anthropic and GitHub Awesome Copilot.
  - Discover skills, agents, and instructions from the dashboard or CLI.
  - Support Copilot agent display names and filenames.
  - Keep refreshes scoped to the selected catalog.

## 1.1.0

### Minor Changes

- c4aa7ea: Expand catalog workflows and improve the dashboard experience.
  - Import and export versioned catalog configurations from the CLI or dashboard. Validate imports, skip conflicting names or repositories, refresh new catalogs, and report the results.
  - Review and select catalogs from pasted JSON in the dashboard; copy exports to the clipboard and use the Matt Pocock or Anthropic presets.
  - Refresh the dashboard header with a pixel-style KITIA wordmark and animated mascot. Use a compact title on narrow terminals.
  - Fix overlapping dashboard headings and counters, adjust list sizing for the taller header, and label review counts as warnings.
  - Notify users when a new npm version is available, with installed and available versions and a link to the changelog.
  - Add an interactive first-run tour, reopenable with `kitia onboarding` or `?`. Scan the current project and open the dashboard by default when running `kitia`.

## 1.0.1

### Patch Changes

- 02a46d9: Include the MIT license in the published npm package.
  - Add MIT license metadata.
  - Include the license file in the package.

## 1.0.0

### Major Changes

- be99455: Release Kitia, an interactive terminal UI and CLI for managing AI resource catalogs.
  - Browse external catalogs of skills, agents, and instructions for Claude Code and GitHub Copilot.
  - Search, preview, install, update, and uninstall resources.
  - Keep catalog metadata local while resource content stays in its upstream repository.
  - Check inventories with machine-readable reports and protect locally modified files.
  - Publish the npm package, CLI contract, and project website.
