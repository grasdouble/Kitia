---
"@grasdouble/kitia": minor
---

Manage native plugin packages in Kitia
  - **User-Facing**
    - Discover native plugins alongside skills, agents, and instructions in the CLI, dashboard, and local web catalog views, and manage installed plugins from the inventory.
    - Show one Browse row for a plugin shared by multiple native clients, with installation scope and activation for each client in the details.
    - Count a shared plugin once in catalog totals and indexing summaries, matching Browse resources.
    - List installed marketplace plugins as resources without adding them to the Kitia lockfile. Hide built-in and non-marketplace extensions from plugin lists.
    - Manage installed plugins from the resource inventory; keep Kitia-indexed packages in Catalog and native marketplace offers in Marketplace, with separate contextual management views.
    - Navigate the dashboard with I for Inventory, B for Catalog, and M for Marketplace; use the management buttons or G in Catalog and Marketplace, and Esc to return to the parent list.
    - Group equivalent marketplace URLs and shared plugin offers in the dashboard and local Web, even when clients report the same source differently. Sort grouped registrations by marketplace name or by client beside Search in the dashboard.
    - Sort Inventory by name or kind, Catalog by name or source catalog, and Marketplace offers by name, marketplace, or client. Changing the sort keeps the selected item.
    - In the dashboard's marketplace details, list registered clients together and show native registration names only when they differ from the title. Refresh or remove a registration, or contribute a plugin, from the same panel.
    - Discover unregistered marketplaces from configured catalogs in dashboard and local Web management, or with `plugin marketplace list --include-discovered`. Register them explicitly before browsing native offers.
    - Keep marketplace lists loaded while switching tabs in the dashboard and local Web. Reload explicitly to pick up changes made outside Kitia.
    - Confirm marketplace registration once for all selected clients in the CLI, dashboard, or local Web and see a result for each client, including partial failures.
    - Install the exact native offer from Selection Details. Preview a shared verified package directly, or choose by source, path, and manifest when clients offer different packages.
    - Preview and audit external GitHub marketplace packages declared at a full commit SHA, including packages in a repository subdirectory, without installing them.
    - Keep the public demo aligned with the three tabs while explicitly showing Marketplace unavailability and providing no native marketplace fixtures.
    - Label shared Copilot CLI plugins as `profile` in the dashboard and local Web inventory.
    - Keep dashboard filters and actions visible but inactive behind dialogs.
    - Use an available native executable when an asdf shim cannot resolve a version, without changing project settings.
    - Preview and audit a plugin's indexed package, or browse revisions and inspect a declared version without running or installing it.
    - Install intact plugins for Claude Code, GitHub Copilot CLI, or Oh My Pi using the dashboard's standard Install Options and confirmation dialogs, with a separate confirmation for first-time marketplace registration.
    - Declare Copilot plugin activation for one Git repository without changing user activation or other projects.
    - Review a plugin's provenance and target before installing, updating, or enabling it, without bypassing the native client's approval or policy.
    - Add or remove marketplaces without choosing a scope. Kitia changes only Claude user registrations, leaves project and local registrations untouched, and keeps plugin installation scopes unchanged.
    - Propose new or updated plugin packages to configured GitHub marketplaces by reviewing exact file changes before creating a pull request.
