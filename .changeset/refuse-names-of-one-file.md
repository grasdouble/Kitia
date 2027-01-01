---
"@grasdouble/kitia": patch
---

Refuse a skill with two files that your disk cannot both hold, instead of losing one of them
  - **User-Facing**
    - `install` and `update` refuse a skill with files such as `README.md` and `Readme.md` when they are one file on your disk, and name both. No file of the skill is written, and `--dry-run` fails in the same way. This also applies to names that only differ by their Unicode form, and to a file in the place of a directory.
    - `--force` does not accept such a skill, as it could not keep both files. In the dashboard, Update all skips it and says why.
    - A disk that distinguishes these names still installs both files. To know it, the review of such a skill tries the names in a temporary directory of the destination, also with `--dry-run`.
    - A skill that was installed with such names can be removed, and updated once its catalog keeps one of them, without `--force`.
