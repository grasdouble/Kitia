---
"@grasdouble/kitia": major
---

Ship the new Kitia CLI, terminal dashboard, and local Web interface in one package
  - **User-Facing**
    - Use `kitia inspect` to audit a specific local skill, agent, or instruction and optionally preview one file without changing the installation.
    - Run `kitia --version` to print the running version without opening a dashboard or checking for updates.
    - Find installed-copy inspection and inventory migration in top-level help; use `preview` to inspect pinned catalog source.
    - Skill lifecycle dry runs now report concrete file actions instead of delegated GitHub CLI commands. Scripts matching `delegate_install`, `delegate_update`, or GitHub CLI errors must use the reviewed-file results instead. The version-1 JSON envelope is unchanged.
    - Standalone checks use saved catalog content, so unrelated repository commits do not appear as available updates.
    - Keep installing standalone artifacts from scripts with `install --non-interactive`. Replacing a tracked copy still requires terminal confirmation, and native plugin consent is unchanged.
    - Review local catalog and marketplace changes from the terminal dashboard or the loopback-only browser interface. Unmanaged file removal requires two confirmations.
    - Inspect source and audit results in a full-screen terminal view, then return to the same selection. Scroll long previews with Shift+arrow or the mouse wheel; review and confirmation dialogs still keep the workspace visible behind them.
    - See local descriptions, installation clients, and paths for unmanaged copies. The terminal mascot winks, grooms, and scratches while the dashboard is idle.
    - Use project, user, and update summary cards, framed inventory controls, a color-coded resource table, and screen-specific shortcut panels on larger terminals. Compact terminals keep a condensed workspace.
    - Browse catalog and marketplace resources in framed sections, and view the file tree beside the numbered source on wide terminals or above it on narrow terminals.
    - Inspect verified native marketplace packages without executing them, and choose the client and scope before installing a grouped offer.
    - Review and submit standalone contributions to configured GitHub catalogs; a local edit after review requires a fresh review.
    - Managed skill proposals honor the skill's own ignore rules, keep new hidden files local, and can remove a shipped ignore file from an older installation when its source is verified.
  - **Technical**
    - The npm tarball includes the executable and local browser assets; it does not require the Kitia workspace or its private packages.
