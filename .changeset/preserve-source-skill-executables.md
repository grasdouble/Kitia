---
"@grasdouble/kitia": patch
---

Preserve executable permissions when installing or updating GitHub source skills
  - **User-Facing**
    - Keep scripts executable on macOS and Linux, using the exact installed Git revision rather than the catalog's latest revision.
    - Back up local edits and reinstall an affected skill if no update is available, then reapply the edits before proposing them to the catalog.
