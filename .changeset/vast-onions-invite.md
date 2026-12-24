---
"@grasdouble/kitia": patch
---

Keep terminal lists, search, and filters usable with long catalogs
  - **User-Facing**
    - In Add, filters, column headings, the selected resource, its details, and actions stay on screen with long catalogs; the list scrolls with the arrow keys and the mouse wheel.
    - Escape while searching in Add clears the query and License filter without leaving the screen, and reopening Add restores the query, filters, sort, and selection.
    - Keys typed in any search field, menu, or prompt no longer trigger page shortcuts such as preview, help, marketplace, or quit.
    - Add filters open a menu under their control with a click, Enter, or Space; Catalog, Kind, and License menus offer only values compatible with the chosen catalog and kind.
    - In Add, changing the search query or a filter selects the first result, and the arrow keys keep moving the selection while you search.
    - Installed inventory scrolls only when the selection leaves the visible rows.
    - Scrolling long details, dialogs, and inspection views now shows the rest of the content instead of blank lines.
    - Arrow keys wrap from one end of a list to the other in Catalog, Add, installed plugins, Manage Catalog, and Revisions, and keep moving the selection while you search.
    - The mouse wheel moves the selection in the installed Catalog, installed plugins, marketplace management, and marketplace offers, also when the list is longer than its pane.
    - In marketplace management and offers, PgUp and PgDn move the selection by the rows shown when the details fit their pane, and scroll the details otherwise.
    - After a list has scrolled, Tab visits only the rows shown, in list order.
    - In a preview, Tab moves through source, audit, and file tree in that order, and Shift+Tab moves backward.
    - The dashboard no longer prints a Node listener warning over the screen.
    - At 140 × 50, the Catalog, installed plugins, Manage Catalog, marketplace management and offers, contribution form, and plugin install options keep their actions on screen, and lists scroll to the selection.
    - Long command approval requests keep their actions on screen and scroll, and installed details stay readable above the actions of a skill with an update.
    - Refreshing an unreachable catalog in Manage Catalog shows the error instead of closing the dashboard or discarding it, and Backspace in the removal and export dialogs no longer crashes it.
    - Pressing r on a catalog selection hidden by search no longer refreshes every catalog.
    - Git no longer asks for a username over the dashboard when a catalog repository is private or unreachable.
    - In the terminal and local Web dashboards, installed Catalog search matches every word, in any order, against scope, catalog, kind, status, description, and issues.
    - Manage Catalog search matches catalog names and repository URLs, no longer internal identifiers.
    - The final review of an installation, update, or uninstall shows its source, revision, and target folder.
    - A preview that is closed while loading no longer reappears over the next screen or dialog.
    - Escape in a preview's file search clears the search and returns to the previous pane.
