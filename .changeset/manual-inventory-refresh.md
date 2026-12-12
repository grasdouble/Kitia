---
"@grasdouble/kitia": minor
---

Refresh the installed inventory and apply available skill updates
  - **User-Facing**
    - Use Refresh inventory below the filters in the dashboard or local web interface to rescan project and user installations. Press R from the terminal Inventory view to do the same.
    - Update all shows how many managed skills are eligible, regardless of inventory filters, and stays visible but disabled at zero. Press Shift+U in the dashboard to update both scopes, or use Update all in local web to update the active scope. For scripts, use `kitia update --available-skills`.
    - Pick up filesystem changes without modifying installed artifacts or refreshing catalog indexes. The refreshed list replaces the old one directly; any scan warnings or failures still appear.
    - Keep the dashboard's inventory filters and shortcut panel visible around the loading dialog at startup and during a rescan.
