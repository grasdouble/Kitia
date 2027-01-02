---
"@grasdouble/kitia": patch
---

Stop the animated dashboard title when nobody uses the dashboard
  - **User-Facing**
    - The title of `kitia dashboard` and `kitia web` stops changing color 5 seconds after the last key, paste, or click, and moves again with the next one. An idle dashboard now uses almost no CPU instead of about a fifth of a core.
