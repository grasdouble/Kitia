---
"@grasdouble/kitia": patch
---

Leave the hidden folders of AI clients out of the inventory
  - **User-Facing**
    - The dashboard, in the terminal and in the browser, no longer lists or offers to remove the copies that a client keeps in a hidden folder, such as `.claude/skills/.trash/` or `.staging/`. This applies to skills, agents, and instructions.
    - A hidden link to a folder among agents or instructions is ignored instead of making the inventory fail.
    - `contribute` refuses a copy from such a folder.
    - A skill, agent, or instruction that you put in a folder whose name starts with a dot is no longer listed either. Rename the folder without the dot to see it again.
