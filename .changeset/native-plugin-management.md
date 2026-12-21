---
"@grasdouble/kitia": minor
---

Manage native plugins and marketplaces across Kitia
  - **User-Facing**
    - Browse and manage native plugins from Claude Code, GitHub Copilot CLI, and Oh My Pi in the CLI, dashboard, and local Web, using User or Project scope where supported.
    - Discover marketplaces from configured catalogs, register them across selected clients with per-client results, and browse shared offers grouped by marketplace and client.
    - Review provenance and exact targets before installing, updating, or enabling plugins; preview and audit packages, including pinned commits and repository subdirectories, without installing them.
    - Activate Copilot plugins for one Git repository without changing user activation or other projects.
    - Propose plugin package changes to configured GitHub marketplaces by reviewing exact file changes before creating a pull request.
    - Change marketplace registrations without changing plugin scopes; Kitia edits only Claude user registrations and leaves project and local registrations untouched.
    - Use an available native executable when an asdf shim cannot resolve a version, without changing project settings.
