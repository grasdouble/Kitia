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
    - Review a native marketplace offer's source and audit before installation, with both actions in Selection details.
    - Keep the public demo aligned with the three tabs while explicitly showing Marketplace unavailability and providing no native marketplace fixtures.
    - Label shared Copilot CLI plugins as `profile` in the dashboard and local Web inventory.
    - Keep dashboard filters and actions visible but inactive behind dialogs.
    - Use an available native executable when an asdf shim cannot resolve a version, without changing project settings.
    - Preview and audit a plugin's indexed package, or browse revisions and inspect a declared version without running or installing it.
    - Install intact plugins for Claude Code, GitHub Copilot CLI, or Oh My Pi using the dashboard's standard Install Options and confirmation dialogs, with a separate confirmation for first-time marketplace registration.
    - Declare Copilot plugin activation for one Git repository without changing user activation or other projects.
    - Review a plugin's provenance and target before installing, updating, or enabling it, without bypassing the native client's approval or policy.
    - Register compatible local marketplaces from existing directories such as `.agents` without installing any plugins automatically.
    - Propose new or updated plugin packages to configured GitHub marketplaces by reviewing exact file changes before creating a pull request.
