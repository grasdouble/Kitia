---
"@grasdouble/kitia": patch
---

Track every regular file shipped with an installed catalog skill
  - **User-Facing**
    - Include shipped dotfiles and files matched by `.gitignore` in change detection and contribution reviews without tracking retained local-only files.
    - Ignore local-only `node_modules/`, `.DS_Store`, and `__pycache__/` additions by default while honoring skill-specific ignore rules for visible files.
    - Fix older skill locks on reinstall or update, and leave the lock unchanged when a no-op update cannot verify the installed files.
