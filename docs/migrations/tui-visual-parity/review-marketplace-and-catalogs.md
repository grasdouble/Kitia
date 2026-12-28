# TUI parity review: marketplace, Manage Catalog and contributions

Comparison of the legacy terminal dashboard (`app/src/tui/`) with the new one (`packages/tui/`, `packages/react-ui/`, `packages/node-adapters/`) at commit `caf7bef`. The Add screen, inventory, shared modals and global chrome are reviewed in `review-add-and-modals.md`.

**143 differences: 28 high, 71 medium, 44 low.**

- **High:** a function fails or is missing, information needed for a decision is lost, a safety step is weaker, or a surface is replaced by another one.
- **Medium:** visibly different layout, text, key or flow.
- **Low:** colour, spacing, wording or a rare case.

Legacy paths are relative to `app/src/tui/`, unless they start with `app/`. New paths are relative to `packages/`. Files in `packages/react-ui/` are shared with the Web UI, so terminal-only changes should be passed from `packages/tui/`.

## Method and captures

The code of both products was read side by side. Both dashboards were then run in a real pseudo-terminal with the same fixtures and real key presses or mouse events. An emulated screen keeps the colours. All 91 scenarios ran at 160x50 and 220x60. Excerpts come from the 160x50 captures. An entry without an excerpt describes a colour, a key, or behaviour that is visible in the captures or stated as read in the code.

Everything runs offline with a temporary HOME, fake `claude`, `copilot`, `omp`, `gh` and `pbcopy` commands, and local Git repositories.

```bash
cd /tmp/kitia-parity
python3 market-capture.py --list                          # scenario names
python3 market-capture.py -j 6                            # all scenarios, 160x50, both products
python3 market-capture.py --size 220x60 -j 6              # larger size
python3 market-capture.py --side new --only 'manage*'     # one product, some scenarios
python3 market-view.py manage-register                    # compact frames, only what changed between shots
python3 market-view.py --first --runs manage-register/01  # one frame, with colours
python3 market-compare.py --full manage-register/01-source
```

- `KITIA_PARITY_REPO` selects another checkout. The legacy side runs `app/dist/kitia.js`, so build it first. The new side runs from source.
- `market-scenarios.py` holds the fixtures and key scripts, `market-client.cjs` the fake commands.
- Results are in `market-out/<size>/<scenario>/`: `.txt` for the frame, `.runs` for `text`{foreground/background/attributes}, and `calls.*.log` for the commands that ran.
- After a fix changes a key, adapt the new side of the scenario script.

## Recommended order

1. Restore the functions that fail: Copilot Project installs (M058), plugin contributions with an `owner/name` source (M088), registration failures that are not shown (M075), typed text in contribution choices (M100).
2. Restore the safety steps: plugin and marketplace confirmations (M025 to M028, M077) and pull request submission (M093, M110).
3. Normalize marketplace sources and group registrations across clients (M037, M063). Many other rows, counts and labels follow from this.
4. Use the shared legacy dialog, loading and result modals on every marketplace page instead of inline text and numbered actions (M024, M029, M030, M055, M066).
5. Restore the full-screen source preview (M061) and the contribution review tabs (M104).
6. Restore keys and shortcut hints (M003 to M007, M067).
7. Apply the remaining layout and wording entries.

## Summary

**1. Shared by the marketplace pages**

| ID | Severity | Difference |
| --- | --- | --- |
| M001 | medium | Toolbar buttons have a blank row above, grey borders and key suffixes |
| M002 | medium | Focus is shown with inverse text instead of a marker |
| M003 | medium | Each button is its own Tab stop |
| M004 | medium | Space does not activate a focused control |
| M005 | medium | `/` does not open the search |
| M006 | medium | Escape clears the search text |
| M007 | medium | SHORTCUTS panel is static and plain |
| M008 | low | No rule under the workspace titles |
| M009 | low | Selection marker and cell padding differ |
| M010 | medium | Detail fields lose their colours and spacing |
| M011 | medium | Paging hint moves and the DETAILS title scrolls away |
| M012 | low | Search text is lost when another section is opened |

**2. Installed plugins**

| ID | Severity | Difference |
| --- | --- | --- |
| M013 | low | Extra "Installed native plugins" title |
| M014 | medium | Sort box: other width, no Kind mode, click does nothing |
| M015 | low | Scope switch is drawn differently |
| M016 | medium | Plugin rows are not magenta |
| M017 | low | Plugin kind line is dim instead of magenta |
| M018 | medium | STATUS shows load errors instead of the activation |
| M019 | medium | Client status lines are listed as table rows |
| M020 | medium | Different notice when a client cannot be read |
| M021 | low | Different empty texts |
| M022 | high | Details lack version, marketplace and activation |
| M023 | low | Copilot name and scope differ |
| M024 | high | Manage plugin dialog is replaced by a numbered list |
| M025 | high | Confirmation is an inline box without the review |
| M026 | high | Enter approves a plugin change |
| M027 | high | Uninstall warning and danger button are missing |
| M028 | high | Command approval requires typing a SHA-256 digest |
| M029 | medium | No loading modal while an action runs |
| M030 | medium | Results are a line under the workspace |
| M031 | medium | New "Inspect plugin" action prints an unnamed text block |
| M032 | medium | `D` does not hide the details |
| M033 | low | SHORTCUTS do not change while searching |
| M034 | medium | Search matches fewer fields |
| M035 | medium | Initial load and load errors replace the page |
| M036 | medium | Digits act without a visible focus |

**3. Marketplace offers**

| ID | Severity | Difference |
| --- | --- | --- |
| M037 | high | Copilot offers are listed twice |
| M038 | high | Installed plugins without an offer are missing |
| M039 | low | CLIENTS column format |
| M040 | low | Details title and kind differ |
| M041 | medium | Details show one client and a new variant control |
| M042 | medium | SOURCE shows the marketplace instead of the plugin source |
| M043 | medium | Enter does not install |
| M044 | low | Digits select an offer |
| M045 | low | Focused row gets a cyan background |
| M046 | high | Client and Marketplace filters have no menu |
| M047 | medium | Filter labels and choices differ |
| M048 | low | Sort mode name and selection |
| M049 | medium | Search matches fewer fields |
| M050 | medium | One empty text for every situation |
| M051 | medium | Marketplaces without offers count as issues |
| M052 | medium | Issues open inline with raw client names |
| M053 | high | No issue is reported when no client is installed |
| M054 | medium | Loading and reloading look different |
| M055 | high | Install flow is one technical dialog |
| M056 | medium | Installed offers list Update, Enable, Disable and Uninstall |
| M057 | medium | Confirmation and result stay inside the dialog |
| M058 | high | Copilot Project installation fails |
| M059 | high | Project activation review is missing |
| M060 | low | Install scope control |
| M061 | high | Preview does not open the source |
| M062 | medium | Preview has no loading modal, and errors are inline |

**4. Manage Marketplaces**

| ID | Severity | Difference |
| --- | --- | --- |
| M063 | high | Registrations are not grouped |
| M064 | medium | Built-in and CATALOGS information is missing |
| M065 | low | Clients are abbreviated on one line |
| M066 | high | Framed actions are replaced by numbered text |
| M067 | medium | Keys differ |
| M068 | medium | No client picker for refresh, remove and contribute |
| M069 | low | Built-in marketplace can be registered elsewhere |
| M070 | medium | Register dialog is one raw form |
| M071 | low | Long sources wrap instead of keeping their end |
| M072 | medium | Enter on an empty source ends editing |
| M073 | low | Register selected clients does nothing without a choice |
| M074 | medium | Registration review lacks its explanation |
| M075 | high | Registration failures are not shown |
| M076 | medium | Refresh confirmation lacks context |
| M077 | high | Remove confirmation lacks context, and Enter confirms |
| M078 | medium | Refresh and remove give no result |
| M079 | medium | Action errors are plain text under the workspace |
| M080 | medium | Running actions use a status line |
| M081 | low | Registration result of a row is placed in the details |
| M082 | low | Selection moves after a change |
| M083 | low | Second sort mode differs |
| M084 | medium | Search does not match the source |
| M085 | medium | Empty clients count as issues |
| M086 | medium | Unavailable clients have no reason |
| M087 | medium | Loading replaces the page, reloading shows nothing |

**5. Plugin contribution**

| ID | Severity | Difference |
| --- | --- | --- |
| M088 | high | `owner/name` marketplaces cannot receive a contribution |
| M089 | high | Short dialogs are replaced by a full-page form |
| M090 | low | Field labels have no examples |
| M091 | medium | No loading state while the review is prepared |
| M092 | high | Review shows full files instead of a diff |
| M093 | high | Pull request is submitted without a confirmation |
| M094 | high | Pull request description is empty |
| M095 | medium | Success screen differs |
| M096 | low | Escape returns to the filled form after a submission |
| M097 | low | Unsupported source message is less helpful |

**6. Standalone contribution**

| ID | Severity | Difference |
| --- | --- | --- |
| M098 | medium | Contribution is a bare page instead of a framed screen |
| M099 | high | Prefilled lists are replaced by free text |
| M100 | high | Typing changes a choice field |
| M101 | medium | Destination label does not say that it is the parent directory |
| M102 | medium | Choices have no menu |
| M103 | low | Shift+Tab moves forward |
| M104 | high | Review tabs, file tree and preview are missing |
| M105 | high | Files cannot be excluded |
| M106 | medium | No file search |
| M107 | low | Target summary differs |
| M108 | medium | Editing the title or description clears it |
| M109 | low | Review keys differ |
| M110 | high | No confirmation before the pull request |
| M111 | medium | Loading states are missing |
| M112 | medium | No success screen |
| M113 | medium | GitHub errors show the raw command |
| M114 | medium | Missing catalogs are not explained |
| M115 | low | `R` does not reload the options |

**7. Manage Catalog**

| ID | Severity | Difference |
| --- | --- | --- |
| M116 | low | Buttons are two columns apart |
| M117 | low | Label and card colours differ |
| M118 | low | Workspace height differs |
| M119 | medium | Card actions lose their frames at 160x50 |
| M120 | medium | Unreachable catalogs have another status |
| M121 | low | Blank rows before REPOSITORY |
| M122 | low | List shows a position line |
| M123 | medium | Search keeps a hidden catalog selected |
| M124 | low | No match keeps an empty details pane |
| M125 | low | A click does not focus Sort by |
| M126 | medium | Backspace opens the removal dialog |
| M127 | low | Fast wheel movement |
| M128 | medium | Buttons are separate Tab stops |

**8. Manage Catalog dialogs**

| ID | Severity | Difference |
| --- | --- | --- |
| M129 | medium | Dialog frame and background |
| M130 | medium | Dialog buttons |
| M131 | medium | Dialog keys are a dim line instead of a panel |
| M132 | low | Dialog size and position |
| M133 | medium | Setup and artifact kind choices |
| M134 | medium | Running changes keep the dialog instead of LOADING |
| M135 | low | Unused loading modal with another title |
| M136 | medium | Refresh failure of one catalog |
| M137 | low | Long errors wrap differently |
| M138 | medium | Failed export shows the whole configuration |
| M139 | low | Pasted import text |
| M140 | low | Import choice window |
| M141 | medium | Import result order and colour |
| M142 | low | Ignored catalogs in the import result |
| M143 | low | Import of an empty source list |

## 1. Shared by the marketplace pages

These entries apply to installed plugins, offers and Manage Marketplaces.

### M001 — Toolbar buttons have a blank row above, grey borders and key suffixes

- **Severity:** medium
- **Surface:** Marketplace pages
- **Legacy:** The buttons follow the filters directly. Borders and labels are white, and labels carry no key (`components/button/button.mts:30-82`).
- **New:** A blank row precedes the buttons, borders are grey, and labels end with `(r)`, `(a)`, `(g)`, `(n)` or `(p)` (`tui/src/plugins/workspace.js:103-139`, `tui/src/dashboard/primitives.js:215-227`). The workspace loses one row.
- **Fix:** Remove the row gap and the suffixes, and use the legacy border colour in `tui/src/dashboard/primitives.js` (`Action`).

Legacy (`plugins-digit/01-digit`):

```text
Search
╭──────────────────────────────────────────────────────────────────────────────────────────────────
│ Search resources…
╰──────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────╮  ╭─────╮  ╭────────────────────╮
│ Refresh inventory │  │ Add │  │ Manage Marketplace │
╰───────────────────╯  ╰─────╯  ╰────────────────────╯
╭───────┬──────────╮
│› User │  Project │
╰───────┴──────────╯
```

New (`manage-keys/02-escape`):

```text
Search
╭───────────────────────────────────────────────────────────────────────────────────────────────────
│ Search resources…
╰───────────────────────────────────────────────────────────────────────────────────────────────────

╭───────────────────────╮  ╭─────────╮  ╭────────────────────────╮
│ Refresh inventory (r) │  │ Add (a) │  │ Manage Marketplace (g) │
╰───────────────────────╯  ╰─────────╯  ╰────────────────────────╯

╭────────────────────╮
│ › User     Project │
╰────────────────────╯
```

### M002 — Focus is shown with inverse text instead of a marker

- **Severity:** medium
- **Surface:** Marketplace pages
- **Legacy:** The focused button shows `│› Presets│` with a cyan label and border (`components/button/button.mts:51-63`). A focused field gets a `›` before its label and a cyan border.
- **New:** The focused button and field value use inverse video, without a marker in the button (`tui/src/dashboard/primitives.js:253,271`).
- **Fix:** Render the marker and cyan label in `Action` and `Control`, `tui/src/dashboard/primitives.js`.

### M003 — Each button is its own Tab stop

- **Severity:** medium
- **Surface:** Marketplace pages
- **Legacy:** The actions are one Tab stop. `←`/`→` move between them and skip disabled ones (`plugin-screen.mts:855-862,888-891`). The section tabs and the list are Tab stops too.
- **New:** Every button is a separate stop, arrows do not move between them, and the section tabs and list are not Tab stops (`tui/src/dashboard/primitives.js:229-250`).
- **Fix:** Add a grouped action focus to the toolbar and the detail actions, and add tabs and list to the focus order in `tui/src/plugins/workspace.js`.

### M004 — Space does not activate a focused control

- **Severity:** medium
- **Surface:** Marketplace pages, Manage Catalog
- **Legacy:** Enter and Space both activate the focused button, sort box or option (`plugin-screen.mts:881-891`).
- **New:** `Action` only handles Enter (`tui/src/dashboard/primitives.js:240`). See `marketplace-space` and `catalogs-actions/02-space`.
- **Fix:** Accept Space in `Action`, `tui/src/dashboard/primitives.js:240`.

### M005 — `/` does not open the search

- **Severity:** medium
- **Surface:** Offers, Manage Marketplaces
- **Legacy:** `/` and `F` focus the search (`plugin-screen.mts:894`).
- **New:** Only `F` works. After `/`, typed letters run shortcuts instead of filling the field (`tui/src/dashboard/primitives.js:292-318`).
- **Fix:** Handle `/` in `Field`, `tui/src/dashboard/primitives.js`.

### M006 — Escape clears the search text

- **Severity:** medium
- **Surface:** Offers, Manage Marketplaces
- **Legacy:** Escape leaves the field and keeps the query (`plugin-screen.mts:871`).
- **New:** Escape leaves the field and clears it (`tui/src/dashboard/primitives.js:281-290`).
- **Fix:** Let the page choose whether Escape clears, in `tui/src/dashboard/primitives.js` (`fieldInput`).

### M007 — SHORTCUTS panel is static and plain

- **Severity:** medium
- **Surface:** Marketplace pages
- **Legacy:** Hints follow the selection: `Enter install`, `+ add to clients` and `Delete remove` only appear when they work (`plugin-screen.mts:316-345`). Text is dim, keys are bold cyan (`components/shortcuts/shortcut-hint.mts:10-40`). On installed plugins a rule follows the title.
- **New:** Each page has fixed text in the default colour, without highlighted keys or rule (`tui/src/dashboard/chrome.js:46-90`). A blank row separates it from the workspace.
- **Fix:** Pass the available actions to `ShortcutPanel` and highlight keys, `tui/src/dashboard/chrome.js`.

Legacy (`manage-add-clients/01-selected`):

```text
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ SHORTCUTS
│ Actions: R refresh · C contribute · A register · + add to clients · Delete remove · Shift+R reload
│ Filters: / search
│ Navigation: I Catalog · M Marketplace · ↑↓ navigate · Esc back · Q quit
└────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

New (`manage-add-clients/01-selected`):

```text
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ SHORTCUTS
│ Actions: A register · L reload · 1–9 details actions · Esc back
│ Filters: F search · S sort
│ Navigation: ↑↓ select · Tab focus · I Catalog · M Marketplace · ? guide · Q quit
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

### M008 — No rule under the workspace titles

- **Severity:** low
- **Surface:** Marketplace pages
- **Legacy:** A `──┼──` rule separates the titles from the content, and column headings are bold grey.
- **New:** There is no rule, and headings are dim in the default colour (`tui/src/dashboard/workspace.js:268-292,352-365`).
- **Fix:** Add the rule in `TablePane` and `DetailsPane`, `tui/src/dashboard/workspace.js`.

Legacy (`manage-add-clients/01-selected`):

```text
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│MANAGE MARKETPLACES                                                                                         1 results│ DETAILS                              │
│─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼ ─────────────────────────────────────│
│  MARKETPLACE                                                                                     CLIENTS            │ marketplace                          │
│› team-tools                                                                                      Claude/Copilot     │                                      │
│                                                                                                                     │ team-tools                           │
```

New (`manage-add-clients/01-selected`):

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ MANAGE MARKETPLACES                                                                                       3 results │ DETAILS                                │
│   MARKETPLACE                                                                    CLIENTS                            │ marketplace                            │
│ › team-tools                                                                     Claude                             │ team-tools                             │
│   team-tools                                                                     Copilot                            │ Registered marketplace                 │
```

### M009 — Selection marker and cell padding differ

- **Severity:** low
- **Surface:** Marketplace pages, Manage Catalog
- **Legacy:** Installed plugins and catalogs use a two-column marker (`›  name`), and the list touches its border (`screens/inventory.mts:241-256`).
- **New:** All lists use `› name` with one column of padding (`tui/src/plugins/native.js:45-60`, `tui/src/catalog-management/screen.js:85-104`).
- **Fix:** Use the legacy marker column in those two row renderers.

### M010 — Detail fields lose their colours and spacing

- **Severity:** medium
- **Surface:** Marketplace pages
- **Legacy:** Labels are bold white and values are grey (`components/detail-fields.mts:13-60`). A blank line separates the kind, name, description and, for installed plugins, each field.
- **New:** Values use the default colour, and no blank line separates anything (`tui/src/plugins/native.js:77-92`, `tui/src/plugins/index.js:94-109`, `react-ui/src/dashboard/marketplace.js:256-300`).
- **Fix:** Reuse the inventory detail field renderer in the three marketplace detail panes.

Legacy (`plugins-digit/01-digit`):

```text
sults│ DETAILS                     PgUp/PgDn│
─────┼ ─────────────────────────────────────│
     │ plugin                               │
     │                                      │
     │ review@team-tools                    │
     │                                      │
     │ Native plugin installed by the       │
     │ client.                              │
     │                                      │
     │ CLIENT                               │
     │ Claude Code                          │
     │                                      │
     │ SCOPE                                │
     │ user                                 │
     │                                      │
     │ VERSION                              │
     │ 1.2.0                                │
     │                                      │
     │ ╭───────────────╮                    │
     │ │ Manage plugin │                    │
     │ ╰───────────────╯                    │
────────────────────────────────────────────┘
```

New (`manage-keys/02-escape`):

```text
─────────────────────────────────────────────┐
lts │ DETAILS                                │
    │ plugin                                 │
    │ review@team-tools                      │
    │ Native plugin installed by the client. │
    │ CLIENT                                 │
    │ Claude Code                            │
    │ SCOPE                                  │
    │ user                                   │
    │ ACTIONS                                │
    │ 3. Update                              │
    │ 4. Enable                              │
    │ 5. Disable                             │
    │ 6. Uninstall                           │
    │ 7. Inspect plugin                      │
    │                                        │
    │                                        │
    │                                        │
    │                                        │
    │                                        │
─────────────────────────────────────────────┘
```

### M011 — Paging hint moves and the DETAILS title scrolls away

- **Severity:** medium
- **Surface:** Marketplace pages, Manage Catalog
- **Legacy:** `PgUp/PgDn` appears in the DETAILS header when the text overflows. The header stays visible (`components/selection-details.mts:50`).
- **New:** A `Scroll: PgUp/PgDn, wheel (1/2)` line takes the last row, and DETAILS is part of the scrolled text (`tui/src/dashboard/primitives.js:415-465`, `tui/src/plugins/native.js:120-126`).
- **Fix:** Render the title outside `ScrollContent` and put the hint in it, `tui/src/dashboard/workspace.js` (`DetailsPane`).

### M012 — Search text is lost when another section is opened

- **Severity:** low
- **Surface:** Installed plugins
- **Legacy:** The installed plugin query is kept, and is shared with the inventory (`marketplace-state/03-back`).
- **New:** The query is empty after a visit to Catalog (`tui/src/plugins/native.js:439-451`).
- **Fix:** Keep the query outside the page component, as `tui/src/catalog-management/index.js:7` does.


## 2. Installed plugins

### M013 — Extra "Installed native plugins" title

- **Severity:** low
- **Surface:** Installed plugins
- **Legacy:** No title is shown above the workspace.
- **New:** The page adds a title and a blank row (`tui/src/plugins/native.js:188`).
- **Fix:** Do not render the title when `dashboardControls` is set, `tui/src/plugins/native.js`.

Legacy (`plugins-digit/01-digit`):

```text
╭───────┬──────────╮
│› User │  Project │
╰───────┴──────────╯

┌────────────────────────────────────────────────────────────────────────────────────────────────────────────
│PLUGINS
│────────────────────────────────────────────────────────────────────────────────────────────────────────────
│   RESOURCE                                                                KIND             STATUS
│›  review@team-tools [claude]                                              plugin           Enabled
```

New (`manage-keys/02-escape`):

```text
╭────────────────────╮
│ › User     Project │
╰────────────────────╯
Installed native plugins

┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ PLUGINS                                                                                                   3
│   RESOURCE                                                                KIND              STATUS
│ › review@team-tools [claude]                                              plugin            Enabled
```

### M014 — Sort box: other width, no Kind mode, click does nothing

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** The box takes one third of the row. Modes are Default, Name and Kind (`dashboard.mts:243-250`), and a click cycles them.
- **New:** The box is as wide as its value and resizes. Modes are Default and Name (`tui/src/plugins/workspace.js:94-97`). A click only focuses it.
- **Fix:** Add Kind, a fixed width and click cycling in `tui/src/plugins/workspace.js` and `Select`.

### M015 — Scope switch is drawn differently

- **Severity:** low
- **Surface:** Installed plugins
- **Legacy:** `│› User │  Project │` with `┬`/`┴` separators (`components/resource-browser.mts:220-242`).
- **New:** `│ › User     Project │` without a separator (`tui/src/dashboard/primitives.js:322-375`).
- **Fix:** Draw the separator in `Select`, `tui/src/dashboard/primitives.js`.

### M016 — Plugin rows are not magenta

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** Unselected rows use the plugin colour, magenta (`colors.ts:12,75`, `screens/inventory.mts:288`).
- **New:** Rows use the default colour (`tui/src/plugins/native.js:45-56`).
- **Fix:** Pass `semantic.kind.plugin` as the row tone in `PluginRow`.

### M017 — Plugin kind line is dim instead of magenta

- **Severity:** low
- **Surface:** Installed plugins and offers, details
- **Legacy:** The first detail line `plugin` is magenta (`components/selection-details.mts:31`).
- **New:** It is dim (`tui/src/plugins/native.js:80`).
- **Fix:** Use the kind colour in `pluginDetails`.

### M018 — STATUS shows load errors instead of the activation

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** STATUS is Enabled, Disabled or Installed (`screens/inventory.mts:262-267`). The reported error is in the details.
- **New:** STATUS shows `Hook failed to load` and hides whether the plugin is enabled (`tui/src/plugins/native.js:53`).
- **Fix:** Show the activation in the row and the status in the details, `tui/src/plugins/native.js`.

Legacy (`marketplace-state/03-back`):

```text
│   RESOURCE                                                               KIND             STATUS
│›  broken@official [claude]                                               plugin           Enabled
```

New (`marketplace-state/03-back`):

```text
│   RESOURCE                                                                KIND              STATUS
│ › broken@official [claude]                                                plugin            Hook failed to load
│ Copilot: no installed marketplace plugins
│ Oh My Pi: no installed marketplace plugins
```

### M019 — Client status lines are listed as table rows

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** Only plugins are listed.
- **New:** Lines such as `Oh My Pi: no installed marketplace plugins` and client errors follow the rows (`tui/src/plugins/native.js:62-70,157`).
- **Fix:** Remove them from the table; show client errors as described in M020.

### M020 — Different notice when a client cannot be read

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** `Native plugin inventory is incomplete. Open Marketplace (M) for details.` or `Native plugin inventory is unavailable.`, in the warning colour (`screens/inventory.mts:149-152`).
- **New:** `Native plugin inventory is incomplete. See the client diagnostics below.`, dim, and no separate text when nothing can be read (`tui/src/plugins/workspace.js:138`).
- **Fix:** Restore both texts and their colour in `tui/src/plugins/workspace.js`.

### M021 — Different empty texts

- **Severity:** low
- **Surface:** Installed plugins
- **Legacy:** `No matching resources.` in the list and `No resources found.` in the details (`screens/inventory.mts:285,415`).
- **New:** `No installed native marketplace plugins.`, `No plugins match the current filters.` and `Select an installed plugin to view details.` (`tui/src/plugins/native.js:72-81`).
- **Fix:** Use the legacy texts in `emptyPluginMessage` and `pluginDetails`.

### M022 — Details lack version, marketplace and activation

- **Severity:** high
- **Surface:** Installed plugins
- **Legacy:** CLIENT, SCOPE, VERSION, MARKETPLACE, ACTIVATION and STATUS (`screens/inventory.mts:371-385`).
- **New:** Only CLIENT and SCOPE (`tui/src/plugins/native.js:77-92`).
- **Fix:** Add the four fields to `pluginDetails`.

### M023 — Copilot name and scope differ

- **Severity:** low
- **Surface:** Installed plugins
- **Legacy:** `GitHub Copilot CLI` and scope `profile` (`screens/inventory.mts:372-373`).
- **New:** `Copilot` and scope `user` (`tui/src/plugins/native.js:43,90`).
- **Fix:** Use the legacy client names and scope label in `tui/src/plugins/native.js`.

### M024 — Manage plugin dialog is replaced by a numbered list

- **Severity:** high
- **Surface:** Installed plugins
- **Legacy:** The details have a `Manage plugin` button. It and Enter open `MANAGE PLUGIN` with an Action drop-down, REVIEW and CANCEL (`features/plugin-actions.mts:295-300,375-400`).
- **New:** The details list `3. Update` to `7. Inspect plugin` as plain text. A digit starts the action. Enter does nothing (`tui/src/plugins/native.js:94-122,263-267`).
- **Fix:** Restore the button and dialog in `tui/src/plugins/native.js`; remove digit activation.

Legacy (`plugins-manage/01-dialog`):

```text
─────────│ review@team-tools                                            │──────────────────────────────────────────────┐
         │ Claude Code · user                                           │results│ DETAILS                     PgUp/PgDn│
─────────│ › Action                                                     │───────┼ ─────────────────────────────────────│
         │ ╭──────────────────────────────────────────────────────────╮ │       │ plugin                               │
         │ │ Update▾                                                  │ │       │                                      │
         │ ╰──────────────────────────────────────────────────────────╯ │       │ review@team-tools                    │
         │                                        ╭────────╮ ╭────────╮ │       │                                      │
         │                                        │ REVIEW │ │ CANCEL │ │       │ Native plugin installed by the       │
         │                                        ╰────────╯ ╰────────╯ │       │ client.                              │
         └──────────────────────────────────────────────────────────────┘       │                                      │
                                                                                │ CLIENT                               │
         ┌──────────────────────────────────────────────────────────────┐       │ Claude Code                          │
         │ SHORTCUTS                                                    │       │                                      │
         │ ──────────────────────────────────────────────────────────── │       │ SCOPE                                │
         │ Actions                                                      │       │ user                                 │
         │ ENTER / SPACE ACTIVATE                                       │       │                                      │
         │ Navigation                                                   │       │ VERSION                              │
         │ TAB MOVE · ESC BACK                                          │       │ 1.2.0                                │
         └──────────────────────────────────────────────────────────────┘       │                                      │
                                                                                │ ╭───────────────╮                    │
                                                                                │ │ Manage plugin │                    │
                                                                                │ ╰───────────────╯                    │
───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

New (`plugins-manage/01-dialog`):

```text
────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
                                                                     3 results │ DETAILS                                │
                                     KIND              STATUS                  │ plugin                                 │
                                     plugin            Enabled                 │ review@team-tools                      │
                                     plugin            Disabled                │ Native plugin installed by the client. │
                                     plugin            Enabled                 │ CLIENT                                 │
ugins                                                                          │ Claude Code                            │
                                                                               │ SCOPE                                  │
                                                                               │ user                                   │
                                                                               │ ACTIONS                                │
                                                                               │ 3. Update                              │
                                                                               │ 4. Enable                              │
                                                                               │ 5. Disable                             │
                                                                               │ 6. Uninstall                           │
                                                                               │ 7. Inspect plugin                      │
                                                                               │                                        │
```

### M025 — Confirmation is an inline box without the review

- **Severity:** high
- **Surface:** Installed plugins
- **Legacy:** A yellow modal shows the operation, provenance, client, scope, components, and a warning that plugins run code with your permissions (`features/plugin-actions.mts:103-127`).
- **New:** A white box above the list shows `uninstall review@team-tools user` and pushes the page down (`tui/src/plugins/native.js:307-332`).
- **Fix:** Show the prepared review in the shared dialog, `tui/src/plugins/native.js` (`NativeConsent`).

Legacy (`plugins-uninstall/01-review`):

```text
 ┌─ CONFIRM UNINSTALL ──────────────────────────────────────────┐
─│ uninstall: review@team-tools                                 │───
 │ Provenance: acme/team-tools                                  │res
─│ Client: Claude Code                                          │───
 │ Scope: user                                                  │
 │ Components: Unknown                                          │
 │ Review only; not a security audit. Plugins can run code with │
 │ your permissions.                                            │
 │ Native uninstall can delete saved plugin data.               │
 │                                     ╭────────╮ ╭───────────╮ │
 │                                     │ CANCEL │ │ UNINSTALL │ │
 │                                     ╰────────╯ ╰───────────╯ │
 └──────────────────────────────────────────────────────────────┘
```

New (`plugins-uninstall/01-review`):

```text
╭───────────────────────────────────────────────────────────
│ Confirm native plugin action
│ uninstall review@team-tools user
│ Press Y or Enter to approve; N or Esc to cancel.
╰───────────────────────────────────────────────────────────
```

### M026 — Enter approves a plugin change

- **Severity:** high
- **Surface:** Installed plugins, offer install
- **Legacy:** Cancel is selected first, so Enter cancels. Approval needs `Y` or `→` then Enter (`features/plugin-actions.mts:126,61`).
- **New:** Enter approves immediately (`tui/src/plugins/native.js:281-285`).
- **Fix:** Default to Cancel in `handleConsentInput`.

### M027 — Uninstall warning and danger button are missing

- **Severity:** high
- **Surface:** Installed plugins
- **Legacy:** `Native uninstall can delete saved plugin data.` and a red UNINSTALL button.
- **New:** Neither is shown (`tui/src/plugins/native.js:307-332`).
- **Fix:** Add the notice and tone to `NativeConsent`.

### M028 — Command approval requires typing a SHA-256 digest

- **Severity:** high
- **Surface:** Installed plugins
- **Legacy:** `NATIVE APPROVAL REQUIRED` shows the command and has CANCEL and APPROVE (`features/plugin-actions.mts:182-200`).
- **New:** The user must type 64 characters exactly (`tui/src/plugins/native.js:274-279,315-329`). Any other text cancels the update.
- **Fix:** Use an approve button and send the digest from the review, `tui/src/plugins/native.js`.

Legacy (`plugins-update-approval/02-approval`):

```text
 ┌─ NATIVE APPROVAL REQUIRED ───────────────────────────────────┐
─│ This plugin declares a command to run.                       │───
 │ Claude requests approval for this exact command:             │res
─│ npx review-setup --yes && node ./setup.js                    │───
 │ --with-a-long-argument=value                                 │
 │                                       ╭────────╮ ╭─────────╮ │
 │                                       │ CANCEL │ │ APPROVE │ │
 │                                       ╰────────╯ ╰─────────╯ │
 └──────────────────────────────────────────────────────────────┘
```

New (`plugins-update-approval/02-approval`):

```text
╭────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Approve exact native command
│ update review@team-tools user
│ npx review-setup --yes && node ./setup.js --with-a-long-argument=value
│ Type this exact SHA-256 digest and press Enter: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
╰────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

### M029 — No loading modal while an action runs

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** LOADING with the sleeping cat and `Applying native plugin action...` (`features/plugin-actions.mts:182`). `Preparing native plugin action...` comes first.
- **New:** A text line above the list, which moves the page by one row (`tui/src/plugins/native.js:514,541`).
- **Fix:** Use the shared loading modal in `tui/src/plugins/operation.js`.

Legacy (`plugins-action-running/01-running`):

```text
───────────────────────────────────────────────────────────────────────
┌─ LOADING ────────────────────────────────────────────────────────────
│ Applying native plugin action...
│                            /\_/\        Z
│                           (-.-  )___
│                            (___/____)
└──────────────────────────────────────────────────────────────────────
```

New (`plugins-action-running/01-running`):

```text
╭────────────────────╮
│ › User     Project │
╰────────────────────╯
Applying native plugin action: disable review@team-tools… Ctrl+C quits Kitia.
Installed native plugins

┌─────────────────────────────────────────────────────────────────────────────────────────
│ PLUGINS
```

### M030 — Results are a line under the workspace

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** `PLUGIN ACTION COMPLETE` or `PLUGIN ACTION FAILED` modal with CLOSE (`features/plugin-actions.mts:200-205`).
- **New:** A coloured line stays below the workspace until the next action (`tui/src/plugins/native.js:340-386`).
- **Fix:** Show the result in the shared dialog.

Legacy (`plugins-action-running/02-done`):

```text
 ┌─ PLUGIN ACTION COMPLETE ─────────────────────────────────────┐
─│ Fixture applied disable review@team-tools --scope user       │───
 │ --json                                                       │res
─│                                                    ╭───────╮ │───
 │                                                    │ CLOSE │ │
 │                                                    ╰───────╯ │
 └──────────────────────────────────────────────────────────────┘
```

New (`plugins-action-running/02-done`):

```text
│
│
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────
disable review@team-tools: Complete · Fixture applied disable review@team-tools --scope user --json
```

### M031 — New "Inspect plugin" action prints an unnamed text block

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** Installed plugins have no inspection action.
- **New:** `7. Inspect plugin` prints `Plugin inspection ·` without a name under the workspace (`react-ui/src/plugins/index.js:168-170`).
- **Fix:** Remove it from installed plugins, or open the full-screen preview.

### M032 — `D` does not hide the details

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** `D` toggles the DETAILS pane (`dashboard.mts:1262`), and SHORTCUTS lists `? guide · D details`.
- **New:** `D` does nothing, and the Display line is missing (`tui/src/dashboard/chrome.js:62-66`).
- **Fix:** Add the toggle to `tui/src/plugins/native.js` and the hint to `tui/src/dashboard/chrome.js`.

### M033 — SHORTCUTS do not change while searching

- **Severity:** low
- **Surface:** Installed plugins
- **Legacy:** The panel lists the typing keys (Backspace, Enter, Esc) while the search is active.
- **New:** The panel stays the same (`tui/src/dashboard/chrome.js:62-66`).
- **Fix:** Use `useSearching` in `ShortcutPanel`.

### M034 — Search matches fewer fields

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** The query also matches the client label, marketplace, scope, version, description and status (`app/src/presentation/native-plugin-inventory.ts:17-30`).
- **New:** Only the ID and the raw client name match, so `copilot cli` finds nothing (`tui/src/plugins/native.js:595-601`).
- **Fix:** Match the legacy fields in `visiblePlugins`.

### M035 — Initial load and load errors replace the page

- **Severity:** medium
- **Surface:** Installed plugins (read in the code)
- **Legacy:** The page stays visible with its loading or warning text.
- **New:** The page becomes the single line `Loading installed plugins…`, or the error text (`react-ui/src/dashboard/marketplace.js:539-541`). The toolbar is part of the replaced content, so Add and Manage Marketplace are not available either.
- **Fix:** Render the terminal workspace with a loading or error state, `react-ui/src/dashboard/marketplace.js`.

### M036 — Digits act without a visible focus

- **Severity:** medium
- **Surface:** Installed plugins
- **Legacy:** Digits 1 and 2 only switch the scope.
- **New:** Digits from 3 open a confirmation for an action, although SHORTCUTS do not list them (`tui/src/plugins/native.js:152-155,263-267`; `plugins-digit`).
- **Fix:** Remove digit activation together with M024.


## 3. Marketplace offers

### M037 — Copilot offers are listed twice

- **Severity:** high
- **Surface:** Offers
- **Legacy:** A plugin offered by Claude, Copilot and Oh My Pi from one repository is one row (`app/src/presentation/marketplaces.ts:42-47`, `app/src/core/plugins/repository.ts:3-8`).
- **New:** Copilot reports `GitHub: owner/name`. That form is not recognized, so each Copilot offer gets its own row (`react-ui/src/dashboard/marketplace.js:20-25`).
- **Fix:** Strip the `GitHub: ` prefix in `marketplaceIdentity`, or normalize the source in `node-adapters/src/plugins/`.

Legacy (`offers-digit/01-digit`):

```text
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│MARKETPLACE OFFERS                                                                                          7 res
│─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│  PLUGIN                                                                                          CLIENTS
│› auditor                                                                                         Claude
│  zen                                                                                             Claude
│  review                                                                                          Claude/Copilot/
│  deploy                                                                                          Claude/Copilot/
│  workiq                                                                                          Copilot
│  formatter                                                                                       Claude
│  broken                                                                                          Claude
│
```

New (`offers-digit/01-digit`):

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ MARKETPLACE OFFERS                                                                                        7 resul
│   PLUGIN                                                                         CLIENTS
│   auditor                                                                        Claude
│   zen                                                                            Claude
│ › review                                                                         Claude / Oh My Pi
│   deploy                                                                         Claude / Oh My Pi
│   workiq                                                                         Copilot
│   review                                                                         Copilot
│   deploy                                                                         Copilot
│
```

### M038 — Installed plugins without an offer are missing

- **Severity:** high
- **Surface:** Offers
- **Legacy:** Installed plugins that their marketplace no longer offers are added to the list (`plugin-screen.mts:124`, `app/src/presentation/marketplaces.ts:100-118`).
- **New:** They are not listed, for example `formatter` and `broken` (`react-ui/src/dashboard/marketplace.js:27-37`).
- **Fix:** Merge the installed inventory into the offers, `react-ui/src/dashboard/marketplace.js`.

### M039 — CLIENTS column format

- **Severity:** low
- **Surface:** Offers and Manage Marketplaces
- **Legacy:** Nineteen columns wide, `Claude/Copilot/OMP`.
- **New:** 30 % wide, `Claude / Oh My Pi` (`tui/src/plugins/workspace.js:18-22,49`).
- **Fix:** Use the legacy labels, separator and width in `tui/src/plugins/workspace.js`.

### M040 — Details title and kind differ

- **Severity:** low
- **Surface:** Offers
- **Legacy:** Kind line `plugin`, then the name `auditor` (`plugin-screen.mts:1020-1027`).
- **New:** No kind line, and the full ID `auditor@official` (`react-ui/src/dashboard/marketplace.js:256-259`).
- **Fix:** Render kind and short name in `createOfferDetails`.

### M041 — Details show one client and a new variant control

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** CLIENT lists every client that offers the plugin (`plugin-screen.mts:1030-1036`). The client is chosen when installing.
- **New:** CLIENT shows one client. `Plugin offer: claude · team-tools (←/→)` changes it (`react-ui/src/dashboard/marketplace.js:305-316`).
- **Fix:** List all clients and move the choice into the install flow.

Legacy (`offers-mouse/01-row`):

```text
sults│ DETAILS                              │
─────┼ ─────────────────────────────────────│
     │ plugin                               │
     │                                      │
     │ review                               │
/OMP │                                      │
/OMP │ Reviews pull requests.               │
     │                                      │
     │ CLIENT                               │
     │ Claude Code, GitHub Copilot CLI, Oh  │
     │ My Pi                                │
     │ MARKETPLACE                          │
     │ team-tools                           │
     │ SOURCE                               │
     │ ./plugins/review                     │
     │ VERSION                              │
     │ 1.2.0                                │
     │ ╭────────────────╮                   │
     │ │ Install plugin │                   │
     │ ╰────────────────╯                   │
     │ ╭─────────────────╮                  │
     │ │ Preview / audit │                  │
     │ ╰─────────────────╯                  │
     │                                      │
     │                                      │
     │                                      │
────────────────────────────────────────────┘
```

New (`offers-mouse/01-row`):

```text
lts │ DETAILS                                │
    │ review@team-tools                      │
    │ Reviews pull requests.                 │
    │ CLIENT                                 │
    │ Claude Code                            │
    │ MARKETPLACE                            │
    │ team-tools                             │
    │ SOURCE                                 │
    │ acme/team-tools                        │
    │ VERSION                                │
    │ 1.2.0                                  │
    │ Plugin offer: claude · team-tools      │
    │ (←/→)                                  │
    │                                        │
    │ ╭────────────────────╮                 │
    │ │ Install plugin (n) │                 │
    │ ╰────────────────────╯                 │
    │ ╭─────────────────────╮                │
    │ │ Preview / audit (p) │                │
    │ ╰─────────────────────╯                │
    │                                        │
    │                                        │
```

### M042 — SOURCE shows the marketplace instead of the plugin source

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** The plugin provenance, for example `./plugins/auditor`, or else the marketplace source (`plugin-screen.mts:1038`).
- **New:** Always the marketplace source (`react-ui/src/dashboard/marketplace.js:264-266`).
- **Fix:** Carry the provenance in the offer and show it first.

### M043 — Enter does not install

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** Enter opens the install flow (`plugin-screen.mts:896`).
- **New:** Only `n` or the button does (`react-ui/src/dashboard/marketplace.js:339`).
- **Fix:** Handle Enter on the list in `tui/src/plugins/workspace.js` (`OfferTable`).

### M044 — Digits select an offer

- **Severity:** low
- **Surface:** Offers
- **Legacy:** Digits do nothing.
- **New:** `3` selects the third row, without a hint (`tui/src/plugins/workspace.js:40-49`; `offers-digit`).
- **Fix:** Remove the row shortcuts.

### M045 — Focused row gets a cyan background

- **Severity:** low
- **Surface:** Offers and Manage Marketplaces
- **Legacy:** The selected row is bold white without background. Focus does not change it.
- **New:** A row focused with Tab has a cyan background (`tui/src/dashboard/workspace.js:346-357`).
- **Fix:** Make the list one Tab stop without a row background.

### M046 — Client and Marketplace filters have no menu

- **Severity:** high
- **Surface:** Offers
- **Legacy:** Enter opens a menu with a `✓` on the current value (`components/controls/filter-menu.mts:19-97`, `plugin-screen.mts:863-868`).
- **New:** There is no menu. Enter, `←` and `→` replace the value with the next one (`tui/src/dashboard/primitives.js:376-400`). A click only focuses the box.
- **Fix:** Use the filter menu of the Add screen in `offerControls`.

Legacy (`offers-filters/01-client-menu`):

```text
          › Client         Marketplace           Sort by
────────╮ ╭──────────────╮ ╭───────────────────╮ ╭──────────────╮
        │ │ All clients▾ │ │ All marketplaces▾ │ │ Default      │
────────╯ ╭───────────────────────╮────────────╯ ╰──────────────╯
          │ › ✓ All clients       │
          │     Claude Code       │
          │     GitHub Copilot CLI│
          │     Oh My Pi          │
──────────╰───────────────────────╯─────────────────────────────┐
                7 results│ DETAILS                              │
```

New (`offers-filters/01-client-menu`):

```text
            › Client           Marketplace             Sort by
─────────╮  ╭───────────────╮  ╭────────────────────╮  ╭─────────╮
         │  │ All clients ▾ │  │ All marketplaces ▾ │  │ Default │
─────────╯  ╰───────────────╯  ╰────────────────────╯  ╰─────────╯
```

### M047 — Filter labels and choices differ

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** Full client names and every registered marketplace.
- **New:** Raw names such as `claude`, and only marketplaces that have offers (`react-ui/src/dashboard/marketplace.js:52-55,75-84`).
- **Fix:** Pass labels and the registered marketplaces to the filters.

Legacy (`marketplace-state/04-offers-filtered`):

```text
Search                                                                                                 › Client         Marketpla
╭────────────────────────────────────────────────────────────────────────────────────────────────────╮ ╭──────────────╮ ╭────────
│ zen                                                                                                │ │ Claude Code▾ │ │ All mar
╰────────────────────────────────────────────────────────────────────────────────────────────────────╯ ╰──────────────╯ ╰────────
```

New (`marketplace-state/04-offers-filtered`):

```text
Search                                                                                                         › Client      Marke
╭───────────────────────────────────────────────────────────────────────────────────────────────────────────╮  ╭──────────╮  ╭────
│ zen                                                                                                       │  │ claude ▾ │  │ All
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────╯  ╰──────────╯  ╰────
```

### M048 — Sort mode name and selection

- **Severity:** low
- **Surface:** Offers
- **Legacy:** Modes end with `Clients`. The selected offer stays selected when the order changes.
- **New:** The mode is `Client`. Until a row is chosen, the first row of each new order is selected (`react-ui/src/dashboard/marketplace.js:45-66,186`).
- **Fix:** Rename the mode and keep the selection by key.

### M049 — Search matches fewer fields

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** The query matches name, description, marketplace, source, client label and version (`plugin-screen.mts:225-245`).
- **New:** Only the ID and description match (`react-ui/src/dashboard/marketplace.js:57-66`).
- **Fix:** Match the legacy fields in `matchingOffers`.

### M050 — One empty text for every situation

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** `Reading native marketplaces…`, `No matching results.`, `No results. Open Client / marketplace issues for details.`, `No native marketplaces registered.` or `No plugin offers.` (`plugin-screen.mts:1083-1093`).
- **New:** Always `No offers match the current filters.`, even without a filter, plus `Select an offer to view its details.` (`tui/src/plugins/workspace.js:84`, `react-ui/src/dashboard/marketplace.js:125`).
- **Fix:** Choose the text from the load, filter and issue state in `OfferTable`.

### M051 — Marketplaces without offers count as issues

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** Only real failures count.
- **New:** Each marketplace without offers adds an issue such as `claude: local-dev` (`react-ui/src/dashboard/marketplace.js:139-146`).
- **Fix:** Remove `empty` from `marketplaceOfferIssues`.

### M052 — Issues open inline with raw client names

- **Severity:** medium
- **Surface:** Offers and Manage Marketplaces
- **Legacy:** `NATIVE CLIENT AND MARKETPLACE ISSUES` modal with full names and reasons (`plugin-screen.mts:611`). Escape closes it.
- **New:** The lines appear beside or under the button (`tui/src/plugins/workspace.js:24-38`). Escape leaves the page instead of closing them.
- **Fix:** Open the shared dialog from `MarketplaceIssues`.

Legacy (`manage-errors/02-issues`):

```text
                                                    Copilot            │
┌─ NATIVE CLIENT AND MARKETPLACE ISSUES ───────────────────────┐       │ copi
│ Claude Code: Marketplaces unavailable: Not logged in         │       │
│ Oh My Pi: Installed plugins unavailable: config error        │       │ Buil
│ Oh My Pi: Marketplaces unavailable: config error             │       │
│                                                    ╭───────╮ │       │ SOUR
│                                                    │ CLOSE │ │       │ GitH
│                                                    ╰───────╯ │       │ CLIE
└──────────────────────────────────────────────────────────────┘       │ GitH
                                                                       │ ╭───
```

New (`manage-errors/02-issues`):

```text
╭─────────────────────╮  ╭──────────────────────╮  ╭─────────────╮  ╭─────────────────────────────────╮  Claude unavailable
│ Back to Marketplace │  │ Register marketplace │  │ Reload list │  │ Client / marketplace issues (2) │  Oh My Pi unavailable
╰─────────────────────╯  ╰──────────────────────╯  ╰─────────────╯  ╰─────────────────────────────────╯
```

### M053 — No issue is reported when no client is installed

- **Severity:** high
- **Surface:** Offers
- **Legacy:** `Client / marketplace issues (6)` explains that the clients are unavailable (`plugin-screen.mts:277`).
- **New:** No button is shown. The page only says that no offer matches the filters (`react-ui/src/dashboard/marketplace.js:139-160`).
- **Fix:** Include unavailable clients in the issues, `react-ui/src/dashboard/marketplace.js`.

Legacy (`plugins-noclients/02-offers-missing`):

```text
╭─────────────────────╮  ╭─────────────╮  ╭─────────────────────────────────╮
│ Back to Marketplace │  │ Reload list │  │ Client / marketplace issues (6) │
╰─────────────────────╯  ╰─────────────╯  ╰─────────────────────────────────╯

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│MARKETPLACE OFFERS                                                                                          0 results│ DETAILS
│─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼ ───────────────────
│  PLUGIN                                                                                          CLIENTS            │
│No results. Open Client / marketplace issues for details.                                                            │
│                                                                                                                     │
```

New (`plugins-noclients/02-offers-missing`):

```text
╭─────────────────────╮  ╭─────────────────╮
│ Back to Marketplace │  │ Reload list (r) │
╰─────────────────────╯  ╰─────────────────╯

┌───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ MARKETPLACE OFFERS                                                                                        0 results │ DETAILS
│   PLUGIN                                                                         CLIENTS                            │ Select an offer to v
│ No offers match the current filters.                                                                                │
│                                                                                                                     │
```

### M054 — Loading and reloading look different

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** The first load shows `Reading native marketplaces…` in the list. A reload shows the LOADING modal `Reloading native clients…` over the list (`plugin-screen.mts:612,1086`).
- **New:** A small cat and `Loading plugin offers…` push the workspace down, and the list is emptied (`react-ui/src/dashboard/marketplace.js:91-96`).
- **Fix:** Use the list text and the shared loading modal; keep the old rows during a reload.

### M055 — Install flow is one technical dialog

- **Severity:** high
- **Surface:** Offers
- **Legacy:** Three clear steps: `INSTALL PLUGIN` (client), `INSTALL OPTIONS` (scope), `CONFIRM INSTALL` (`plugin-screen.mts:640-690,915-970,460-485`).
- **New:** One 82-column `INSTALL OPTIONS` dialog with `Install scope`, `1. Reload native plugins`, `2. Install`, `3. Inspect plugin`, `Cancel install` and `Cancel (q)` (`react-ui/src/dashboard/marketplace.js:318-351`, `tui/src/plugins/install.js`). It needs `n`, then `2`, then `Y`.
- **Fix:** Build the three legacy steps in `tui/src/plugins/install.js`.

Legacy (`offers-mouse/02-install`):

```text
                                                    CLIENTS
┌─ INSTALL PLUGIN ─────────────────────────────────────────────┐
│ Choose a client and its registration:                        │
│ › Claude Code · team-tools                                   │ot/
│   GitHub Copilot CLI · team-tools                            │ot/
│   Oh My Pi · team-tools                                      │
│                                                   ╭────────╮ │
│                                                   │ CANCEL │ │
│                                                   ╰────────╯ │
│ ↑↓ select · Enter continue · Esc cancel                      │
└──────────────────────────────────────────────────────────────┘
```

New (`offers-mouse/02-install`):

```text
─┌─ INSTALL OPTIONS ──────────────────────────────────────────────────────────────┐
 │ Install options                                                                │
─│ Install scope: User (←/→)                                                      │─
 │ Selected plugin                                                                │E
 │ 1. Reload native plugins                                                       │e
 │ plugin                                                                         │e
 │ review@team-tools                                                              │L
 │ Native plugin installed by the client.                                         │l
 │ CLIENT                                                                         │A
 │ Claude Code                                                                    │e
 │ SCOPE                                                                          │O
 │ user                                                                           │c
 │ ACTIONS                                                                        │E
 │ 2. Update                                                                      │.
 │ 3. Enable                                                                      │l
 │ 4. Disable                                                                     │←
 │ 5. Uninstall                                                                   │
 │ 6. Inspect plugin                                                              │
 │ Cancel install                                                                 │
 │ Cancel (q)                                                                     │
 └────────────────────────────────────────────────────────────────────────────────┘
```

### M056 — Installed offers list Update, Enable, Disable and Uninstall

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** The offer page only installs. Installed plugins are managed on their own page.
- **New:** For an installed plugin the install dialog lists those four actions and no Install (`tui/src/plugins/native.js:94-113`). After an installation the dialog also stays open with them.
- **Fix:** Offer only installation, and close the dialog after the result.

### M057 — Confirmation and result stay inside the dialog

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** Separate `CONFIRM INSTALL` and `MARKETPLACE ACTION COMPLETE` modals (`plugin-screen.mts:454,477`).
- **New:** The white confirmation box and the result line are nested in the install dialog (`tui/src/plugins/native.js:307-386`).
- **Fix:** Use the shared dialogs, as for M025 and M030.

### M058 — Copilot Project installation fails

- **Severity:** high
- **Surface:** Offers
- **Legacy:** Kitia declares the plugin in the repository settings.
- **New:** `Copilot Project activation requires a GitHub catalog repository.` The offer passes the source `GitHub: owner/name` (`react-ui/src/dashboard/marketplace.js:380`), which `marketplaceRepository` rejects (`node-adapters/src/plugins/index.js:367-387`).
- **Fix:** Accept or normalize the `GitHub: ` form in `node-adapters/src/plugins/index.js`.

Legacy (`offers-install-copilot/04-result`):

```text
┌─ MARKETPLACE ACTION COMPLETE ────────────────────────────────┐
│ Plugin declared in the Copilot repository settings. Start a  │
│ new Copilot session in this project to apply it.             │
│                                                    ╭───────╮ │
│                                                    │ CLOSE │ │
│                                                    ╰───────╯ │
└──────────────────────────────────────────────────────────────┘
```

New (`offers-install-copilot/04-result`):

```text
 │ Install options                                                                │
─│ › Install scope: Project (←/→)                                                 │─
 │ Selected plugin                                                                │E
 │ 1. Reload native plugins                                                       │o
 │ plugin                                                                         │o
 │ workiq@copilot-plugins                                                         │L
 │ Work insights.                                                                 │o
 │ CLIENT                                                                         │A
 │ Copilot                                                                        │o
 │ SCOPE                                                                          │O
 │ project                                                                        │i
 │ ACTIONS                                                                        │
 │ 2. Install                                                                     │
 │ 3. Inspect plugin                                                              │
 │ Plugin action failed: Copilot Project activation requires a GitHub catalog     │
 │ repository.                                                                    │
 │ Cancel install                                                                 │
 │ Cancel (q)                                                                     │
 └────────────────────────────────────────────────────────────────────────────────┘
                                                                                │
                                                                                │
                                                                                │
```

### M059 — Project activation review is missing

- **Severity:** high
- **Surface:** Offers
- **Legacy:** The scope step explains that Project writes a repository declaration. `CONFIRM PROJECT ACTIVATION` then shows the settings file, the added marketplace and what stays unchanged (`plugin-screen.mts:466-482`).
- **New:** The box only says `install workiq@copilot-plugins project` (`tui/src/plugins/native.js:307-332`).
- **Fix:** Show the prepared project review in the confirmation.

Legacy (`offers-install-copilot/03-review`):

```text
─┌─ CONFIRM PROJECT ACTIVATION ─────────────────────────────────┐───
 │ install: workiq@copilot-plugins                              │res
─│ Provenance: https://github.com/github/copilot-plugins        │───
 │ Client: GitHub Copilot CLI                                   │
 │ Scope: project                                               │
 │ Repository settings:                                         │
 │ /private/tmp/kitia-parity/market-fx/                         │
 │ offers-install-copilot-a-160x50/project/.github/copilot/     │
 │ settings.json                                                │
 │ Add marketplace copilot-plugins to the repository settings.  │
 │ Copilot will resolve the plugin when you open this project.  │
 │ Kitia does not change user activation, other repositories,   │
 │ or the installed version.                                    │
 │                                       ╭────────╮ ╭─────────╮ │
 │                                       │ CANCEL │ │ DECLARE │ │
 │                                       ╰────────╯ ╰─────────╯ │
 │ ←/→ choose · Y / Esc                                         │
 └──────────────────────────────────────────────────────────────┘
```

New (`offers-install-copilot/03-review`):

```text
─│ ╭────────────────────────────────────────────────────────────────────────────╮ │─
 │ │ Confirm native plugin action                                               │ │E
 │ │ install workiq@copilot-plugins project                                     │ │o
 │ │ Press Y or Enter to approve; N or Esc to cancel.                           │ │o
 │ ╰────────────────────────────────────────────────────────────────────────────╯ │L
 │ Selected plugin                                                                │o
```

### M060 — Install scope control

- **Severity:** low
- **Surface:** Offers
- **Legacy:** A vertical list with `› User` and `Project`.
- **New:** `Install scope: User (←/→)` (`react-ui/src/dashboard/marketplace.js:347`).
- **Fix:** Show the choices as options, as in the legacy step.

### M061 — Preview does not open the source

- **Severity:** high
- **Surface:** Offers
- **Legacy:** `P` opens the full-screen SOURCE PREVIEW with file tree, file content and audit findings. Several package variants open a picker first (`plugin-screen.mts:640-675`).
- **New:** The details only add `Preview / audit` and `Source inspection complete` (`react-ui/src/dashboard/marketplace.js:353-368`). No file can be read before installing.
- **Fix:** Open the existing inspection screen from `inspect`, `react-ui/src/dashboard/marketplace.js` and `tui/src/plugins/`.

Legacy (`offers-preview/01-preview`):

```text
SOURCE PREVIEW · team-tools / plugin:deploy@team-tools
┌──────────────────────────────────────────────┐ ┌───────────────────────────────────────────────────────────────────────────────
│ SOURCE TREE · github.com/acme/team-tools/... │ │ › SOURCE · PAGE 1/1
│ ──────────────────────────────────────────── │ │ FILE .claude-plugin/plugin.json
│   └── .claude-plugin/                        │ │ ──────────────────────────────────────────────────────────────────────────────
│ ›     └── plugin.json                        │ │ 1 │ {"name":"deploy","version":"0.9.1"}
│                                              │ │ 2 │
│                                              │ │   │
│                                              │ │   │
│                                              │ │   │
│                                              │ │   │
│                                              │ │   │
│                                              │ │   │
```

New (`offers-preview/01-preview`):

```text
│ ╰─────────────────────╯                │
│ Preview / audit                        │
│ Source inspection complete             │
│                                        │
│                                        │
```

### M062 — Preview has no loading modal, and errors are inline

- **Severity:** medium
- **Surface:** Offers
- **Legacy:** LOADING `Verifying plugin sources…` (`plugin-screen.mts:624`), then a `MARKETPLACE ACTION FAILED` modal on an error.
- **New:** Nothing changes while the source is read. Then `Inspection failed: …` at the end of the details, where it can be outside the visible area (`react-ui/src/dashboard/marketplace.js:232-289`).
- **Fix:** Use the shared loading and result dialogs.


## 4. Manage Marketplaces

### M063 — Registrations are not grouped

- **Severity:** high
- **Surface:** Manage Marketplaces
- **Legacy:** One row per source lists all its clients and matching catalogs (`app/src/presentation/marketplaces.ts:42-87`).
- **New:** One row per client registration, plus a `Not registered` row for the same catalog. `team-tools` appears four times (`react-ui/src/plugins/index.js:199-220`; registrations have no `recognizedId`).
- **Fix:** Normalize the source and set the ID on registrations in `node-adapters/src/plugins/` or `tui/src/plugins/index.js:33`.

Legacy (`manage-keys/01-slash`):

```text
│MANAGE MARKETPLACES                                                                                         4 results│ DETAILS
│─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼ ─────────
│  MARKETPLACE                                                                                     CLIENTS            │ marketpla
│› copilot-plugins                                                                                 Copilot            │
│  local-dev                                                                                       Claude             │ copilot-p
│  official                                                                                        Claude             │
│  team-tools                                                                                      Claude/Copilot/OMP │ Built-in
```

New (`manage-keys/01-slash`):

```text
│ MANAGE MARKETPLACES                                                                                       7 results │ DETAILS
│   MARKETPLACE                                                                    CLIENTS                            │ marketplac
│ › copilot-plugins                                                                Copilot                            │ copilot-pl
│   local-dev                                                                      Claude                             │ Registered
│   official                                                                       Claude                             │ SOURCE
│   team-tools                                                                     Claude                             │ GitHub: gi
│   team-tools                                                                     Copilot                            │ CLIENTS
│   team-tools                                                                     Oh My Pi                           │ Copilot
│   team-tools                                                                     Not registered                     │ 1. Refresh
```

### M064 — Built-in and CATALOGS information is missing

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** `Built-in marketplace` and a CATALOGS field (`plugin-screen.mts:1047-1054`).
- **New:** Always `Registered marketplace`, no CATALOGS. Unregistered sources say `Discovered marketplace source` instead of `Not registered` (`tui/src/plugins/index.js:94-109`).
- **Fix:** Add both in `marketplaceDetails`.

Legacy (`manage-refresh/01-pick`):

```text
     │ marketplace                          │
/OMP │                                      │
     │ team-tools                           │
     │                                      │
     │ Registered marketplace               │
     │                                      │
     │ SOURCE                               │
     │ acme/team-tools                      │
     │ CATALOGS                             │
     │ Team Tools                           │
     │ CLIENTS                              │
     │ Claude Code                          │
     │ GitHub Copilot CLI                   │
     │ Oh My Pi                             │
     │ ╭──────────────────────╮             │
     │ │ Refresh registration │             │
     │ ╰──────────────────────╯             │
     │ ╭─────────────────────╮              │
     │ │ Remove registration │              │
     │ ╰─────────────────────╯              │
     │ ╭───────────────────╮                │
     │ │ Contribute plugin │                │
     │ ╰───────────────────╯                │
```

New (`manage-refresh/01-pick`):

```text
│ marketplace                            │
│ team-tools                             │
│ Registered marketplace                 │
│ SOURCE                                 │
│ acme/team-tools                        │
│ CLIENTS                                │
│ Claude                                 │
│ 1. Refresh Claude                      │
│ 2. Remove Claude                       │
│ 3. [ ] Copilot                         │
│ 4. [ ] Oh My Pi                        │
│ 5. Register selected clients           │
│ Contribute plugin to team-tools        │
│ (claude)                               │
│                                        │
│                                        │
│                                        │
```

### M065 — Clients are abbreviated on one line

- **Severity:** low
- **Surface:** Manage Marketplaces
- **Legacy:** CLIENTS lists full names on separate lines.
- **New:** `Claude, Copilot` on one line (`tui/src/plugins/index.js:107`).
- **Fix:** Use full names, one per line.

### M066 — Framed actions are replaced by numbered text

- **Severity:** high
- **Surface:** Manage Marketplaces
- **Legacy:** Buttons `Add to clients…`, `Refresh registration`, `Remove registration`, `Contribute plugin` (`plugin-screen.mts:286-289`).
- **New:** `1. Refresh Claude`, `2. Remove Claude`, `3. [ ] Copilot`, `5. Register selected clients` as text, then an unframed `Contribute plugin to team-tools (claude)` (`tui/src/plugins/index.js:415-424`, `react-ui/src/plugins/index.js:249-336`).
- **Fix:** Render the four legacy buttons and move client choices into dialogs, `tui/src/plugins/index.js`.

### M067 — Keys differ

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** `R` refresh, `Shift+R` reload, `C` contribute, `+` add to clients, `Delete` remove (`plugin-screen.mts:895-901`).
- **New:** None of these work. `L` reloads, `1`–`9` run actions and `S` sorts (`tui/src/plugins/index.js:52-58`).
- **Fix:** Restore the legacy keys in `handleMarketplaceInput`.

### M068 — No client picker for refresh, remove and contribute

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** `Choose a client and its registration:` lists the registrations (`plugin-screen.mts:681,965`).
- **New:** There is no picker, because each row has one client. The picker is needed only when M063 is fixed.
- **Fix:** Add the picker with the grouping.

Legacy (`manage-refresh/01-pick`):

```text
┌─ REFRESH MARKETPLACE ────────────────────────────────────────┐ot/
│ Choose a client and its registration:                        │
│ › Claude Code · team-tools                                   │
│   GitHub Copilot CLI · team-tools                            │
│   Oh My Pi · team-tools                                      │
│                                                   ╭────────╮ │
│                                                   │ CANCEL │ │
│                                                   ╰────────╯ │
│ ↑↓ select · Enter continue · Esc cancel                      │
└──────────────────────────────────────────────────────────────┘
```

### M069 — Built-in marketplace can be registered elsewhere

- **Severity:** low
- **Surface:** Manage Marketplaces
- **Legacy:** A built-in marketplace has Refresh and Contribute only.
- **New:** Choices for the other clients and `Register selected clients` are offered (`react-ui/src/plugins/index.js:270-288`).
- **Fix:** Skip `sourceActions` for built-in registrations.

### M070 — Register dialog is one raw form

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** `REGISTER MARKETPLACE` asks for the source with CANCEL and CONTINUE, then for clients with `› [ ] Claude Code` (`plugin-screen.mts:924-1010`).
- **New:** `Register marketplace` shows the source and `1 claude`, `2 copilot`, `3 omp` together. Clients are toggled by number (`tui/src/plugins/index.js:250-272`).
- **Fix:** Split it into the two steps in `marketplaceDialogs`.

Legacy (`manage-register/01-source`):

```text
┌─ REGISTER MARKETPLACE ───────────────────────────────────────┐
│ Marketplace URL, repository or directory                     │
│ …▏                                                           │ot/
│                                      ╭────────╮ ╭──────────╮ │
│                                      │ CANCEL │ │ CONTINUE │ │
│                                      ╰────────╯ ╰──────────╯ │
└──────────────────────────────────────────────────────────────┘
```

New (`manage-register/01-source`):

```text
┌─ Register marketplace ─────────────────────────────────────────────────────────┐o
│ Marketplace URL, repository or directory                                       │e
│ Source: …▏                                                                     │O
│ Enter a source, press Tab, then choose clients by number.                      │i
│ 1 claude                                                                       │L
│ 2 copilot                                                                      │o
│ 3 omp                                                                          │.
│ Continue                                                                       │.
│ Cancel (q)                                                                     │.
└────────────────────────────────────────────────────────────────────────────────┘.
```

Legacy (`manage-register/04-checked`):

```text
┌─ REGISTER MARKETPLACE ───────────────────────────────────────┐
│ https://github.com/new/market-kit                            │
│ › [x] Claude Code                                            │
│   [ ] GitHub Copilot CLI                                     │
│   [ ] Oh My Pi                                               │ot/
│   Continue to review                                         │
│                                                   ╭────────╮ │
│                                                   │ CANCEL │ │
│                                                   ╰────────╯ │
│ ↑↓ move · Space toggle · Esc cancel                          │
└──────────────────────────────────────────────────────────────┘
```

New (`manage-register/04-checked`):

```text
┌─ Register marketplace ─────────────────────────────────────────────────────────┐o
│ Marketplace URL, repository or directory                                       │e
│ Source: https://github.com/new/market-kit                                      │O
│ Enter a source, press Tab, then choose clients by number.                      │i
│ 1 claude                                                                       │L
│ 2 copilot                                                                      │o
│ 3 omp                                                                          │.
│ Continue                                                                       │.
│ Cancel (q)                                                                     │.
└────────────────────────────────────────────────────────────────────────────────┘.
```

### M071 — Long sources wrap instead of keeping their end

- **Severity:** low
- **Surface:** Manage Marketplaces
- **Legacy:** The field shows `…` and the end of the source on one line.
- **New:** The source wraps to a second line (`tui/src/plugins/index.js:257`).
- **Fix:** Clip the value to its end, as the legacy field does.

Legacy (`manage-register-long/01-long`):

```text
┌─ REGISTER MARKETPLACE ───────────────────────────────────────┐
│ Marketplace URL, repository or directory                     │
│ …e/a-very-long-repository-name-for-a-marketplace-of-plugins▏ │ot/
│                                      ╭────────╮ ╭──────────╮ │
│                                      │ CANCEL │ │ CONTINUE │ │
│                                      ╰────────╯ ╰──────────╯ │
└──────────────────────────────────────────────────────────────┘
```

New (`manage-register-long/01-long`):

```text
┌─ Register marketplace ─────────────────────────────────────────────────────────┐o
│ Marketplace URL, repository or directory                                       │e
│ Source: https://github.com/a-very-long-organization-name/a-very-long-repositor │O
│ y-name-for-a-marketplace-of-plugins▏                                           │i
│ Enter a source, press Tab, then choose clients by number.                      │L
│ 1 claude                                                                       │o
│ 2 copilot                                                                      │.
│ 3 omp                                                                          │.
│ Continue                                                                       │.
│ Cancel (q)                                                                     │.
```

### M072 — Enter on an empty source ends editing

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** Enter does nothing until a source is typed.
- **New:** The caret disappears and later text is ignored until Tab is pressed (`tui/src/plugins/index.js:181-199`).
- **Fix:** Stay in the field while it is empty, `handleRegistrationSourceInput`.

### M073 — Register selected clients does nothing without a choice

- **Severity:** low
- **Surface:** Manage Marketplaces
- **Legacy:** The step cannot continue without a client, and the option is hidden until one is checked.
- **New:** `Register selected clients` and `Continue` are always shown, but nothing happens without a choice (`react-ui/src/plugins/index.js:282-287`, `tui/src/plugins/index.js:433-436`).
- **Fix:** Hide or disable them until a client is checked.

### M074 — Registration review lacks its explanation

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** `CONFIRM REGISTRATION` lists source, clients and scope, and says that no plugin is installed or enabled. A client that cannot register is reported before any change (`plugin-screen.mts:488-505`).
- **New:** `Register … for claude, copilot` with Confirm and Cancel (`tui/src/plugins/index.js:236-249`).
- **Fix:** Show the prepared review.

Legacy (`manage-register/07-review`):

```text
┌─ CONFIRM REGISTRATION ───────────────────────────────────────┐
│ Source: https://github.com/new/market-kit                    │
│ Claude Code (user scope)                                     │
│ GitHub Copilot CLI                                           │
│ Registers the marketplace only. No plugin is installed or    │ot/
│ enabled.                                                     │
│                                      ╭────────╮ ╭──────────╮ │
│                                      │ CANCEL │ │ REGISTER │ │
│                                      ╰────────╯ ╰──────────╯ │
│ ←/→ choose · Y / Esc                                         │
└──────────────────────────────────────────────────────────────┘
```

New (`manage-register/07-review`):

```text
┌─ Confirm marketplace action ───────────────────────────────────────────────────┐i
│ Register https://github.com/new/market-kit for claude, copilot                 │L
│ Confirm                                                                        │o
│ Cancel (q)                                                                     │.
└────────────────────────────────────────────────────────────────────────────────┘.
```

### M075 — Registration failures are not shown

- **Severity:** high
- **Surface:** Manage Marketplaces
- **Legacy:** `MARKETPLACE REGISTRATION RESULTS` has one line per client (`plugin-screen.mts:505-520`).
- **New:** A failure returns to the unchanged list without any message (`tui/src/plugins/index.js:433-441`, which drops the result).
- **Fix:** Show the outcomes returned by `mutate` in a result dialog.

Legacy (`manage-register-failed/01-result`):

```text
│› copilot-plugins                                                                                 Copilot            │
│  local-dev                                                                                       Claude             │ copi
│  official                                    ┌─ MARKETPLACE REGISTRATION RESULTS ───────────────────────────┐       │
│  team-tools                                  │ Oh My Pi — Failed: repository not found                      │ot/OMP │ Buil
│                                              │                                                    ╭───────╮ │       │
│                                              │                                                    │ CLOSE │ │       │ SOUR
│                                              │                                                    ╰───────╯ │       │ GitH
│                                              └──────────────────────────────────────────────────────────────┘       │ CLIE
│                                                                                                                     │ GitH
│                                                                                                                     │ ╭───
```

New (`manage-register-failed/01-result`):

```text
│ MANAGE MARKETPLACES                                                                                       7 results │ DETAI
│   MARKETPLACE                                                                    CLIENTS                            │ marke
│ › copilot-plugins                                                                Copilot                            │ copil
│   local-dev                                                                      Claude                             │ Regis
│   official                                                                       Claude                             │ SOURC
│   team-tools                                                                     Claude                             │ GitHu
│   team-tools                                                                     Copilot                            │ CLIEN
│   team-tools                                                                     Oh My Pi                           │ Copil
│   team-tools                                                                     Not registered                     │ 1. Re
│                                                                                                                     │ 2. [
│                                                                                                                     │ 3. [
│                                                                                                                     │ 4. Re
```

### M076 — Refresh confirmation lacks context

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** `CONFIRM REFRESH` shows provenance, client and scope, with CANCEL selected (`plugin-screen.mts:460-485`).
- **New:** `Refresh team-tools (claude)`, and Enter confirms (`tui/src/plugins/index.js:166-171,236-249`).
- **Fix:** Show the review and select Cancel first.

### M077 — Remove confirmation lacks context, and Enter confirms

- **Severity:** high
- **Surface:** Manage Marketplaces
- **Legacy:** `CONFIRM REMOVE` shows provenance, client and scope, a red REMOVE button, and CANCEL is selected (`plugin-screen.mts:460-485`).
- **New:** Name and client only, no danger colour, and Enter removes the registration (`tui/src/plugins/index.js:166-171`).
- **Fix:** Show the review, use the danger tone and select Cancel first.

Legacy (`manage-remove/02-review`):

```text
─┌─ CONFIRM REMOVE ─────────────────────────────────────────────┐───
 │ marketplace-remove: team-tools                               │
 │ Provenance: acme/team-tools                                  │ot/
 │ Client: Claude Code                                          │
 │ Scope: user                                                  │
 │ Only the user declaration is removed. If it is the last      │
 │ declaration, Claude can uninstall plugins and delete their   │
 │ saved data.                                                  │
 │                                        ╭────────╮ ╭────────╮ │
 │                                        │ CANCEL │ │ REMOVE │ │
 │                                        ╰────────╯ ╰────────╯ │
 │ ←/→ choose · Y / Esc                                         │
 └──────────────────────────────────────────────────────────────┘
```

New (`manage-remove/02-review`):

```text
┌─ Confirm marketplace action ───────────────────────────────────────────────────┐O
│ Remove team-tools (claude)                                                     │c
│ Only the user declaration is removed. If it is the last declaration, Claude    │L
│ can uninstall plugins and delete their saved data.                             │l
│ Confirm                                                                        │.
│ Cancel (q)                                                                     │.
└────────────────────────────────────────────────────────────────────────────────┘.
```

### M078 — Refresh and remove give no result

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** `MARKETPLACE ACTION COMPLETE` shows what the client reported.
- **New:** A success shows nothing (`tui/src/plugins/index.js:342-349`).
- **Fix:** Show the result dialog.

Legacy (`manage-refresh/04-result`):

```text
┌─ MARKETPLACE ACTION COMPLETE ────────────────────────────────┐
│ Fixture applied marketplace update team-tools --json         │
│                                                    ╭───────╮ │
│                                                    │ CLOSE │ │
│                                                    ╰───────╯ │
└──────────────────────────────────────────────────────────────┘
```

New (`manage-refresh/04-result`):

```text
│
│
│
└───────────────────────────────────────────────────────────────────────────────────────────────────
```

### M079 — Action errors are plain text under the workspace

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** `MARKETPLACE ACTION FAILED` modal.
- **New:** `marketplace is in use` in the default colour below the workspace (`tui/src/plugins/index.js:211-213`).
- **Fix:** Use the shared dialog with the error colour.

Legacy (`manage-remove-failed/01-failed`):

```text
                                                    Claude
┌─ MARKETPLACE ACTION FAILED ──────────────────────────────────┐
│ marketplace is in use                                        │ot/
│                                                    ╭───────╮ │
│                                                    │ CLOSE │ │
│                                                    ╰───────╯ │
└──────────────────────────────────────────────────────────────┘
```

New (`manage-remove-failed/01-failed`):

```text
└───────────────────────────────────────────────────────────────────────────────
marketplace is in use
```

### M080 — Running actions use a status line

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** LOADING modal: `Registering marketplace…` or `Applying native operation…` (`plugin-screen.mts:436,503`). `Preparing native review…` comes first.
- **New:** `Applying marketplace action: … Ctrl+C quits Kitia.` below the workspace (`tui/src/plugins/index.js:346`).
- **Fix:** Use the shared loading modal.

Legacy (`manage-register-running/01-running`):

```text
                                                     Claude
LOADING ────────────────────────────────────────────────────────────
egistering marketplace…
                          /\_/\        Z
                         (-.-  )___
                          (___/____)
────────────────────────────────────────────────────────────────────
```

New (`manage-register-running/01-running`):

```text
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────
Applying marketplace action: Register new/kit for claude… Ctrl+C quits Kitia.
```

### M081 — Registration result of a row is placed in the details

- **Severity:** low
- **Surface:** Manage Marketplaces
- **Legacy:** Results modal with the client message.
- **New:** `Oh My Pi: registered` appears between the actions (`react-ui/src/plugins/index.js:305-310`).
- **Fix:** Use the result dialog.

### M082 — Selection moves after a change

- **Severity:** low
- **Surface:** Manage Marketplaces
- **Legacy:** The selected marketplace stays selected after a registration.
- **New:** The new marketplace or a neighbouring row is selected (row keys contain the list position, `react-ui/src/plugins/index.js:200`; `manage-register/08-result`).
- **Fix:** Use a key made of the client and registration, or of the normalized source.

### M083 — Second sort mode differs

- **Severity:** low
- **Surface:** Manage Marketplaces
- **Legacy:** Marketplace and Clients (`plugin-screen.mts:216`).
- **New:** Marketplace and Source (`tui/src/plugins/index.js:276-279`).
- **Fix:** Replace Source with Clients.

### M084 — Search does not match the source

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** `acme` finds `acme/team-tools`.
- **New:** No result: only name, catalog and client match (`react-ui/src/plugins/index.js:222-230`).
- **Fix:** Add the source to `matchesGroup`.

### M085 — Empty clients count as issues

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** The empty page says `No native marketplaces registered.` without an issue (`plugin-screen.mts:1092`).
- **New:** `No native marketplaces found.` and three issues such as `Claude has no registered marketplaces` (`tui/src/plugins/index.js:153`).
- **Fix:** Use the legacy text, and do not report an empty client as an issue.

Legacy (`manage-empty/01-empty`):

```text
╭─────────────────────╮  ╭──────────────────────╮  ╭─────────────╮
│ Back to Marketplace │  │ Register marketplace │  │ Reload list │
╰─────────────────────╯  ╰──────────────────────╯  ╰─────────────╯

┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│MANAGE MARKETPLACES                                                                                         0 results│ DETAILS
│─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼ ─────────
│  MARKETPLACE                                                                                     CLIENTS            │
│No native marketplaces registered.                                                                                   │
```

New (`manage-empty/01-empty`):

```text
╭─────────────────────╮  ╭──────────────────────╮  ╭─────────────╮  ╭─────────────────────────────────╮
│ Back to Marketplace │  │ Register marketplace │  │ Reload list │  │ Client / marketplace issues (3) │
╰─────────────────────╯  ╰──────────────────────╯  ╰─────────────╯  ╰─────────────────────────────────╯
Claude has no registered marketplaces
Copilot has no registered marketplaces
Oh My Pi has no registered marketplaces

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ MANAGE MARKETPLACES                                                                                       0 results │ DETAILS                                │
│   MARKETPLACE                                                                    CLIENTS                            │ Select a marketplace to view its       │
│ No native marketplaces found.                                                                                       │ details.                               │
```

### M086 — Unavailable clients have no reason

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** The issue text includes the cause, for example `Installed plugins unavailable: config error`.
- **New:** `Claude unavailable` (`tui/src/plugins/index.js:281-300`).
- **Fix:** Include the error message in the status.

### M087 — Loading replaces the page, reloading shows nothing

- **Severity:** medium
- **Surface:** Manage Marketplaces
- **Legacy:** The first load keeps the page. A reload shows `Reloading native clients…`.
- **New:** The first load is one line `Loading marketplaces…` (`react-ui/src/dashboard/marketplace.js:504`). A reload has no feedback.
- **Fix:** Keep the workspace while loading, and use the shared loading modal for reloads.

Legacy (`manage-shift-r/01-reload`):

```text
                                                     Claude
LOADING ────────────────────────────────────────────────────────────
eloading native clients…
                          /\_/\        Z
                         (-.-  )___
                          (___/____)
────────────────────────────────────────────────────────────────────
```


## 5. Plugin contribution

The flow that starts from Manage Marketplaces.

### M088 — `owner/name` marketplaces cannot receive a contribution

- **Severity:** high
- **Surface:** Plugin contribution
- **Legacy:** The review opens for the source `acme/team-tools`.
- **New:** `Contribution review failed: Contribution source must be a GitHub repository URL`. Claude and Copilot report the short form, so most registrations fail (`node-adapters/src/contributions/resolver.js:95-103,158`).
- **Fix:** Accept `owner/name` and `GitHub: owner/name` in `repoCoordinates`.

Legacy (`manage-contribute/06-review`):

```text
 ┌─ REVIEW MARKETPLACE CONTRIBUTION ────────────────────────────┐
─│ Editable package: edit                                       │───
 │ Published resource: acme/team-tools:fresh                    │res
─│ Base: main @ 1ba872ae52190ecec636afbaf198b209363e6e81        │───
 │ Push repository: acme/team-tools (public; use catalog        │
 │ repository)                                                  │ot/
 │ Files:                                                       │
 │ ADD Package: .claude-plugin/plugin.json ->                   │
 │ plugins/fresh/.claude-plugin/plugin.json (35 bytes, sha256   │
```

New (`manage-contribute/06-review`):

```text
╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Package destination: plugins/fresh
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭────────╮ ╭────────────────╮
│ CANCEL │ │ › REVIEW FILES │
╰────────╯ ╰────────────────╯
Contribution review failed: Contribution source must be a GitHub repository URL
Tab: field · Enter: open or activate · arrows: choose · Esc: close
```

### M089 — Short dialogs are replaced by a full-page form

- **Severity:** high
- **Surface:** Plugin contribution
- **Legacy:** `CONTRIBUTE TO MARKETPLACE` asks for the client, new plugin or update, package directory, and target path (`plugin-screen.mts:680-740,929-1010`).
- **New:** A page with six raw fields: Kind, Mode, Client, Marketplace, Local package directory, Package destination (`tui/src/contributions/screen.js:215-233`). The Kind and Marketplace already chosen can be changed.
- **Fix:** Restore the four steps, or prefill and lock the known fields.

Legacy (`manage-contribute-url/03-source`):

```text
┌─ CONTRIBUTE TO MARKETPLACE ──────────────────────────────────┐
│ team-tools                                                   │
│ Editable plugin directory (not installed cache)              │
│ …▏                                                           │
│                                      ╭────────╮ ╭──────────╮ │
│                                      │ CANCEL │ │ CONTINUE │ │
│                                      ╰────────╯ ╰──────────╯ │
└──────────────────────────────────────────────────────────────┘
```

New (`manage-contribute-url/03-source`):

```text
Contribute to a catalog
1 / 3 Choose what to publish · PROJECT · plugin
╭─────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Kind: plugin ▾
╰─────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭─────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Mode: add ▾
╰─────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭─────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Client: claude ▾
╰─────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭─────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Marketplace: team-tools
╰─────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭─────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ › Local package directory:
╰─────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭─────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Package destination:
╰─────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭────────╮ ╭──────────────╮
│ CANCEL │ │ REVIEW FILES │
╰────────╯ ╰──────────────╯
Tab: field · Enter: open or activate · arrows: choose · Esc: close
```

### M090 — Field labels have no examples

- **Severity:** low
- **Surface:** Plugin contribution
- **Legacy:** `Editable plugin directory (not installed cache)` and `New repository package path (e.g. plugins/my-plugin)`.
- **New:** `Local package directory` and `Package destination` (`tui/src/contributions/screen.js:219-222`).
- **Fix:** Use the legacy labels.

### M091 — No loading state while the review is prepared

- **Severity:** medium
- **Surface:** Plugin contribution
- **Legacy:** LOADING `Preparing contribution review…` (`plugin-screen.mts:554`).
- **New:** The form does not change (`tui/src/contributions/screen.js:362-369`).
- **Fix:** Show the shared loading modal around `createSelectionProposal`.

### M092 — Review shows full files instead of a diff

- **Severity:** high
- **Surface:** Plugin contribution
- **Legacy:** Each file has its source, target, size, SHA-256 and a unified diff (`plugin-screen.mts:562-570`).
- **New:** Each file has its change type and complete new content. For `marketplace.json`, the added lines cannot be told from the existing ones (`tui/src/contributions/screen.js:12-53`).
- **Fix:** Add the diff and file metadata to the proposal, and render them in `Review`.

Legacy (`manage-contribute-url/07-review2`):

```text
─│ +++ b/plugins/fresh/skills/fresh/SKILL.md                    │───
 │ @@ -0,0 +1,6 @@                                              │res
─│ +---                                                         │───
 │ +name: fresh                                                 │
 │ +description: Reviews changes.                               │ot/
 │ +---                                                         │
 │ +                                                            │
 │ +# fresh                                                     │
 │                                                              │
 │ MODIFY Manifest: .claude-plugin/marketplace.json ->          │
 │ .claude-plugin/marketplace.json (393 bytes, sha256           │
 │ 1fa0592fd1649648059667a676c6c8cb53fa9edc1406bb4b3be79eaf6f63 │
 │ a43a)                                                        │
 │ diff --git a/.claude-plugin/marketplace.json                 │
 │ b/.claude-plugin/marketplace.json                            │
 │ index 4e59113..64993aa 100644                                │
 │ --- a/.claude-plugin/marketplace.json                        │
 │ +++ b/.claude-plugin/marketplace.json                        │
 │ @@ -15,5 +15,6 @@                                            │
 │ "version": "0.9.1",                                          │
 │ "source": "./plugins/deploy"                                 │
 │ - }                                                          │
 │ + },                                                         │
 │ +                                                            │
 │ {"name":"fresh","source":"./plugins/                         │
 │ fresh","version":"1.0.0"}                                    │
 │ ]                                                            │
─│ }                                                            │───
─│ Page 2/3 · ↑↓ / PgUp / PgDn                                  │───
```

New (`manage-contribute-url/07-review2`):

```text
│ ╰─────────────────────────────────────────────────────────────────────────────
│
│ ╭─────────────────────────────────────────────────────────────────────────────
│ │ modify: .claude-plugin/marketplace.json
│ │ {
│ │   "name": "team-tools",
│ │   "owner": {
│ │     "name": "Acme"
│ │   },
│ │   "plugins": [
│ │     {
│ │       "name": "review",
│ │       "version": "1.2.0",
│ │       "description": "Reviews pull requests.",
│ │       "source": "./plugins/review"
│ │     },
│ │     {
│ │       "name": "deploy",
│ │       "version": "0.9.1",
│ │       "source": "./plugins/deploy"
│ │     },
│ │     {
│ │       "name": "fresh",
│ │       "source": "./plugins/fresh"
│ │     }
│ │   ]
│ │ }
│ │
│ ╰─────────────────────────────────────────────────────────────────────────────
```

### M093 — Pull request is submitted without a confirmation

- **Severity:** high
- **Surface:** Plugin contribution
- **Legacy:** CREATE PULL REQUEST is only available on the last review page.
- **New:** `S` submits from any position, before the changes were read (`tui/src/contributions/screen.js:133-150`).
- **Fix:** Require the end of the review and a confirmation.

### M094 — Pull request description is empty

- **Severity:** high
- **Surface:** Plugin contribution and standalone contribution
- **Legacy:** The body explains the change, for example ``Adds the `fresh` plugin at `plugins/fresh` ``.
- **New:** The body is empty in the review and in the pull request (`application/src/contributions/index.js:34`).
- **Fix:** Create the legacy default body in the application package.

Legacy (`manage-contribute-url/08-review3`):

```text
┌─ REVIEW MARKETPLACE CONTRIBUTION ────────────────────────────┐ot/
│                                                              │
│ PR title: feat(plugin): add fresh                            │
│ PR body: Adds the `fresh` plugin at `plugins/fresh` in the   │
│ `team-tools` marketplace.                                    │
│ Page 3/3 · ↑↓ / PgUp / PgDn                                  │
│                           ╭────────╮ ╭─────────────────────╮ │
│                           │ CANCEL │ │ CREATE PULL REQUEST │ │
│                           ╰────────╯ ╰─────────────────────╯ │
└──────────────────────────────────────────────────────────────┘
```

New (`manage-contribute-url/08-review3`):

```text
2 / 3 Review files
│ │
│ │ # fresh
│ │
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────────────────
│
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ modify: .claude-plugin/marketplace.json
│ │ {
│ │   "name": "team-tools",
│ │   "owner": {
│ │     "name": "Acme"
│ │   },
│ │   "plugins": [
│ │     {
```

### M095 — Success screen differs

- **Severity:** medium
- **Surface:** Plugin contribution
- **Legacy:** `CONTRIBUTION SUBMITTED` modal over the list (`plugin-screen.mts:577`).
- **New:** The review stays, with `Pull request created: …` on the status line (`tui/src/contributions/screen.js:100-104`).
- **Fix:** Use a result dialog.

### M096 — Escape returns to the filled form after a submission

- **Severity:** low
- **Surface:** Plugin contribution
- **Legacy:** Closing the result returns to Manage Marketplaces.
- **New:** Escape shows the form with the old values and REVIEW FILES focused (`manage-contribute-url/10-after`).
- **Fix:** Leave the contribution when it was submitted, `tui/src/contributions/screen.js:155`.

### M097 — Unsupported source message is less helpful

- **Severity:** low
- **Surface:** Plugin contribution
- **Legacy:** `Select one configured GitHub repository marketplace on its default branch. Local sources, catalog URLs, and pinned or ambiguous registrations are unsupported.` (`app/src/application/plugin-contribution.ts:150`).
- **New:** `Contribution source must be a GitHub repository URL` (`node-adapters/src/contributions/resolver.js:99`).
- **Fix:** Restore the text for marketplace contributions.


## 6. Standalone contribution

### M098 — Contribution is a bare page instead of a framed screen

- **Severity:** medium
- **Surface:** Standalone contribution
- **Legacy:** A cyan frame with a dark background fills the screen. The resource and the step are separate lines (`features/contribution.mts:800-815,1040-1060`).
- **New:** Plain text and boxes on the default background, on a page without frame. Step and resource share one line that starts with the raw scope (`tui/src/contributions/screen.js:330-360`).
- **Fix:** Use the full-screen frame in `renderSelectionForm` and the review.

Legacy (`contribute/01-setup`):

```text
┌─ CONTRIBUTE TO A CATALOG ───────────────────────────────────────────────────────────────────────────────────────────
│ USER · skill · local-review
│ 1 / 3 Choose what to publish
│
│ Catalog
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ Team Tools ▾
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│
│ Local copy
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ .agents/skills/local-review/SKILL.md ▾
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│
│ Repository directory
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ skills ▾
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│
│ ╭────────╮ ╭──────────────╮
│ │ CANCEL │ │ REVIEW FILES │
│ ╰────────╯ ╰──────────────╯
│ Tab: field · Enter: open or activate · R: reload · Esc: close
│
│
```

New (`contribute/01-setup`):

```text
Contribute to a catalog
1 / 3 Choose what to publish · USER · skill · local-review
╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ › Kind: skill ▾
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Mode: unmanaged ▾
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Scope: user ▾
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Identifier: local-review
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Catalog:
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Local source copy (root-relative):
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Repository destination:
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭────────╮ ╭──────────────╮
│ CANCEL │ │ REVIEW FILES │
╰────────╯ ╰──────────────╯
Tab: field · Enter: open or activate · arrows: choose · Esc: close
```

### M099 — Prefilled lists are replaced by free text

- **Severity:** high
- **Surface:** Standalone contribution
- **Legacy:** Catalog, local copy and repository directory are lists with valid values, already filled. Two keys lead to the review (`features/contribution.mts:41-49,812-855`).
- **New:** Seven fields. Catalog, source copy and destination are empty and must be typed exactly (`tui/src/contributions/screen.js:200-213`).
- **Fix:** Load the legacy options and render three drop-down fields.

### M100 — Typing changes a choice field

- **Severity:** high
- **Surface:** Standalone contribution and plugin contribution
- **Legacy:** Lists ignore letters.
- **New:** With Kind focused, `xyz` gives `Kind: skillxyz`, which no kind matches (`tui/src/contributions/screen.js:279-283`).
- **Fix:** Return before `handleTextInput` when the field has choices.

Legacy (`contribute-typing/01-typed-on-choice`):

```text
┌─ CONTRIBUTE TO A CATALOG ───────────────────────────────────────────────────────────────────────
│ USER · skill · local-review
│ 1 / 3 Choose what to publish
│
│ Catalog
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────
│ │ Team Tools ▾
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────
│
```

New (`contribute-typing/01-typed-on-choice`):

```text
Contribute to a catalog
1 / 3 Choose what to publish · USER · skillxyz · local-review
╭───────────────────────────────────────────────────────────────────────────────────────────────────
│ › Kind: skillxyz ▾
╰───────────────────────────────────────────────────────────────────────────────────────────────────
```

### M101 — Destination label does not say that it is the parent directory

- **Severity:** medium
- **Surface:** Standalone contribution
- **Legacy:** `Repository directory` is a list of the directories found in the catalog, such as `skills`. Kitia adds the skill name.
- **New:** `Repository destination` is free text without an example (`tui/src/contributions/screen.js:211`). It also expects the parent directory, because the skill name is added to it (`node-adapters/src/contributions/resolver.js:351-358`). Someone who types the full path `skills/local-review` gets `skills/local-review/local-review/SKILL.md`, and only the file list shows it.
- **Fix:** Offer the directories in a list, and name the field `Repository directory`.

### M102 — Choices have no menu

- **Severity:** medium
- **Surface:** Standalone contribution
- **Legacy:** Enter opens a list below the field, with its own hints (`features/contribution.mts:812-845`).
- **New:** Arrows change the value in place. Enter does nothing, although the hint says `Enter: open or activate` (`tui/src/contributions/screen.js:253-283`).
- **Fix:** Open the list popover on Enter.

Legacy (`contribute/03-menu`):

```text
│ Repository directory
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────
│ │ skills ▴
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────
│ │ › skills
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────
│ ╰────────╯ ╰──────────────╯
│ ↑/↓: move · Enter: select · Esc: dismiss
```

### M103 — Shift+Tab moves forward

- **Severity:** low
- **Surface:** Standalone contribution and plugin contribution
- **Legacy:** Shift+Tab goes to the previous field (`features/contribution.mts:647`).
- **New:** Shift+Tab goes to the next one, like Tab (`tui/src/contributions/screen.js:287`).
- **Fix:** Use `key.shift` in `handleSelectionInput`.

### M104 — Review tabs, file tree and preview are missing

- **Severity:** high
- **Surface:** Standalone contribution
- **Legacy:** FILES, PR DETAILS and EXCLUDED tabs, a file tree, and a preview with line numbers and syntax colours (`features/contribution.mts:862-1000`).
- **New:** All files are printed one after the other in a scrolling list (`tui/src/contributions/screen.js:12-53,165-194`).
- **Fix:** Port the review screen to `tui/src/contributions/screen.js`.

Legacy (`contribute/06-files`):

```text
┌─ REVIEW CONTRIBUTION ─────────────────────────────────────────────────────────────────────────────────────────────────────────
│ USER · skill · local-review
│ 2 / 3 Review your proposal
│
│ ╭───────╮ ╭────────────╮ ╭──────────╮
│ │ FILES │ │ PR DETAILS │ │ EXCLUDED │
│ ╰───────╯ ╰────────────╯ ╰──────────╯
│
│ 1 / 3 files · public repository
│ File
│ ╭─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ ✓ skills/local-review/refs/notes.md ▾
│ ╰─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ From .agents/skills/local-review/refs/notes.md · 21 bytes
│
  ┌───────────────────────────────────────────────────────┐ ┌───────────────────────────────────────────────────────────────────
  │ FILE TREE                                             │ │ File preview
  │ ───────────────────────────────────────────────────── │ │ ──────────────────────────────────────────────────────────────────
  │   ✓ ├── SKILL.md                                      │ │ 1 │ # Notes
  │     ├── refs/                                         │ │ 2 │
  │ › ✓ │   └── notes.md                                  │ │ 3 │ Some notes.
  │     └── scripts/                                      │ │ 4 │
  │   ✓     └── run.js                                    │ │   │
  │                                                       │ │   │
  │                                                       │ │   │
```

New (`contribute/06-files`):

```text
2 / 3 Review files
╭─────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Review contribution
│ Target: https://github.com/acme/team-tools.git · main · 1ba872ae52190ecec636afbaf198b209363e6e81
│ Push repository: https://github.com/acme/team-tools.git · public
│
│ Pull request title
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ feat(skill): add local-review
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────────────────
│
│ Pull request body
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────────────────
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────────────────
│
│
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ add: skills/local-review/SKILL.md
│ │ ---
│ │ name: local-review
│ │ description: A local unmanaged skill.
│ │ ---
│ │
│ │ # local-review
│ │
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────────────────
│
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ add: skills/local-review/refs/notes.md
│ │ # Notes
│ │
│ │ Some notes.
│ │
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────────────────
│
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ add: skills/local-review/scripts/run.js
│ │ const a = 1;
│ │ console.log(a);
│ │
Scroll: PgUp/PgDn, wheel (1/9)
Awaiting review
T Replace title · B Replace body · P Preview only · S Submit pull request · Esc Back
```

### M105 — Files cannot be excluded

- **Severity:** high
- **Surface:** Standalone contribution
- **Legacy:** Space or EXCLUDE FILE removes an optional file, and EXCLUDED restores it.
- **New:** Every file is always sent (`tui/src/contributions/screen.js:133-160`).
- **Fix:** Add exclusions to the proposal options and the review.

### M106 — No file search

- **Severity:** medium
- **Surface:** Standalone contribution
- **Legacy:** `/` filters the files by name or path (`features/contribution.mts:915-930`).
- **New:** No equivalent.
- **Fix:** Add it with M104.

Legacy (`contribute/08-find`):

```text
│ 2 / 3 files · public repository
│ Find a file · 3 matches
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────
│ │ Filter by name or path▏ ▴
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────
│ │   ✓ notes.md · refs
  │ › ✓ run.js · scripts
  │   ✓ SKILL.md
  ╰───────────────────────────────────────────────────────────────────────────────────────────────
  │   ✓ ├── SKILL.md                                      │ │ 1 │ const a = 1;
```

### M107 — Target summary differs

- **Severity:** low
- **Surface:** Standalone contribution
- **Legacy:** PR DETAILS shows `Published`, `Base` and `Push` with `owner/name` (`features/contribution.mts:796-801`).
- **New:** `Target` and `Push repository` show full `.git` URLs (`react-ui/src/contributions/index.js`).
- **Fix:** Use the short names and the legacy labels.

### M108 — Editing the title or description clears it

- **Severity:** medium
- **Surface:** Standalone contribution and plugin contribution
- **Legacy:** `T` and `B` continue the existing text. `Ctrl+U` clears it (`features/contribution.mts:661-685`).
- **New:** `T` and `B` clear the text at once, and Escape does not restore it (`tui/src/contributions/screen.js:127-131`).
- **Fix:** Keep the text in `startEdit`, and support `Ctrl+U`.

### M109 — Review keys differ

- **Severity:** low
- **Surface:** Standalone contribution
- **Legacy:** `F`, `X`, `R`, `V`, `[`, `]` and Space.
- **New:** `T`, `B`, `P`, `S`. `P` only changes the status text to `Preview only · no remote changes` (`tui/src/contributions/screen.js:133-150`).
- **Fix:** Restore the keys with M104, and remove `P`.

### M110 — No confirmation before the pull request

- **Severity:** high
- **Surface:** Standalone contribution
- **Legacy:** Kitia checks the proposal again and shows `CREATE PULL REQUEST` with target, title and number of files (`features/contribution.mts:1070-1115`).
- **New:** `S` creates the pull request immediately (`tui/src/contributions/screen.js:149`).
- **Fix:** Add the confirmation dialog.

Legacy (`contribute/14-confirm`):

```text
─────────┌─ CREATE PULL REQUEST ────────────────────────────────────────┐─────────────
         │ Confirm publication                                          │
─────────│ Catalog: acme/team-tools · main                              │─────────────
         │ Push: acme/team-tools · public                               │
         │ feat(skill): add local-review                                │
         │ 2 files will be sent to GitHub.                              │
         │ ╭──────╮ ╭───────────╮                                       │
         │ │ BACK │ │ CREATE PR │                                       │
         │ ╰──────╯ ╰───────────╯                                       │
         └──────────────────────────────────────────────────────────────┘
```

### M111 — Loading states are missing

- **Severity:** medium
- **Surface:** Standalone contribution
- **Legacy:** LOADING modal: `Reviewing local files…`, `Validating the proposal…` and `Submitting contribution…` (`features/contribution.mts:214,267,1129`).
- **New:** Nothing while the review is prepared, then the text `Submitting pull request…` (`tui/src/contributions/screen.js:116,362`).
- **Fix:** Use the shared loading modal.

Legacy (`contribute/05-reviewing`):

```text
│ ╭────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ │ skills ▾
│ ╰───────────────────────────────────────┌─ LOADING ────────────────────────────────────────────────────────────┐─────────
│                                         │ Reviewing local files…                                               │
│ ╭────────╮ ╭──────────────╮             │                            /\_/\                                     │
│ │ CANCEL │ │ REVIEW FILES │             │                           (-.-  )___ z                               │
│ ╰────────╯ ╰──────────────╯             │                            (___/____)                                │
│ Tab: field · Enter: open or activate · R└──────────────────────────────────────────────────────────────────────┘
│
```

### M112 — No success screen

- **Severity:** medium
- **Surface:** Standalone contribution
- **Legacy:** `PULL REQUEST CREATED` with the address and CLOSE (`features/contribution.mts:805-811`).
- **New:** A status line under the review (`tui/src/contributions/screen.js:100-104`).
- **Fix:** Add the result screen.

### M113 — GitHub errors show the raw command

- **Severity:** medium
- **Surface:** Standalone contribution
- **Legacy:** `GitHub rejected the contribution request (repos/acme/team-tools). Verify the active gh account and repository permissions.`
- **New:** `Contribution review failed: Command failed: gh repo view …` followed by the output of `gh` (`node-adapters/src/contributions/resolver.js:157-166`).
- **Fix:** Map command failures to the legacy text.

Legacy (`contribute-error/01-error`):

```text
│ │ No supported directory
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│
│ GitHub rejected the contribution request (repos/acme/team-tools). Verify the active gh account and repository permissions.
│ ╭────────╮
│ │ CANCEL │
│ ╰────────╯
│ Tab: field · Enter: open or activate · R: reload · Esc: close
```

New (`contribute-error/01-error`):

```text
╭─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ Repository destination: skills
╰─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
╭────────╮ ╭────────────────╮
│ CANCEL │ │ › REVIEW FILES │
╰────────╯ ╰────────────────╯
Contribution review failed: Command failed: gh repo view acme/team-tools --json nameWithOwner,defaultBranchRef,isPrivate
gh: not logged in

Tab: field · Enter: open or activate · arrows: choose · Esc: close
```

### M114 — Missing catalogs are not explained

- **Severity:** medium
- **Surface:** Standalone contribution
- **Legacy:** `No catalog configured`, `No contribution catalog is available.`, and no REVIEW FILES button (`features/contribution.mts:189-192,817`).
- **New:** Empty fields and an active REVIEW FILES button (`contribute-nocatalog`).
- **Fix:** Check the options when the form opens.

Legacy (`contribute-nocatalog/01-setup`):

```text
┌─ CONTRIBUTE TO A CATALOG ───────────────────────────────────────────────────────────────────────
│ USER · skill · local-review
│ 1 / 3 Choose what to publish
│
│ Catalog
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────
│ │ No catalog configured
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────
│
│ Local copy
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────
│ │ .agents/skills/local-review/SKILL.md ▾
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────
│
│ Repository directory
│ ╭───────────────────────────────────────────────────────────────────────────────────────────────
│ │ No supported directory
│ ╰───────────────────────────────────────────────────────────────────────────────────────────────
│
│ No contribution catalog is available.
│ ╭────────╮
│ │ CANCEL │
│ ╰────────╯
│ Tab: field · Enter: open or activate · R: reload · Esc: close
```

New (`contribute-nocatalog/01-setup`):

```text
Contribute to a catalog
1 / 3 Choose what to publish · USER · skill · local-review
╭───────────────────────────────────────────────────────────────────────────────────────────────────
│ › Kind: skill ▾
╰───────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────
│ Mode: unmanaged ▾
╰───────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────
│ Scope: user ▾
╰───────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────
│ Identifier: local-review
╰───────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────
│ Catalog:
╰───────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────
│ Local source copy (root-relative):
╰───────────────────────────────────────────────────────────────────────────────────────────────────
╭───────────────────────────────────────────────────────────────────────────────────────────────────
│ Repository destination:
╰───────────────────────────────────────────────────────────────────────────────────────────────────
╭────────╮ ╭──────────────╮
│ CANCEL │ │ REVIEW FILES │
╰────────╯ ╰──────────────╯
Tab: field · Enter: open or activate · arrows: choose · Esc: close
```

### M115 — `R` does not reload the options

- **Severity:** low
- **Surface:** Standalone contribution
- **Legacy:** `R` reads the catalogs and local copies again.
- **New:** `R` types a letter in the focused field.
- **Fix:** Add it with M099.


## 7. Manage Catalog

### M116 — Buttons are two columns apart

- **Severity:** low
- **Surface:** Manage Catalog
- **Legacy:** One column between the buttons.
- **New:** Two columns (`tui/src/catalog-management/screen.js:182-193`).
- **Fix:** Set the toolbar gap to 1.

Legacy (`catalogs-mouse/01-row`):

```text
╭─────────────────╮ ╭─────────────╮ ╭─────────╮ ╭─────────────╮ ╭────────╮ ╭────────╮
│ Back to Catalog │ │ Add catalog │ │ Presets │ │ Refresh all │ │ Import │ │ Export │
╰─────────────────╯ ╰─────────────╯ ╰─────────╯ ╰─────────────╯ ╰────────╯ ╰────────╯
```

New (`catalogs-mouse/01-row`):

```text
╭─────────────────╮  ╭─────────────╮  ╭─────────╮  ╭─────────────╮  ╭────────╮  ╭────────╮
│ Back to Catalog │  │ Add catalog │  │ Presets │  │ Refresh all │  │ Import │  │ Export │
╰─────────────────╯  ╰─────────────╯  ╰─────────╯  ╰─────────────╯  ╰────────╯  ╰────────╯
```

### M117 — Label and card colours differ

- **Severity:** low
- **Surface:** Manage Catalog
- **Legacy:** `Sort by` is bold white, and the summary text of the cards is dim.
- **New:** `Sort by` is grey, and the card text uses the default colour (`tui/src/catalog-management/screen.js:195-206`).
- **Fix:** Match both colours.

### M118 — Workspace height differs

- **Severity:** low
- **Surface:** Manage Catalog
- **Legacy:** Two blank rows separate the workspace and SHORTCUTS.
- **New:** The workspace is three rows taller and touches SHORTCUTS (`tui/src/dashboard/chrome.js:67-73`).
- **Fix:** Reserve the legacy rows for this page.

### M119 — Card actions lose their frames at 160x50

- **Severity:** medium
- **Surface:** Manage Catalog
- **Legacy:** Edit, Refresh and Remove are framed at 160x50 and 220x60.
- **New:** They are plain text when the pane has fewer than 24 rows (`tui/src/dashboard/workspace.js:131-137`).
- **Fix:** Keep the frames, and let the details scroll.

Legacy (`catalogs-mouse/01-row`):

```text
     │ OUTDATED                             │
     │                                      │
     │ ╭──────╮ ╭─────────╮ ╭────────╮      │
     │ │ Edit │ │ Refresh │ │ Remove │      │
     │ ╰──────╯ ╰─────────╯ ╰────────╯      │
     │                                      │
────────────────────────────────────────────┘
```

New (`catalogs-mouse/01-row`):

```text
    │                                        │
    │ INSTALLED                              │
    │ 0                                      │
    │                                        │
    │ Edit  Refresh  Remove                  │
    │                                        │
    │                                        │
─────────────────────────────────────────────┘
```

### M120 — Unreachable catalogs have another status

- **Severity:** medium
- **Surface:** Manage Catalog
- **Legacy:** UNKNOWN, grey (`screens/catalog-management.mts:99-103`).
- **New:** UNAVAILABLE, with `The repository could not be checked. Refresh to see why.` in the details (`tui/src/catalog-management/screen.js:34-44,115-130`).
- **Fix:** Decide whether to keep this clearer status; otherwise map it to UNKNOWN.

### M121 — Blank rows before REPOSITORY

- **Severity:** low
- **Surface:** Manage Catalog
- **Legacy:** Two blank rows.
- **New:** One (`tui/src/catalog-management/screen.js:115-130`).
- **Fix:** Add the row.

### M122 — List shows a position line

- **Severity:** low
- **Surface:** Manage Catalog
- **Legacy:** No position is shown.
- **New:** A line such as `17–31 of 40  ↑/↓` uses one list row (`tui/src/dashboard/workspace.js:415-417`).
- **Fix:** Remove it from this list.

### M123 — Search keeps a hidden catalog selected

- **Severity:** medium
- **Surface:** Manage Catalog
- **Legacy:** Typing selects the first match and shows its details.
- **New:** The hidden catalog stays in DETAILS. No row is marked, and Edit, Refresh and Remove disappear (`tui/src/catalog-management/screen.js:258-296`).
- **Fix:** Select the first match when the query changes. Only the `↑` behaviour in P01 is accepted.

Legacy (`catalogs-search/02-typed`):

```text
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│CONNECTED CATALOGS 1                                                                                                 │ DETAILS                     PgUp/PgDn│
│─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼ ─────────────────────────────────────│
│   CATALOG                                   RESOURCES                   INSTALLED               STATUS              │ catalog                              │
│›  Custom Paths                              2                           0                       UP TO DATE          │                                      │
│                                                                                                                     │ Custom Paths                         │
│                                                                                                                     │                                      │
│                                                                                                                     │                                      │
│                                                                                                                     │ REPOSITORY                           │
│                                                                                                                     │ https://github.com/acme/custom       │
│                                                                                                                     │                                      │
│                                                                                                                     │ FRESHNESS                            │
│                                                                                                                     │ UP TO DATE                           │
│                                                                                                                     │                                      │
│                                                                                                                     │ ╭──────╮ ╭─────────╮ ╭────────╮      │
│                                                                                                                     │ │ Edit │ │ Refresh │ │ Remove │      │
│                                                                                                                     │ ╰──────╯ ╰─────────╯ ╰────────╯      │
│                                                                                                                     │                                      │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

New (`catalogs-search/02-typed`):

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ CONNECTED CATALOGS 1                                                                                                │ DETAILS                                │
│   CATALOG                                            RESOURCES         INSTALLED          STATUS                    │ catalog                                │
│   Custom Paths                                       2                 0                  UP TO DATE                │                                        │
│                                                                                                                     │ Team Tools                             │
│                                                                                                                     │                                        │
│                                                                                                                     │ REPOSITORY                             │
│                                                                                                                     │ https://github.com/acme/team-tools     │
│                                                                                                                     │                                        │
│                                                                                                                     │ FRESHNESS                              │
│                                                                                                                     │ UP TO DATE                             │
│                                                                                                                     │                                        │
│                                                                                                                     │ RESOURCES                              │
│                                                                                                                     │ 4                                      │
│                                                                                                                     │                                        │
│                                                                                                                     │ INSTALLED                              │
│                                                                                                                     │ 0                                      │
│                                                                                                                     │                                        │
```

### M124 — No match keeps an empty details pane

- **Severity:** low
- **Surface:** Manage Catalog
- **Legacy:** The details pane is hidden, and SHORTCUTS drop the actions that need a catalog.
- **New:** An empty pane remains and SHORTCUTS do not change (`tui/src/catalog-management/screen.js:269`).
- **Fix:** Hide the pane and adapt the hints.

### M125 — A click does not focus Sort by

- **Severity:** low
- **Surface:** Manage Catalog
- **Legacy:** The click cycles the order and focuses the control.
- **New:** The click only cycles the order (`tui/src/catalog-management/screen.js:195-206`).
- **Fix:** Focus the control on click.

### M126 — Backspace opens the removal dialog

- **Severity:** medium
- **Surface:** Manage Catalog
- **Legacy:** Only Delete opens it (`dashboard.mts:1049`).
- **New:** Backspace opens it too (`tui/src/catalog-management/screen.js:168`).
- **Fix:** Decide whether macOS keyboards need this; otherwise handle `key.delete` only.

### M127 — Fast wheel movement

- **Severity:** low
- **Surface:** Manage Catalog
- **Legacy:** Three quick wheel steps move one row.
- **New:** They move three rows (`tui/src/dashboard/workspace.js:232-243`).
- **Fix:** Keep the new behaviour; the legacy one reads an outdated index.

### M128 — Buttons are separate Tab stops

- **Severity:** medium
- **Surface:** Manage Catalog
- **Legacy:** The toolbar is one stop; `←`/`→` choose a button.
- **New:** Each of the six buttons is a stop, and arrows do nothing (`tui/src/catalog-management/screen.js:182-193`).
- **Fix:** Use the grouped focus of M003.


## 8. Manage Catalog dialogs

### M129 — Dialog frame and background

- **Severity:** medium
- **Surface:** Manage Catalog dialogs
- **Legacy:** The title is part of the top border. Background is `#111827`, text `#f9fafb` (`modals.mts:160-222`, `colors.ts:35-38`).
- **New:** The title is the first row inside the frame, on the default background (`tui/src/catalog-management/modal.js:68-88`).
- **Fix:** Draw the title in the border and set the modal colours in `Modal`.

Legacy (`catalogs-mouse/02-edit`):

```text
│ P┌─ EDIT CATALOG ───────────────────────────────────────────────────────────────┐
╰──│ Catalog name: Design▏                                                        │
   │                                                                              │
───│                                                      ╭──────────╮ ╭────────╮ │─────
   │                                                      │ CONTINUE │ │ CANCEL │ │ DETA
───│                                                      ╰──────────╯ ╰────────╯ │ ────
   └──────────────────────────────────────────────────────────────────────────────┘ cata

   ┌──────────────────────────────────────────────────────────────────────────────┐ Desi
   │ SHORTCUTS                                                                    │
   │ ──────────────────────────────────────────────────────────────────────────── │
   │ Actions                                                                      │ REPO
   │ ENTER CONTINUES · ESC CANCEL                                                 │ http
   └──────────────────────────────────────────────────────────────────────────────┘
```

New (`catalogs-mouse/02-edit`):

```text
──┌────────────────────────────────────────────────────────────────────────────────┐────
  │ EDIT CATALOG                                                                   │ETAI
  │ Catalog name: Design▏                                                          │atal
  │                                                        ╭──────────╮ ╭────────╮ │
  │                                                        │ Continue │ │ Cancel │ │esig
  │                                                        ╰──────────╯ ╰────────╯ │
  │ ENTER CONTINUES · ESC CANCEL                                                   │EPOS
  └────────────────────────────────────────────────────────────────────────────────┘ttps
```

### M130 — Dialog buttons

- **Severity:** medium
- **Surface:** Manage Catalog dialogs
- **Legacy:** Upper-case labels. The first button is bold cyan, others are white with a grey border (`modals.mts:92-122`, `features/catalog-management/modals.mts:14-43`). A blank row precedes them.
- **New:** Mixed-case labels in the default colour, only Remove is red, and no blank row (`tui/src/catalog-management/modal.js:61-86`).
- **Fix:** Match the labels, colours and spacing in `Button` and `Modal`.

### M131 — Dialog keys are a dim line instead of a panel

- **Severity:** medium
- **Surface:** Manage Catalog dialogs
- **Legacy:** A separate SHORTCUTS panel sits below the dialog, with Actions and Navigation groups (`modals.mts:125-144,863`).
- **New:** One dim line inside the dialog (`tui/src/catalog-management/modal.js:86`).
- **Fix:** Render the shared shortcut panel under the dialog.

Legacy (`catalogs-mouse/04-preset-row`):

```text
       ┌─ ADD CATALOG PRESET ─────────────────────────────────────────────────────────────────┐
───────│ Choose a catalog preset:                                                             │───────────
──────╮│   Anthropics · https://github.com/anthropics/skills                                  │
talog ││ › Matt Pocock · https://github.com/mattpocock/skills                                 │
──────╯│   GitHub Awesome Copilot · https://github.com/github/awesome-copilot                 │
       │   Blender Skills · https://github.com/EL4CTEO/blender-skills                         │
───────│                                                                                      │───────────
       │                                                                   ╭─────╮ ╭────────╮ │AILS
───────│                                                                   │ ADD │ │ CANCEL │ │───────────
       │                                                                   ╰─────╯ ╰────────╯ │alog
       └──────────────────────────────────────────────────────────────────────────────────────┘
                                                                                               ign
       ┌──────────────────────────────────────────────────────────────────────────────────────┐
       │ SHORTCUTS                                                                            │
       │ ──────────────────────────────────────────────────────────────────────────────────── │OSITORY
       │ Actions                                                                              │ps://github
       │ ENTER ADD · ESC CANCEL                                                               │
       │ Navigation                                                                           │SHNESS
       │ ↑↓ SELECT                                                                            │DATED
       └──────────────────────────────────────────────────────────────────────────────────────┘
```

New (`catalogs-mouse/04-preset-row`):

```text
──────╯  ╰┌────────────────────────────────────────────────────────────────────────────────┐
          │ ADD CATALOG PRESET                                                             │
──────────│ Choose a catalog preset:                                                       │──────────────
          │   Anthropics · https://github.com/anthropics/skills                            │ETAILS
          │ › Matt Pocock · https://github.com/mattpocock/skills                           │atalog
          │   GitHub Awesome Copilot · https://github.com/github/awesome-copilot           │
          │   Blender Skills · https://github.com/EL4CTEO/blender-skills                   │esign
          │                                                             ╭─────╮ ╭────────╮ │
          │                                                             │ Add │ │ Cancel │ │EPOSITORY
          │                                                             ╰─────╯ ╰────────╯ │ttps://github.
          │ ↑↓ SELECT · ENTER ADD · ESC CANCEL                                             │
          └────────────────────────────────────────────────────────────────────────────────┘RESHNESS
```

### M132 — Dialog size and position

- **Severity:** low
- **Surface:** Manage Catalog dialogs
- **Legacy:** Eighty columns, 88 for presets.
- **New:** Eighty-two columns for all, and lower on the screen because no panel follows (`tui/src/dashboard/primitives.js:143-162`).
- **Fix:** Pass the legacy widths. The position follows from M131.

### M133 — Setup and artifact kind choices

- **Severity:** medium
- **Surface:** Manage Catalog dialogs
- **Legacy:** Basic/Custom and the three kinds are framed buttons (`features/catalog-management/modals.mts:94-118`).
- **New:** Plain text `› Basic   Custom` (`tui/src/catalog-management/modal.js:51-59`, `tui/src/catalog-management/wizard.js:180-198`).
- **Fix:** Render `choices` as framed buttons.

### M134 — Running changes keep the dialog instead of LOADING

- **Severity:** medium
- **Surface:** Manage Catalog dialogs
- **Legacy:** LOADING with the cat and `Adding catalog X...`, `Refreshing X...`, `Importing catalog configuration...` or `Exporting catalog configuration...` (`features/catalog-management/workflow.mts:89,139,180,534,642`).
- **New:** The same dialog shows the text and `PLEASE WAIT`. Import and export show only `PLEASE WAIT` (`tui/src/catalog-management/transfer.js:21`, `tui/src/catalog-management/wizard.js:238`, `tui/src/catalog-management/dialogs.js:72,165`).
- **Fix:** Show the shared loading modal in the `working` step.

### M135 — Unused loading modal with another title

- **Severity:** low
- **Surface:** Manage Catalog dialogs (read in the code)
- **Legacy:** The title is LOADING (`modals.mts:234-263`).
- **New:** `loadingModal` with the title PROCESSING is exported but not used (`tui/src/catalog-management/modal.js:110-150`).
- **Fix:** Correct it and use it for M134, or delete it.

### M136 — Refresh failure of one catalog

- **Severity:** medium
- **Surface:** Manage Catalog dialogs
- **Legacy:** `Catalog Offline was not refreshed. Failed: 1 catalog.` (`features/catalog-management/workflow.mts:205-216`).
- **New:** `Catalog refresh failed.` without the name (`tui/src/catalog-management/dialogs.js:24-36`). The name is only in the details.
- **Fix:** Use the legacy text in `refreshCatalog`.

### M137 — Long errors wrap differently

- **Severity:** low
- **Surface:** Manage Catalog dialogs
- **Legacy:** Line breaks are joined and text wraps between words.
- **New:** Original line breaks remain, and paths are cut inside a word (`tui/src/catalog-management/modal.js:26-32`).
- **Fix:** Normalize white space in `line` for error text.

Legacy (`catalogs-export-failed/01-failed`):

```text
│ P┌─ EXPORT CATALOGS ────────────────────────────────────────────────────────────┐
╰──│ Command failed: pbcopy no pasteboard                                         │
   │                                                                              │
───│                                                                    ╭───────╮ │─────
   │                                                                    │ CLOSE │ │ DETA
───│                                                                    ╰───────╯ │ ────
   └──────────────────────────────────────────────────────────────────────────────┘ cata
```

New (`catalogs-export-failed/01-failed`):

```text
▀▀┌────────────────────────────────────────────────────────────────────────────────┐
  │ EXPORT CATALOGS                                                                │
──│ Command failed: pbcopy                                                         │────
  │ no pasteboard                                                                  │
──│                                                                                │────
  │ {                                                                              │
```

### M138 — Failed export shows the whole configuration

- **Severity:** medium
- **Surface:** Manage Catalog dialogs
- **Legacy:** Only the error is shown (`features/catalog-management/workflow.mts:547-555`).
- **New:** The JSON follows the error, so the dialog covers almost the whole screen (`tui/src/catalog-management/transfer.js:138-147,177-180`).
- **Fix:** Decide whether to keep this fallback. If so, limit its height; otherwise show only the error.

### M139 — Pasted import text

- **Severity:** low
- **Surface:** Manage Catalog dialogs
- **Legacy:** The last six lines after `…`, without indentation (`features/catalog-management/modals.mts:242-330`).
- **New:** The complete text with its indentation in a scrolling area (`tui/src/catalog-management/transfer.js:99-113`).
- **Fix:** Limit the area to six lines if exact parity is required.

### M140 — Import choice window

- **Severity:** low
- **Surface:** Manage Catalog dialogs
- **Legacy:** Eight rows with `…` for more.
- **New:** All rows that fit (`tui/src/catalog-management/transfer.js:114-126`).
- **Fix:** Limit the window to eight rows.

### M141 — Import result order and colour

- **Severity:** medium
- **Surface:** Manage Catalog dialogs
- **Legacy:** Lists come first, then the total `Imported …` in yellow (`features/catalog-management/modals.mts:270-296`).
- **New:** The total comes first in the default colour (`tui/src/catalog-management/transfer.js:128-135`).
- **Fix:** Reorder and colour the summary.

### M142 — Ignored catalogs in the import result

- **Severity:** low
- **Surface:** Manage Catalog dialogs
- **Legacy:** Unselected catalogs are not sent, so the result says `Ignored (0)`.
- **New:** Catalogs that are already configured are listed as ignored (`tui/src/catalog-management/transfer.js:46-55`).
- **Fix:** Confirm which one is wanted. The new result is more informative.

### M143 — Import of an empty source list

- **Severity:** low
- **Surface:** Manage Catalog dialogs
- **Legacy:** The choice step opens with no entry.
- **New:** The paste step reports that `sources` must not be empty (`tui/src/catalog-management/transfer.js:36-44`).
- **Fix:** Keep the new behaviour if early feedback is accepted.


## Previously accepted

| ID | Surface | Difference |
| --- | --- | --- |
| P01 | Manage Catalog | When a search hides the selected catalog, `↑` selects the last visible catalog. The legacy TUI moves from its first match. This is an accepted decision, not a defect. M123 describes the other effects of the same search state. |

## Not compared

| Surface | Reason |
| --- | --- |
| Real `claude`, `copilot`, `omp` and `gh` output | The review must not touch real clients or accounts. The fake commands use the formats of the legacy test fixtures. |
| Real clipboard | Export was confirmed with a fake `pbcopy` only. |
| Linux and Windows clipboard, colours in other terminals | Only macOS with a true-colour emulated screen was available. |
| Terminals smaller than 140x50 | The new TUI shows a size notice there. See `review-add-and-modals.md`. |
| Contribution of a managed skill with local changes, and plugin update proposals | The fixtures contain no managed installation with a recorded source. The code of both flows was read; the form and review differences above apply to them too. |
| Contributions that need a fork, or that contain suspected secrets | The fake `gh` always grants push access, and no fixture contains a secret. |
| Project-scope confirmation in the catalog plugin installer | It belongs to the Add screen, which the other review covers. |
| Final frame of an update that a client rejects half-way | The fake clients either succeed or fail before a change. |
