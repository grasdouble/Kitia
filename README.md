# Kitia

Your AI toolkit, in good hands.

Kitia helps you discover and manage skills, agents, instructions, and native plugins. Use the dashboard, in a terminal or in your browser, for interactive workflows; the CLI supports automation and scripted workflows. Install skills in the shared `.agents/skills/` directory or in dedicated locations for GitHub Copilot, Claude Code, and Mistral Vibe. Catalog metadata stays on your machine; resource content remains in its upstream repository.

**[Project website](https://grasdouble.github.io/Kitia/)** · **[CLI contract](docs/cli-contract.md)**

## Quick start

Requires Node.js 26 or newer. For regular use, install Kitia globally:

```sh
npm install --global @grasdouble/kitia
kitia catalog add ai-kit https://github.com/grasdouble/AI-Kit
kitia search "documentation" --catalog ai-kit
kitia preview skill create-readme --catalog ai-kit
kitia install skill create-readme --catalog ai-kit --destination standard --destination claude --dry-run
```

After the dry run, remove `--dry-run` to install. `install`, `update`, and `uninstall` ask for confirmation in a terminal; in a script, add `--yes` (or `-y`) to print the review and apply the change without asking. Global installation adds the `kitia` command; if your shell cannot find it, add npm's global executable directory to `PATH`. To run Kitia without a global install, use `npx --yes @grasdouble/kitia <command>` instead.

Kitia installs into the current project by default. Skills default to `standard`; agents and instructions default to `copilot`. Repeat `--destination` to install to multiple locations. Skills and agents also support `--scope user`; instructions remain project-only.

## Update Kitia

If you installed Kitia globally with npm or pnpm, run `kitia self-update` and confirm, or use the update notification in the dashboard. Interactive updates close the current session and reopen the same interface after success. Check the launch terminal for errors or for the new private Web URL.

For one-off runs, use `npx --yes @grasdouble/kitia@latest` or `pnpm dlx @grasdouble/kitia@latest` instead. For other installations, update Kitia with the tool you used to install it.

## Manage catalogs and resources

Run `kitia dashboard` to manage installed resources, native plugins, and marketplace offers. Its tabs are **Catalog** (`I`) and **Marketplace** (`M`). Catalog shows installed resources; Marketplace shows installed native plugins, with **Add** opening registered marketplace offers and **Manage Marketplace** on this main screen opening marketplace registrations. In Catalog, **Add** opens discovery from configured catalogs, and **Manage Catalog** manages catalog sources (`G`). Without a global install, run `npx --yes @grasdouble/kitia dashboard` instead.

Run `kitia web` from your project to use the same dashboard in your browser, with the same keys and mouse. If the browser does not open automatically, use the private URL printed in the terminal. Leave the dashboard, or press `Ctrl+C` in the terminal, to stop. To copy text, select it with Shift held, or Option on macOS, then press `Ctrl+C`. The page needs a computer screen: phones and screen readers are not supported.

Press `?` to reopen the guide. If an inventory needs migration, stop the session, follow the command shown in the notice, and relaunch it.

In dashboard **Catalog**, manage installed resources: ordinary skill updates install the latest commit on the default branch of the catalog's repository, even when the catalog pin is older; agents and instructions update to the catalog pin. Use **Revisions** to select a commit for an explicit replacement, uninstall tracked resources, or explicitly remove unmanaged files. Choose **Add** to search configured Kitia catalogs, preview indexed sources, inspect revisions, and install a plugin package or standalone resource. **Marketplace** combines installed native plugins with native marketplace offers; **Add** opens offers and **Manage Marketplace** manages registrations. Offers are not app extensions. Use client and marketplace selectors to scope offers and contextual actions to install or manage registrations. Review the scope and affected paths before confirming any plugin action. Use the dashboard or CLI to override local conflicts.

In dashboard **Catalog → Manage Catalog**, add a GitHub repository or start from a preset, edit its discovery rules, and import or export catalog definitions as JSON. Use **Refresh** on a catalog or **Refresh all** in the toolbar to rebuild indexes without changing installed files. Removing a catalog keeps its installed files.

- **Basic** discovers skills recursively under `skills/**/SKILL.md`.
- **Custom** maps selected repository-relative paths for skills, agents, and instructions. Multiple paths can be registered in one catalog.

For Basic discovery, the CLI also supports `catalog add <name> <https-github-url>` and the built-in `catalog add matt-pocock` preset for [Matt Pocock’s skills](https://github.com/mattpocock/skills), `catalog add anthropics` for [Anthropics](https://github.com/anthropics/skills), or `catalog add github-awesome-copilot` for [GitHub Awesome Copilot](https://github.com/github/awesome-copilot). Use `catalog list` and `catalog remove <name>` to manage sources. Instructions without scope frontmatter apply globally; `apply_to`, `applyTo`, or `paths` can narrow their scope.
Use `kitia catalog export catalogs.json` and `kitia catalog import catalogs.json` to transfer catalog definitions via a file. In dashboard **Manage Catalog**, `P` opens the preset picker for Matt Pocock, Anthropics, or [GitHub Awesome Copilot](https://github.com/github/awesome-copilot), `X` copies the configuration to the clipboard, and `Shift+I` opens a text area for pasted JSON. Press `Ctrl+S` to review the catalogs, use `Space` or `Enter` to choose which to import, then press `Ctrl+S` again. Imports merge non-conflicting definitions, skip existing names or repositories with a summary, then refresh newly added catalogs automatically; failed refreshes leave definitions configured and can be retried with `kitia catalog refresh --all`.

Kitia tracks managed files and protects untracked or locally modified content. Use `update`, `uninstall`, `check`, and read-only `doctor` to maintain installations. Add `--dry-run --json` to inspect a planned change without modifying files. The CLI stores catalog definitions and metadata-only indexes under `~/.config/kitia/` (override with `KITIA_CONFIG_DIR`); resource bodies remain upstream and catalog entries are pinned to source commits.

See the [CLI contract](docs/cli-contract.md) for commands and machine-readable output, the [resource collections guide](docs/resource-collections.md) for sharing pinned resource selections, the [resource audit guide](docs/resource-audit.md) for opt-in pinned-text checks, and the [inventory migration guide](docs/inventory-migrations.md) for inventory format upgrades.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development, testing, and release instructions.
