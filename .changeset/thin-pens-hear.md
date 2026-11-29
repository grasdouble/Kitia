---
"@grasdouble/kitia": minor
---

Browse and manage resources in a local browser session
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
