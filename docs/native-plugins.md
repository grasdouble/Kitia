# Native plugins in Kitia

Kitia discovers, previews, and reviews native plugins alongside standalone skills, agents, and instructions. Claude Code, GitHub Copilot CLI, and Oh My Pi still own their plugin installations and enforce their own policies. Kitia does not extract a plugin's bundled skills or agents into separate installations.

## Catalogs, marketplaces, and packages

| Term | What it means in Kitia |
| --- | --- |
| Kitia catalog | An indexed view of a GitHub repository at a specific commit. Adding or refreshing it does not register a native marketplace or install anything. |
| Native marketplace | A client-specific list of offers from `marketplace.json`. An offer names a plugin and tells the client where to fetch it. Clients use the qualified ID `plugin@marketplace` for marketplace installs. |
| Plugin package | The directory delivered to the client, including its manifest and any bundled components. |

For a catalog shared across the three clients, start with the Claude-compatible marketplace fields (`name`, `owner`, `plugins`) and relative sources such as `./plugins/toolkit`. Copilot and Oh My Pi can also read that marketplace format. Use a client-specific marketplace when its offers differ; see the [manifest discovery order](cli-contract.md#contribute-a-plugin-to-a-marketplace). The [Agent Plugins specification](https://agent-plugins.org/specification) describes the portable package and its `plugin.json`, not a shared marketplace registry or a version selector.

Add in the terminal and Browse in local Web show one row when offers share a verified package name, repository path, and indexed commit in the same catalog. Identical names alone do not prove that the packages are the same. The details keep each client's installation and activation state separate. An unavailable inventory is not the same as “not installed.” The CLI lists individual native offers for scripting.

## Preview, versions, and installation are separate

- **Preview / audit** reads the package at the indexed commit without choosing a client or running the package. **Revisions** (`V` in the terminal) lets you inspect another commit in the indexed directory's history. `--version` matches a declared version. If that version labels different package contents, choose a commit with `--ref` instead. History is limited to 256 first-parent commits ending at the index pin; it does not follow directory renames.
- **A version label is not a pin.** A marketplace or package can call its content `1.1.0`. A relative source resolves to the contents of that directory in the marketplace snapshot the client uses. A supported `source.sha` instead pins the package source to a specific Git commit. All three native clients support SHA-pinned sources in their own formats; see [Claude Code](https://code.claude.com/docs/en/plugins/marketplace-reference#plugin-sources), [Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference#plugin-source-types), and [Oh My Pi](https://github.com/can1357/oh-my-pi/blob/main/docs/marketplace.md#plugin-source-formats). The [Anthropic catalog](https://github.com/anthropics/claude-plugins-official/blob/main/.claude-plugin/marketplace.json) and [Awesome Copilot](https://github.com/github/awesome-copilot/blob/main/.github/plugin/marketplace.json) both contain relative sources and pinned sources.
- **Install and Update follow the native offer.** The client consumes the marketplace entry; Kitia does not override its source with an arbitrary historical commit or rewrite its registration. An entry pinned by its publisher can install its pinned content, but its Git history is not a list of installable versions. An external or unresolved package can be offered for native installation without being eligible for Kitia preview. Kitia does not currently resolve the external pinned source for inspection.

Unlike with standalone resources, a [plugin audit](resource-audit.md#catalog-plugins) does not gate native installation. It reports findings and skipped files for the exact package revision inspected, not the contents later resolved by the installer, package dependencies, or marketplace overrides. The audit never executes plugin code.

## Install, activate, and update

The local Web **Inventory** includes installed marketplace plugins alongside standalone artifacts. In the terminal dashboard, the **Marketplace** tab lists installed native plugins separately from installed resources in Catalog. Kitia omits built-in and non-marketplace extensions from all plugin lists. Select a plugin and press `Enter` in the dashboard, or select its row in local Web, to choose and review a native action. On the CLI, use `kitia check --kind plugin` or `kitia plugin list` to list installed marketplace plugins.

The dashboard keeps indexed Kitia resources separate from native marketplace offers. Its **Catalog** tab lists installed resources; **Add** browses resources indexed from configured Kitia catalogs, including verified plugin packages with exact indexed-source previews and revisions. The **Marketplace** tab shows installed native plugins by default and groups marketplace offers by plugin name within the same marketplace source when you choose **Add**; offers list the clients that provide them. Use **Back to Marketplace** or `Esc` to return to installed plugins. Same-named plugins from different sources remain separate. Use `/` to search and the client and marketplace selectors to narrow the list. **Details** shows each offer's marketplace, source, and available version. **Install plugin** (`Enter`) asks which client to target when more than one matches. **Preview / audit** (`P`) opens a shared verified package directly or asks which package source to inspect when there are variants.

Marketplace preview reads the manifest from a supported GitHub registration or the committed `HEAD` of a local registration inside the project. A package can live in that repository or in an external GitHub repository declared with an HTTPS `url` (repository root) or `git-subdir` (one package directory). External declarations require a full commit SHA. If that commit is unavailable, Kitia reports the failure instead of falling back to a branch or tag.

The preview shows the inspected repository, path, and commit. The audit covers committed package files only, not inline marketplace configuration or remote services. It does not execute code, read uncommitted local changes, or pin or approve a later native install.

Open **Manage Catalog** from Catalog or **Manage Marketplace** from the main Marketplace plugin list with its button or `G`. Marketplace registrations for the same recognized GitHub source or reported absolute local path share a row, even if clients report them with different names or URL formats. **Add to clients…** (`+`) reuses a supported unpinned source and only offers clients that do not already have it. **Register marketplace** lets you enter a source once and choose multiple clients. Confirm the whole selection once. Kitia reports a result for each client: a failure does not stop or undo another client's registration. Registration never installs plugins. Refresh, removal, and contribution still target an exact native registration. Press `Esc` from marketplace management to return to the installed plugins list.

**Manage Marketplace** and local Web **Plugin marketplaces** also show marketplaces detected in configured catalog indexes. A source with no native registrations is marked **Not registered**, with its originating catalogs and **Add to clients…**. Equivalent unpinned registrations share that row. These sources do not appear in the offers list until a client reports offers. Adding or refreshing a catalog does not register anything. On the CLI, `kitia plugin marketplace list --include-discovered` includes these grouped sources; omit `--client` to see registration status across clients.

Switching tabs reuses the last loaded native marketplace list in the current dashboard or local Web session. Kitia refreshes the list after marketplace operations. Use **Reload list** in the dashboard or **Reload marketplaces** in local Web to pick up changes made outside Kitia. Local Web fetches offers when you choose **Browse**.

Marketplace registration and removal have no scope picker for any client. Kitia adds and removes Claude marketplaces at user scope only, leaving any project or local declaration untouched. Use Claude Code directly to manage those declarations. Choosing **Project** or **Local** for a plugin still applies to the installation itself, not to the marketplace.

The dashboard tabs are `I` for **Catalog** and `M` for **Marketplace**. **Catalog** contains installed resources; **Add** opens catalog discovery, and **Manage Catalog** manages its sources. **Marketplace** shows installed native plugins; **Add** opens native marketplace offers, and **Manage Marketplace** manages registrations. Local Web groups registrations and offers in **Plugin marketplaces**, with the same single confirmation and per-client results. On the CLI, repeat `--client` with `plugin marketplace add` to register one source across several clients. Other mutations target one client, and CLI listings keep one native offer per result for scripting. Previewing a native marketplace offer from its selection remains a dashboard action.

The public browser demo uses the shared two-tab layout and explicitly reports that native plugin and marketplace access is unavailable. It contains no native marketplace fixtures and does not connect to native clients.

In dashboard **Marketplace** and local Web **Inventory**, `profile` identifies Copilot CLI plugins managed through the shared Copilot profile. It is not a native scope or a project activation declaration.

Kitia reads installed plugins from the native clients, including plugins installed outside Kitia. `.agents/kitia-lock.json` tracks standalone artifact files managed by Kitia; installing or displaying a native plugin does not add a lockfile entry. An unavailable client inventory is reported separately from an empty inventory.

In dashboard **Add**, choose **Install plugin**; in local Web **Browse resources**, choose **Install**.
In local Web, then select one or more clients, an applicable scope for each, and **Install selected targets**. In the terminal, choose one client and one of its scopes in **INSTALL OPTIONS**, then **Validate**; to install in another client, open the options again. `Esc` in a confirmation returns to the options. While a native operation is running, the dashboard says so and ignores every key and click until it ends or asks for a confirmation; `Ctrl+C` still quits. Kitia stops a client command that does not finish within 45 seconds and reports it as an error. Kitia reports a result for each client and scope. Preview does not require the client selection used by installation.

| Client | Install and activation scopes |
| --- | --- |
| Claude Code | **User** for all projects; **Project** for shareable project settings; **Local** for personal settings in that project (`.claude/settings.local.json`). |
| GitHub Copilot CLI | **User** calls the native installer and enables the plugin for the user. **Project** declares repository activation instead of issuing a global install. |
| Oh My Pi | **User** or **Project** for marketplace plugins. There is no separate Claude-style **Local** scope. |

If a native installation needs first-time marketplace registration, Kitia asks to confirm the installation and the registration separately, once for each client; the terminal dashboard asks for the registration first. Both confirmations come before any change, so canceling either one leaves that client untouched; other selected clients continue if you only decline a registration. A confirmed registration stays in place if the installation then fails or if you decline a command that Claude asks to approve. Kitia refuses to reuse a same-named marketplace pointing elsewhere, to install when it cannot read the client's registrations, or to bypass native policy. For example, a Claude command approval must be confirmed for that exact command, not accepted automatically; the terminal dashboard shows the whole command before **Approve** becomes available.

For **Copilot Project**, Kitia reviews the target Git repository's `.github/copilot/settings.json` and adds an `enabledPlugins` entry, declaring the GitHub marketplace there if needed. Copilot processes the declaration on the next session. Kitia does not modify user activation or another project's settings. If a plugin is already active globally, adding a project declaration does not turn off that global activation. If it is only active in project A and you declare it in B, both projects can use it without activating it elsewhere. The same Copilot profile shares one installation and version for that plugin; the project scope controls where it is active, not where its files are stored. Remove the repository's declaration to remove that activation; a native uninstall affects the shared installation instead.

**Update** is distinct from refresh. `kitia catalog refresh` reindexes a Kitia catalog. `kitia plugin marketplace update` refreshes a native marketplace. Neither updates an installed package. Use **Marketplace** in `kitia dashboard` or `kitia plugin update <plugin> --client <client>` to request a native update; the client chooses the version offered by the marketplace. The public browser demo does not connect to native clients or perform these operations.

## Test with AI-Kit-Test

Use [AI-Kit-Test](https://github.com/grasdouble/AI-Kit-Test) as a disposable catalog instead of changing a shared catalog.

| Client | Client-specific plugin | Shared plugin |
| --- | --- | --- |
| Claude Code | `exemple-claude` | `exemple-all` |
| GitHub Copilot CLI | `exemple-copilot` | `exemple-all` |
| Oh My Pi | `exemple-omp` | `exemple-all` |

`exemple-all` is the same package in all three marketplaces. It contains the `exemple-all-echo` skill and the `exemple-all-observer` agent. The six native offers are grouped into four plugin rows in dashboard Marketplace;
the package resources appear in dashboard Add and local Web Browse resources.

```sh
kitia catalog add AI-Kit-Test https://github.com/grasdouble/AI-Kit-Test
kitia catalog refresh AI-Kit-Test
kitia versions plugin exemple-all --catalog AI-Kit-Test
kitia preview plugin exemple-all --catalog AI-Kit-Test --version 1.1.0 --audit
kitia preview plugin exemple-all --catalog AI-Kit-Test --ref 482231e --audit
```

The [rename commit](https://github.com/grasdouble/AI-Kit-Test/commit/482231ee0ba74116169e15a17a8a4ca9ca27a91b) starts the history of the `plugins/exemple-all` directory at version `1.1.0`. Kitia does not follow directory renames. The earlier smoke-test responses remain available on GitHub in the [original 1.0.0 commit](https://github.com/grasdouble/AI-Kit-Test/commit/74bf63ebd0e96538790ed5ba5337e3589a0374dc) and [original 1.1.0 commit](https://github.com/grasdouble/AI-Kit-Test/commit/c28832e55241d6d09be526429e96926476ce4f7b), but they do not appear in the renamed package's Revisions list.

The published marketplace offers the current package, not two installable versions. To test native installation of an exact old version, use a separate pinned offer or register a catalog snapshot in an isolated native profile. Do not repoint the normal marketplace or replace an existing installation merely to test history.

## Contribute a plugin

Use an editable copy of the complete package, not the installed copy. Updating a marketplace package replaces that tree: a missing local file is reviewed as a deletion. Kitia reviews the changes against the configured GitHub marketplace's default branch, updates only the selected marketplace entry when needed without changing the layout of the manifest, and opens a pull request only after explicit confirmation. `--preview-only` does not publish; it still requires GitHub authentication. Contributions do not install or activate anything. See the [contribution workflow and supported sources](cli-contract.md#contribute-a-plugin-to-a-marketplace).
