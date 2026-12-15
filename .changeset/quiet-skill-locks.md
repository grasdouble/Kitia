---
"@grasdouble/kitia": patch
---

Keep hidden and ignored skill paths out of installation locks
  - **User-Facing**
    - Skill locks and installed contributions honor the skill's own root and nested `.gitignore` rules. Reinstalling or updating a copy clears old fingerprints for excluded paths without touching those files.
    - Hidden paths stay out of skill locks and contributions, except for verified additions, edits, and deletions of eligible `.gitignore` files in contributions.
