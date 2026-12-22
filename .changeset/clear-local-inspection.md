---
"@grasdouble/kitia": major
---

Report reviewed skill file changes and add installed-copy inspection
  - **User-Facing**
    - Use `kitia inspect` to audit a specific local skill, agent, or instruction and optionally preview one file without changing the installation.
    - Run `kitia --version` to print the running version without opening a dashboard or checking for updates.
    - Find installed-copy inspection and inventory migration in top-level help; use `preview` to inspect pinned catalog source.
    - Skill lifecycle dry runs now report concrete file actions instead of delegated GitHub CLI commands. Scripts matching `delegate_install`, `delegate_update`, or GitHub CLI errors must use the reviewed-file results instead. The version-1 JSON envelope is unchanged.
    - Standalone checks use saved catalog content, so unrelated repository commits do not appear as available updates.
    - Keep installing standalone artifacts from scripts with `install --non-interactive`. Replacing a tracked copy still requires terminal confirmation, and native plugin consent is unchanged.
