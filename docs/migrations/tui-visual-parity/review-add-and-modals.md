# TUI parity review: Add, inventory, modals and global chrome

Comparison of the legacy terminal dashboard (`app/src/tui/`) with the new one (`packages/tui/`, `packages/react-ui/`, `packages/node-adapters/`) at commit `caf7bef`. The marketplace, Manage Catalog and contribution screens are reviewed separately.

**148 differences: 15 high, 74 medium, 59 low.**

- **High:** information or content is lost, a surface is replaced by another one, or a state is misleading.
- **Medium:** visibly different layout, text, key or flow.
- **Low:** colour, spacing, wording or a rare case.

Legacy paths are relative to `app/src/tui/`. New paths that start with `dashboard/`, `catalogs/`, `inventory/`, `plugins/`, `installations/` or `source-inspection/` are relative to `packages/tui/src/`. Files in `packages/react-ui/` are shared with the Web UI, so terminal-only wording should be passed from `packages/tui/`.

## Method and captures

The code of both products was read side by side. Both built commands were then run in a real pseudo-terminal, with the same fixtures, the same keys and mouse events, and an emulated screen that keeps colours. Every scenario ran at 160x50 and 220x60; the main pages also at 140x50. Excerpts come from these captures. An entry without an excerpt describes a colour, a key or a detail that is visible in another excerpt, or says that only the code was compared.

Everything runs offline with a temporary HOME, fake Git remotes and fake `gh`, `claude`, `copilot` and `omp` commands.

```bash
cd /tmp/kitia-parity/add
node setup.mjs full && node setup.mjs newinstall && node setup.mjs empty && node setup.mjs firstrun
for s in s-start s-inventory s-add s-modals s-modals2 s-skillmd s-ops s-empty s-extra; do node $s.mjs 160x50; done
python3 show.py -s -r20,40 <name>@160x50   # rows, with colours
python3 win.py <name>@160x50 14,48 40,124  # rows and columns
```

- Run `node setup.mjs full --remotes` once when `/tmp/kitia-parity/add/remotes` does not exist.
- Set `KITIA_REPO` and `KITIA_NEW_ROOT` to compare another checkout or build. Build both products first.
- `s-modals`, `s-modals2` and `s-ops` accept a filter as the second argument, for example `node s-ops.mjs 160x50 ouninstall`.
- `python3 cmp.py <name1>@160x50 <name2>@160x50` shows how a key changed each screen.
- Excerpts are cut from the frames by `report.py`.
- `show.py -s` prints colours as `«foreground/background/attributes»`.

## Recommended order

Most entries come from a few shared parts. Fix them first:

1. Dialog frame, buttons, SHORTCUTS panel and default focus (section 2).
2. Loading modal (section 3).
3. Source preview paging (section 8), because it hides content.
4. Workspace rule, column widths, filter controls and detail actions (section 1).
5. The individual dialogs and fields.

## Summary

| ID | Severity | Difference |
| --- | --- | --- |
| A01 | low | One-column side margin is missing |
| A02 | medium | Mascot is not animated in colour and is not bold |
| A03 | low | Wordmark gradient does not shift per row |
| A04 | low | Wordmark and version start one column too far right |
| A05 | low | Mascot activities differ |
| A06 | medium | Focused top-level tab has no `›` marker and uses inverse video |
| A07 | low | Selected but unfocused tab is bold |
| A08 | medium | Tab bar cannot be reached with Tab from Add |
| A09 | low | Notes in summary cards are not dim |
| A10 | low | Summary cards have uneven widths and a stray space after the count |
| A11 | medium | SHORTCUTS panel is not contextual |
| A12 | medium | SHORTCUTS panel does not change while the user types a search |
| A13 | low | SHORTCUTS panel has no rule under its title |
| A14 | low | Shortcut keys are not highlighted and descriptions are not dim |
| A15 | medium | Shortcut texts, order and grouping differ in Add |
| A16 | low | Extra blank line above SHORTCUTS in Add |
| A17 | low | Shortcut line wraps badly at 140 columns |
| A18 | medium | Button labels contain their shortcut |
| A19 | low | Button borders are gray instead of white |
| A20 | medium | Primary and destructive actions have no colour |
| A21 | medium | Focused button uses inverse video instead of `›` |
| A22 | medium | Scope switch has no divider and a different highlight |
| A23 | low | Gap between the scope switch and its neighbour is 2 instead of 1 |
| A24 | medium | Filter boxes have a fixed width of 20 |
| A25 | low | Sort box is 12 columns wide instead of 16 |
| A26 | low | Filter labels are gray instead of bold white |
| A27 | low | Filter menu opens one row lower |
| A28 | low | Opening a filter with the mouse does not mark its label |
| A29 | low | Clicking Sort does not mark its label |
| A30 | low | No rule under INSTALLED RESOURCES / ADD FROM CATALOG / DETAILS |
| A31 | low | List title is indented and the count is not flush right |
| A32 | low | Column headers have another style |
| A33 | medium | Column widths and pane split differ |
| A34 | low | Truncated text ends with `…` instead of `...` |
| A35 | low | Selection marker is one column further right |
| A36 | medium | Details pane has a “Scroll:” line inside the body |
| A37 | medium | Detail actions are plain text at 160x50 |
| A38 | low | Wrapped lines start with a space |
| A39 | medium | With details hidden, resource actions disappear |
| A40 | medium | Tab order: each action is its own stop |
| A41 | medium | Ctrl+C in a confirmation quits Kitia |
| A42 | low | `q` closes dialogs instead of quitting or being ignored |
| A43 | medium | No opaque background or foreground |
| A44 | medium | Border colour is always cyan |
| A45 | medium | Separate SHORTCUTS panel under dialogs is missing |
| A46 | medium | Dialog buttons are text links |
| A47 | medium | Default focus is missing |
| A48 | medium | `N` does not cancel |
| A49 | low | Dialogs cover the header controls |
| A50 | low | Overflow hint differs |
| A51 | low | Closing text is “Cancel (q)” even after success |
| A52 | high | No loading modal |
| A53 | high | Startup looks like an empty inventory |
| A54 | high | Refresh empties the list |
| A55 | medium | Opening Add shows a full loading page |
| A56 | medium | Installation steps are not reported |
| A57 | medium | Update-all steps are not reported |
| A58 | medium | An extra review-loading step appears before every confirmation |
| A59 | medium | Preview loading leaves the current screen |
| A60 | low | Revision loading text and layout differ |
| A61 | medium | Plugin operations show an inline yellow line |
| A62 | low | The cat is a different drawing and does not move |
| A63 | high | Workspace load failure is not blocking and shows endless loading cards |
| A64 | medium | Card shows “Loading inventory…” when one scope failed |
| A65 | medium | Inventory errors have another text |
| A66 | medium | Unavailable catalog warning differs |
| A67 | low | No blank rows around inventory notices |
| A68 | medium | Migration modal is replaced by a line |
| A69 | medium | Guide texts differ in all three steps |
| A70 | low | Guide accent is cyan and the page is not highlighted |
| A71 | low | Guide has extra buttons and its keys are inside the dialog |
| A72 | medium | Closing the guide opened from Add returns to Add |
| A73 | medium | Update notice has another title and less information |
| A74 | medium | Self-update offer has no focusable Later/Update buttons or check step |
| A75 | medium | INSTALLED shows yes/no instead of the scope |
| A76 | medium | INSTALLED does not count plugin clients |
| A77 | medium | Rows are not coloured by kind |
| A78 | high | Search covers only name, kind and catalog |
| A79 | medium | Search results are not sorted by relevance |
| A80 | medium | Search field shows no editing state |
| A81 | medium | Empty result: no message and no details pane |
| A82 | medium | `D` does not hide the details |
| A83 | low | Digit keys select rows |
| A84 | low | Search and Sort are not Tab stops |
| A85 | low | Blank row above “Back to Catalog” |
| A86 | low | Resource name is uppercase and cyan |
| A87 | low | Field labels, spacing and colours differ |
| A88 | medium | INSTALLED IN, PINNED SOURCE and MESSAGE are missing |
| A89 | medium | Plugin details lack the state of each client |
| A90 | low | Plugin action is called “Install resource” |
| A91 | low | A licence filter also changes which plugins are listed |
| A92 | medium | Header, description and licence are missing |
| A93 | medium | Scope is text instead of a segmented choice |
| A94 | high | Destinations are a line of raw identifiers |
| A95 | medium | Copies that are already installed are not marked |
| A96 | low | Instruction scope text differs |
| A97 | low | Audit text, blank row and hint line differ |
| A98 | low | Buttons are named “Review installation (i)” and “Cancel (q)” |
| A99 | medium | Replacing an installed resource with a revision is not announced |
| A100 | low | Unavailable scope is not explained |
| A101 | high | One generic “REVIEW CHANGES” dialog replaces all confirmations |
| A102 | medium | Update dialog lacks its explanations |
| A103 | medium | Dialog stays open after success |
| A104 | high | Blocked audit gives no reason |
| A105 | medium | Failures are plain text in the same dialog |
| A106 | medium | Local conflict dialog lost its warning |
| A107 | low | “GH REQUESTS OVERWRITE” does not exist |
| A108 | medium | Removal of an unmanaged artifact has no explanation |
| A109 | low | Removal buttons have other names |
| A110 | low | Title changes to “Remove unmanaged artifact” at the end |
| A111 | low | Selection moves to the first row after a removal |
| A112 | medium | Update all asks for a review and stays open |
| A113 | medium | Update all has no notice after it ends |
| A114 | high | Plugin options are a numbered text menu |
| A115 | medium | Tab does not show a focused control |
| A116 | medium | Raw client names |
| A117 | high | Confirmation hides provenance and risk |
| A118 | high | Marketplace registration is not explained before it happens |
| A119 | high | Approval of a third-party command needs a typed SHA-256 |
| A120 | medium | Result is an inline line |
| A121 | medium | CONFIRM PROJECT ACTIVATION is missing |
| A122 | high | Most of a long file cannot be read |
| A123 | medium | The wrong file opens first |
| A124 | medium | Text wraps at 60 columns and leaves the pane mostly empty |
| A125 | low | Double line numbers |
| A126 | medium | No syntax highlighting and no gray gutter |
| A127 | low | File rule has a fixed width and “PART n/m” is missing |
| A128 | low | Panes do not fill the height |
| A129 | medium | Page title does not name the resource |
| A130 | medium | Tree is a numbered list of full paths |
| A131 | low | Two `›` markers at once |
| A132 | low | Find line is always visible and has another text |
| A133 | low | Directories can be selected and collapsed; digits select entries |
| A134 | medium | Enter behaves differently in the tree and in the search |
| A135 | low | The displayed file changes while a search is typed |
| A136 | high | Audit findings have no line and no message |
| A137 | low | Audit pane cannot be paged |
| A138 | low | Focus colours and tree width differ |
| A139 | medium | Mouse does not work in the preview |
| A140 | medium | Dialog is 64 columns wide and subjects wrap |
| A141 | medium | Commit list is not windowed |
| A142 | medium | Commit date is missing and the hash format differs |
| A143 | low | Rule and shortcuts panel differ |
| A144 | high | `V` from Inventory opens the source preview instead of the revision list |
| A145 | medium | Plugin revisions use the same page |
| A146 | medium | Metadata fields are missing from the details |
| A147 | low | Paging in the details moves by another amount |
| A148 | medium | “Update resource” is not offered as the first boxed action |

## 1. Global chrome

### A01: One-column side margin is missing

- **Surface:** Every dashboard page
- **Severity:** low
- **Legacy:** Every screen is drawn inside `paddingX: 1`, so frames start in column 1 and end one column before the edge (`screens/catalog.mts:313`, `screens/inventory.mts:461`).
- **New:** Frames start in column 0 and use the full width (`dashboard/workspace.js:98-180`, `383-425`). All inner widths are therefore 2 columns larger.
- **Suggested fix:** Add the 1-column horizontal padding to the page root in `packages/tui/src/dashboard/workspace.js` and subtract 2 from every width computed from `columns`.

Legacy (`inv-01-start@160x50`):

```text
 ┌──────────────────────────────────────
 │  Catalog 10    Marketplace
 └──────────────────────────────────────
```

New (`inv-01-start@160x50`):

```text
┌───────────────────────────────────────
│  Catalog 10    Marketplace
└───────────────────────────────────────
```

### A02: Mascot is not animated in colour and is not bold

- **Surface:** Header
- **Severity:** medium
- **Legacy:** The cat is bold, with a diagonal gradient that moves over time: `phase + col*2 + row*3` (`sections/header.mts:105-117`).
- **New:** The same gradient colours are used, but at phase 0, without the row offset and without bold (`dashboard/workspace.js:49-68`).
- **Suggested fix:** Port the phase, the row offset and `bold` to `workspace.js`; drive them with the existing frame timer.

Styles, written `«foreground/background/attributes»` (`B` bold, `D` dim, `I` inverse):

```text
legacy  «#79a4f6//B»/«#829ff7//B»\«#8a9bf7//B»_
new     «#33caf0//»/«#3bc6f0//»\«#43c1f1//»_
```

### A03: Wordmark gradient does not shift per row

- **Surface:** Header
- **Severity:** low
- **Legacy:** Each wordmark row starts at a different gradient phase, which gives a diagonal effect (`sections/header.mts:65`).
- **New:** Each row uses the same colours, and the starting colour differs (`dashboard/workspace.js:54`).
- **Suggested fix:** Use the legacy row offset in the wordmark renderer in `workspace.js`.

Styles, written `«foreground/background/attributes»` (`B` bold, `D` dim, `I` inverse):

```text
legacy  row 1 «#3fc3f1//»██   row 2 «#4cbdf2//»██   row 3 «#58b6f3//»██
new     row 1 «#c681de//»██   row 2 «#c681de//»██   row 3 «#c681de//»██
```

### A04: Wordmark and version start one column too far right

- **Surface:** Header
- **Severity:** low
- **Legacy:** Brand gap of 1 column (`sections/header.mts:29,104`).
- **New:** Gap of 2 columns (`dashboard/workspace.js:78`). Because of the missing margin (A01), the mascot itself keeps the same column in both.
- **Suggested fix:** Set the gap to 1 in `workspace.js`.

Legacy (`inv-01-start@160x50`):

```text
        /\_/\       ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)      ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    ) ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /  ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/   Version 5.3.3
```

New (`inv-01-start@160x50`):

```text
        /\_/\        ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)       ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    )  ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /   ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/    Version 5.3.3
```

### A05: Mascot activities differ

- **Surface:** Header
- **Severity:** low
- **Legacy:** A random lick, scratch or wink starts every 10–20 s (`presentation/mascot.ts:274-307`, `sections/header.mts:11-20`).
- **New:** A fixed cycle with different drawings (`dashboard/mascot.js:4-15`).
- **Suggested fix:** Port the legacy activity frames and the random delay to `dashboard/mascot.js`. Timing-dependent: compared by code only.

### A06: Focused top-level tab has no `›` marker and uses inverse video

- **Surface:** Section tabs
- **Severity:** medium
- **Legacy:** Focus adds `› `, makes the label bold and widens the underline (`components/controls/section-tabs.mts:82-95`).
- **New:** Focus is inverse video and nothing moves (`dashboard/navigation.js:194`).
- **Suggested fix:** Render the marker and the wider underline in `navigation.js`; drop inverse.

Legacy (`invf-tab01@160x50`):

```text
 ┌──────────────────────────────────────────
 │  › Catalog 10    Marketplace
 └──────────────────────────────────────────
```

New (`invf-tab01@160x50`):

```text
┌───────────────────────────────────────────
│  Catalog 10    Marketplace
└───────────────────────────────────────────
```

Styles, written `«foreground/background/attributes»` (`B` bold, `D` dim, `I` inverse):

```text
legacy  «cyan//B»› Catalog 10
new     «cyan//BI»Catalog 10
```

### A07: Selected but unfocused tab is bold

- **Surface:** Section tabs
- **Severity:** low
- **Legacy:** Bold only when focused (`components/controls/section-tabs.mts:82-95`).
- **New:** Always bold when selected (`dashboard/navigation.js:194`).
- **Suggested fix:** Make bold depend on focus in `navigation.js`.

### A08: Tab bar cannot be reached with Tab from Add

- **Surface:** Section tabs, Add
- **Severity:** medium
- **Legacy:** The bar is the first Tab stop on every page (`dashboard.mts:926`).
- **New:** It is a Tab stop only on Catalog and Marketplace (`dashboard/navigation.js:225`).
- **Suggested fix:** Remove the page condition in `navigation.js:225`.

### A09: Notes in summary cards are not dim

- **Surface:** Summary cards
- **Severity:** low
- **Legacy:** `3 managed · 1 unmanaged` is dim (`components/inventory-summary-cards.mts:80-135`).
- **New:** Normal intensity (`dashboard/chrome.js:119-137`).
- **Suggested fix:** Add `dimColor` in `chrome.js`.

Styles, written `«foreground/background/attributes»` (`B` bold, `D` dim, `I` inverse):

```text
legacy  «//D»3 managed · 1 unmanaged
new     «//»3 managed · 1 unmanaged
```

### A10: Summary cards have uneven widths and a stray space after the count

- **Surface:** Summary cards
- **Severity:** low
- **Legacy:** At 160 columns three equal cards, with the count against the inner padding (`components/inventory-summary-cards.mts:80-135`).
- **New:** Cards 1 and 3 are one column wider than card 2; the extra column appears after the count (`dashboard/chrome.js:87-98`).
- **Suggested fix:** Compute integer card widths once and right-align the count to the real width in `chrome.js`.

Legacy (`inv-01-start@160x50`):

```text
 ┌──────────────────────────────────────────────────┐ ┌──────────────────────────────────────────────────┐ ┌
 │ PROJECT                                          │ │ USER                                             │ │
 │ 3 managed · 1 unmanaged                        4 │ │ 4 managed · 2 unmanaged                        6 │ │
 └──────────────────────────────────────────────────┘ └──────────────────────────────────────────────────┘ └
```

New (`inv-01-start@160x50`):

```text
┌───────────────────────────────────────────────────┐ ┌──────────────────────────────────────────────────┐ ┌
│ PROJECT                                           │ │ USER                                             │ │
│ 3 managed · 1 unmanaged                        4  │ │ 4 managed · 2 unmanaged                        6 │ │
└───────────────────────────────────────────────────┘ └──────────────────────────────────────────────────┘ └
```

### A11: SHORTCUTS panel is not contextual

- **Surface:** Shortcuts, Inventory
- **Severity:** medium
- **Legacy:** Actions are built from the page state: no update-all in Project, no filters that cannot apply, `Delete uninstall` or `Delete remove`, `V` and `U` only when available (`screens/inventory.mts:104-144`).
- **New:** Constant text (`dashboard/chrome.js:20-85`). It offers `Shift+U update all`, `V revisions` and `U update` for an unmanaged artifact, for an empty inventory and in Project, where they do nothing.
- **Suggested fix:** Build the groups from the selected resource, the scope and the filters in `chrome.js`, with the legacy conditions.

Legacy (`empty-inventory@160x50`):

```text
 │ SHORTCUTS
 │ ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 │ Actions: A Add · G Manage Catalog · R refresh inventory · H unmanaged
 │ Filters: F filter · K kind
 │ Display: ? guide · D details
 │ Navigation: I Catalog · M Marketplace · 1 User / 2 Project · ←/→ scope · ↑↓ navigate · Q quit
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

New (`empty-inventory@160x50`):

```text
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ SHORTCUTS
│ Actions: A Add · G Manage Catalog · R refresh inventory · Shift+U update all · H unmanaged · P preview · V revisions · U update · Delete remove
│ Filters: F filter · C catalog · K kind · L license
│ Display: ? guide · D details
│ Navigation: I Catalog · M Marketplace · 1 User / 2 Project · ←/→ scope · ↑↓ navigate · Q quit
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

### A12: SHORTCUTS panel does not change while the user types a search

- **Surface:** Shortcuts, Inventory and Add
- **Severity:** medium
- **Legacy:** `Filters: TYPE to search · BACKSPACE edit · ENTER apply · ESC clear` and `Navigation: ↑↓ navigate` (`screens/inventory.mts:104-144`, `screens/catalog.mts:81-95`).
- **New:** The normal shortcuts stay visible although those letters now go into the search field.
- **Suggested fix:** Pass the editing state to the shortcut builder in `chrome.js`.

Legacy (`inv-11-search@160x50`):

```text
 │ SHORTCUTS
 │ ───────────────────────────────────────────────────────────────────────────────────────────────────────────
 │ Filters: TYPE to search · BACKSPACE edit · ENTER apply · ESC clear
 │ Navigation: ↑↓ navigate
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

New (`inv-11-search@160x50`):

```text
│ SHORTCUTS
│ Actions: A Add · G Manage Catalog · R refresh inventory · Shift+U update all · H unmanaged · P preview · V r
│ Filters: F filter · C catalog · K kind · L license
│ Display: ? guide · D details
│ Navigation: I Catalog · M Marketplace · 1 User / 2 Project · ←/→ scope · ↑↓ navigate · Q quit
```

### A13: SHORTCUTS panel has no rule under its title

- **Surface:** Shortcuts
- **Severity:** low
- **Legacy:** Title, then a full-width `─` rule (`components/shortcuts/`).
- **New:** Title directly followed by the text (`dashboard/chrome.js:20-85`).
- **Suggested fix:** Add the rule in `chrome.js`. This also restores the legacy panel height and the list height, which is now one row taller.

Legacy (`inv-01-start@160x50`):

```text
 ┌──────────────────────────────────────────────────────────────────────────────────────────────────
 │ SHORTCUTS
 │ ─────────────────────────────────────────────────────────────────────────────────────────────────
 │ Actions: A Add · G Manage Catalog · R refresh inventory · Shift+U update all · H unmanaged · P pr
 │ Filters: F filter · C catalog · K kind · L license
 │ Display: ? guide · D details
 │ Navigation: I Catalog · M Marketplace · 1 User / 2 Project · ←/→ scope · ↑↓ navigate · Q quit
 └──────────────────────────────────────────────────────────────────────────────────────────────────
```

New (`inv-01-start@160x50`):

```text
┌───────────────────────────────────────────────────────────────────────────────────────────────────
│ SHORTCUTS
│ Actions: A Add · G Manage Catalog · R refresh inventory · Shift+U update all · H unmanaged · P pre
│ Filters: F filter · C catalog · K kind · L license
│ Display: ? guide · D details
│ Navigation: I Catalog · M Marketplace · 1 User / 2 Project · ←/→ scope · ↑↓ navigate · Q quit
└───────────────────────────────────────────────────────────────────────────────────────────────────
```

### A14: Shortcut keys are not highlighted and descriptions are not dim

- **Surface:** Shortcuts
- **Severity:** low
- **Legacy:** Keys are bold cyan and the rest is dim (`components/shortcuts/`).
- **New:** One plain style (`dashboard/chrome.js:20-85`).
- **Suggested fix:** Render key and label as separate spans in `chrome.js`.

### A15: Shortcut texts, order and grouping differ in Add

- **Surface:** Shortcuts, Add
- **Severity:** medium
- **Legacy:** Four lines: Actions `ENTER install · V revisions · P preview/audit`, Filters `F filter · …`, Display `? guide · D details`, Navigation (`screens/catalog.mts:81-95`).
- **New:** Two lines: other order, `F search` under Actions, navigation appended to Filters, no `↑↓ navigate`, no `D details` (`dashboard/chrome.js:20-85`).
- **Suggested fix:** Use the four legacy groups in `chrome.js`. `T`, `S` and `O` may stay in Filters (accepted).

Legacy (`add-01-start@160x50`):

```text
 ┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 │ SHORTCUTS
 │ ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 │ Actions: ENTER install · V revisions · P preview/audit
 │ Filters: F filter · C catalog · K kind · L license
 │ Display: ? guide · D details
 │ Navigation: I Catalog · M Marketplace · Esc back · ↑↓ navigate · Q quit
 └──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

New (`add-01-start@160x50`):

```text

┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ SHORTCUTS
│ Actions: Enter install · P preview · V revisions · F search
│ Filters: C catalog · K kind · L license · T tag · S status · O sort · Esc back · I Catalog · M Marketplace · ? guide · Q quit
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

### A16: Extra blank line above SHORTCUTS in Add

- **Surface:** Add
- **Severity:** low
- **Legacy:** The panel touches the workspace.
- **New:** One blank row between them (`dashboard/workspace.js:383-425`).
- **Suggested fix:** Remove the bottom margin for the Add page.

### A17: Shortcut line wraps badly at 140 columns

- **Surface:** Shortcuts, 140x50
- **Severity:** low
- **Legacy:** Everything fits, because the line is contextual.
- **New:** `Delete` / ` remove` is split over two rows with a leading space.
- **Suggested fix:** Fixed by A11; otherwise break lines only at ` · `.

Legacy (`x-140x50@160x50`):

```text
 │ Actions: A Add · G Manage Catalog · R refresh inventory · Shift+U update all · H unmanaged · P preview · Delete remove                 │
 │ Filters: F filter · C catalog · K kind · L license                                                                                     │
```

New (`x-140x50@160x50`):

```text
│ Actions: A Add · G Manage Catalog · R refresh inventory · Shift+U update all · H unmanaged · P preview · V revisions · U update · Delete │
│  remove                                                                                                                                  │
│ Filters: F filter · C catalog · K kind · L license                                                                                       │
```

### A18: Button labels contain their shortcut

- **Surface:** All toolbars and detail actions
- **Severity:** medium
- **Legacy:** `Refresh inventory`, `Add`, `Preview / audit` (`components/button/button.mts`, `button-row.mts:10-15`).
- **New:** `Refresh inventory (r)`, `Update all (2) (U)`, `Add (a)`, `Hide unmanaged (h)`, `Preview / audit (p)`, `Revisions (v)`, `Update resource (u)` (`dashboard/primitives.js:215-257`).
- **Suggested fix:** Stop appending the key in `primitives.js`; the SHORTCUTS panel already lists it.

Legacy (`inv-01-start@160x50`):

```text
 ╭───────────────────╮  ╭────────────────╮  ╭─────╮  ╭────────────────╮
 │ Refresh inventory │  │ Update all (2) │  │ Add │  │ Manage Catalog │
 ╰───────────────────╯  ╰────────────────╯  ╰─────╯  ╰────────────────╯
 ╭───────┬──────────╮ ╭────────────────╮
 │› User │  Project │ │ Hide unmanaged │
 ╰───────┴──────────╯ ╰────────────────╯
```

New (`inv-01-start@160x50`):

```text
╭───────────────────────╮  ╭────────────────────╮  ╭─────────╮  ╭────────────────────╮
│ Refresh inventory (r) │  │ Update all (2) (U) │  │ Add (a) │  │ Manage Catalog (g) │
╰───────────────────────╯  ╰────────────────────╯  ╰─────────╯  ╰────────────────────╯
╭────────────────────╮  ╭────────────────────╮
│ › User     Project │  │ Hide unmanaged (h) │
╰────────────────────╯  ╰────────────────────╯
```

### A19: Button borders are gray instead of white

- **Surface:** Buttons
- **Severity:** low
- **Legacy:** White border when idle (`components/button/button.mts`).
- **New:** Gray border (`dashboard/primitives.js:215-257`).
- **Suggested fix:** Use the legacy idle colour.

Styles, written `«foreground/background/attributes»` (`B` bold, `D` dim, `I` inverse):

```text
legacy  «white//»╭─ │ Hide unmanaged │
new     «gray//»╭─ │ «//»Hide unmanaged (h)
```

### A20: Primary and destructive actions have no colour

- **Surface:** Detail actions
- **Severity:** medium
- **Legacy:** Install and Update are cyan; Remove and Uninstall are bright red (`components/button/button.mts`).
- **New:** All actions look the same (`dashboard/primitives.js:215-257`).
- **Suggested fix:** Add a tone to the button primitive and pass it from `inventory/screen.js` and the Add details.

### A21: Focused button uses inverse video instead of `›`

- **Surface:** Buttons
- **Severity:** medium
- **Legacy:** `│ › Hide unmanaged │`: the button grows by two columns (`components/button/button.mts`).
- **New:** Cyan border with inverse label (`dashboard/primitives.js:215-257`).
- **Suggested fix:** Render the marker in `primitives.js`.

Legacy (`invf-tab03@160x50`):

```text
 ╭───────┬──────────╮ ╭──────────────────╮
 │› User │  Project │ │ › Hide unmanaged │
 ╰───────┴──────────╯ ╰──────────────────╯
```

New (`invf-tab03@160x50`):

```text
╭────────────────────╮  ╭────────────────────╮
│ › User     Project │  │ Hide unmanaged (h) │
╰────────────────────╯  ╰────────────────────╯
```

Styles, written `«foreground/background/attributes»` (`B` bold, `D` dim, `I` inverse):

```text
legacy  «white//»│ › Hide unmanaged │
new     «cyan//»│ «//I»Hide unmanaged (h) «cyan//»│
```

### A22: Scope switch has no divider and a different highlight

- **Surface:** User / Project switch
- **Severity:** medium
- **Legacy:** A segmented control with `┬ │ ┴`; the selected half is filled to the divider and the focus border is blue (`components/resource-browser.mts:171-266`).
- **New:** One box with spaces between the two labels and a cyan focus border (`dashboard/primitives.js:345-360`).
- **Suggested fix:** Port the segmented control to `primitives.js`.

Legacy (`inv-01-start@160x50`):

```text
 ╭───────┬──────────╮ ╭────────────────╮
 │› User │  Project │ │ Hide unmanaged │
 ╰───────┴──────────╯ ╰────────────────╯
```

New (`inv-01-start@160x50`):

```text
╭────────────────────╮  ╭────────────────────╮
│ › User     Project │  │ Hide unmanaged (h) │
╰────────────────────╯  ╰────────────────────╯
```

Legacy (`inv-07-project@160x50`):

```text
 ╭───────┬──────────╮ ╭────────────────╮
 │  User │› Project │ │ Hide unmanaged │
 ╰───────┴──────────╯ ╰────────────────╯
```

New (`inv-07-project@160x50`):

```text
╭────────────────────╮  ╭────────────────────╮
│   User   › Project │  │ Hide unmanaged (h) │
╰────────────────────╯  ╰────────────────────╯
```

### A23: Gap between the scope switch and its neighbour is 2 instead of 1

- **Surface:** Inventory toolbar
- **Severity:** low
- **Legacy:** 1 column.
- **New:** 2 columns (`inventory/screen.js`).
- **Suggested fix:** Set the gap to 1.

### A24: Filter boxes have a fixed width of 20

- **Surface:** Search row
- **Severity:** medium
- **Legacy:** Boxes fit their value: `│ All kinds▾ │` (`control-layout-plan.mts:131-311`).
- **New:** Always 20 columns, with a space before `▾` (`catalogs/facet-menu.js:81-99`). The search field loses 6 columns in Inventory and 48 in Add at 160 columns.
- **Suggested fix:** Port `control-layout-plan` sizing to `facet-menu.js`.

Legacy (`inv-01-start@160x50`):

```text
            Kind           Catalog           License           Sort by
──────────╮ ╭────────────╮ ╭───────────────╮ ╭───────────────╮ ╭──────────────╮
          │ │ All kinds▾ │ │ All catalogs▾ │ │ All licenses▾ │ │ Default      │
──────────╯ ╰────────────╯ ╰───────────────╯ ╰───────────────╯ ╰──────────────╯
```

New (`inv-01-start@160x50`):

```text
     Kind                 Catalog              License              Sort by
───╮ ╭──────────────────╮ ╭──────────────────╮ ╭──────────────────╮ ╭──────────╮
   │ │ All kinds ▾      │ │ All catalogs ▾   │ │ All licenses ▾   │ │ Default  │
───╯ ╰──────────────────╯ ╰──────────────────╯ ╰──────────────────╯ ╰──────────╯
```

### A25: Sort box is 12 columns wide instead of 16

- **Surface:** Search row
- **Severity:** low
- **Legacy:** 16 (`control-layout-plan.mts`).
- **New:** 12 (`dashboard/primitives.js:259-274`).
- **Suggested fix:** Use the legacy width.

### A26: Filter labels are gray instead of bold white

- **Surface:** Search row
- **Severity:** low
- **Legacy:** `Search`, `Kind`, `Catalog` … bold white; bold cyan when focused.
- **New:** Gray; bold white when focused (`catalogs/facet-menu.js:81-99`, `dashboard/primitives.js:259-274`).
- **Suggested fix:** Use the legacy label colours.

Styles, written `«foreground/background/attributes»` (`B` bold, `D` dim, `I` inverse):

```text
legacy  «cyan//B»› Search … «white//B»Kind
new     «//B»› Search … «gray//»Kind
```

### A27: Filter menu opens one row lower

- **Surface:** Filter menus
- **Severity:** low
- **Legacy:** The option list covers the bottom border of its control (`control-layout.mts`).
- **New:** The list starts under the control, one row lower.
- **Suggested fix:** Move the overlay up by one row in `facet-menu.js`.

Legacy (`invm-kind-menu@160x50`):

```text
       › Kind         Catalog
─────╮ ╭────────────╮ ╭───────────────╮
     │ │ All kinds▾ │ │ All catalogs▾ │
─────╯ ╭──────────────╮───────────────╯
       │ › ✓ All kinds│
       │     agent    │
       │     skill    │
       ╰──────────────╯
```

New (`invm-kind-menu@160x50`):

```text
          Kind                 Catalog
────────╮ ╭──────────────────╮ ╭────────
        │ │ All kinds ▾      │ │ All cat
────────╯ ╰──────────────────╯ ╰────────
──────────╭──────────────────╮
talog (g) │ › ✓ All kinds    │
──────────│     agent        │
          │     skill        │
          ╰──────────────────╯
```

### A28: Opening a filter with the mouse does not mark its label

- **Surface:** Filter menus
- **Severity:** low
- **Legacy:** `› Kind` appears as soon as the menu opens, and remains after a choice.
- **New:** No marker while the menu is open or after a choice (same capture as above).
- **Suggested fix:** Move focus to the control on click in `facet-menu.js`.

### A29: Clicking Sort does not mark its label

- **Surface:** Sort
- **Severity:** low
- **Legacy:** `› Sort by` after the click.
- **New:** The value changes without a focus marker.
- **Suggested fix:** Same fix, in `dashboard/primitives.js:259-274`.

Legacy (`invm-sorted-name@160x50`):

```text
     License           › Sort by
───╮ ╭───────────────╮ ╭──────────────╮
s▾ │ │ All licenses▾ │ │ Name         │
───╯ ╰───────────────╯ ╰──────────────╯
```

New (`invm-sorted-name@160x50`):

```text
       License              Sort by
─────╮ ╭──────────────────╮ ╭──────────╮
 ▾   │ │ All licenses ▾   │ │ Name     │
─────╯ ╰──────────────────╯ ╰──────────╯
```

### A30: No rule under INSTALLED RESOURCES / ADD FROM CATALOG / DETAILS

- **Surface:** Workspace
- **Severity:** low
- **Legacy:** A rule joined to the pane divider: `─…┼ ─…` (`layouts/joined-workspace.mts:23-289`).
- **New:** No rule (`dashboard/workspace.js:268-290`).
- **Suggested fix:** Add the rule row in `workspace.js`.

Legacy (`inv-01-start@160x50`):

```text
───────────────────────────────────────────────────────────────┐
               6 results│ DETAILS                     PgUp/PgDn│
────────────────────────┼ ─────────────────────────────────────│
TUS                     │ agent                                │
anaged                  │                                      │
anaged                  │ my-agent                             │
```

New (`inv-01-start@160x50`):

```text
────────────────────────────────────────────────────────────────┐
             6 results │ DETAILS                                │
TATUS                  │ agent                                  │
nmanaged               │                                        │
nmanaged               │ my-agent                               │
urrent                 │                                        │
```

### A31: List title is indented and the count is not flush right

- **Surface:** Workspace
- **Severity:** low
- **Legacy:** `│INSTALLED RESOURCES … 6 results│`.
- **New:** `│ INSTALLED RESOURCES … 6 results │` (`dashboard/workspace.js:268-290`).
- **Suggested fix:** Remove the title-row padding.

### A32: Column headers have another style

- **Surface:** Workspace
- **Severity:** low
- **Legacy:** Gray and bold in both lists.
- **New:** Unstyled in Inventory, dim in Add (`dashboard/workspace.js`).
- **Suggested fix:** Use gray bold in both.

Styles, written `«foreground/background/attributes»` (`B` bold, `D` dim, `I` inverse):

```text
legacy  «gray//B»RESOURCE
new     Inventory «//»RESOURCE   Add «//D»RESOURCE
```

### A33: Column widths and pane split differ

- **Surface:** Workspace
- **Severity:** medium
- **Legacy:** Adaptive widths from the visible content (`adaptiveColumnWidths` in `layouts/joined-workspace.mts`); details take about 24%.
- **New:** Fixed percentages; details take about 26% (`dashboard/workspace.js:98-180`). A 67-character name fits in legacy and is cut in new, although KIND and CATALOG have spare room.
- **Suggested fix:** Port `adaptiveColumnWidths` and the legacy split.

Legacy (`add-01-start@160x50`):

```text
 │   RESOURCE                                                                    KIND          CATALOG     INSTALLED   │
 │›  a-very-long-skill-identifier-that-does-not-fit-in-narrow-columns            skill         Fixture     no          │
 │   accessibility-audit                                                         skill         Fixture     no          │
 │   api-design                                                                  skill         Fixture     user        │
 │   blog-outline                                                                skill         Fixture     no          │
```

New (`add-01-start@160x50`):

```text
│   RESOURCE                                               KIND                CATALOG                      INSTALLED │
│ › a-very-long-skill-identifier-that-does-not-fit-in-nar… skill               Fixture                      no        │
│   accessibility-audit                                    skill               Fixture                      no        │
│   api-design                                             skill               Fixture                      yes       │
│   blog-outline                                           skill               Fixture                      no        │
```

### A34: Truncated text ends with `…` instead of `...`

- **Surface:** Workspace
- **Severity:** low
- **Legacy:** `...`
- **New:** `…` (`dashboard/workspace.js`).
- **Suggested fix:** Use the legacy truncation helper.

### A35: Selection marker is one column further right

- **Surface:** Workspace
- **Severity:** low
- **Legacy:** `│›  name`
- **New:** `│ › name`
- **Suggested fix:** Follow the legacy cell layout. The selected row must also be highlighted from border to border.

### A36: Details pane has a “Scroll:” line inside the body

- **Surface:** Details
- **Severity:** medium
- **Legacy:** `PgUp/PgDn` is shown at the right of the DETAILS title, only when the text overflows.
- **New:** `Scroll: PgUp/PgDn, wheel (1/49)` plus a blank row inside the pane (`dashboard/primitives.js:461`). It costs two rows of content.
- **Suggested fix:** Show the hint in the title row and remove the body line.

Legacy (`ouninstall-3-after@160x50`):

```text
lts│ DETAILS                     PgUp/PgDn│
───┼ ─────────────────────────────────────│
   │ skill                                │
   │                                      │
   │ code-review                          │
   │                                      │
   │ Reviews a diff before it is merged.  │
   │ Checks the change for correctness,   │
   │ naming, security and missing tests,  │
   │ and reports what it found with file  │
   │ and line references. Checks the      │
   │ change for correctness, naming,      │
   │   Update resource   Uninstall        │
   │   Preview / audit                    │
   │   Propose local changes              │
   │   Revisions                          │
```

New (`ouninstall-3-after@160x50`):

```text
s │ DETAILS                                │
  │ agent                                  │
  │                                        │
  │ my-agent                               │
  │                                        │
  │ Local agent.                           │
  │                                        │
  │ INSTALLED FOR                          │
  │ Claude Code                            │
  │                                        │
  │ INSTALLED PATH                         │
  │ .claude/agents/my-agent.md             │
  │                                        │
  │ Scroll: PgUp/PgDn, wheel (1/4)         │
  │                                        │
  │ Remove  Preview / audit (p)            │
```

### A37: Detail actions are plain text at 160x50

- **Surface:** Details
- **Severity:** medium
- **Legacy:** Boxed button pairs, or a compact two-column list when there is no room (`screens/inventory.mts:289-440`).
- **New:** Unboxed words such as `Uninstall  Preview / audit (p)`. Boxes appear only when the pane has at least 24 rows (`dashboard/workspace.js:131-137`), for example at 220x60.
- **Suggested fix:** Use the legacy threshold and compact layout in `workspace.js`.

Legacy (`omany-stab@160x50`):

```text
lts│ DETAILS                              │
───┼ ─────────────────────────────────────│
   │ agent                                │
   │                                      │
   │ planner                              │
   │                                      │
   │ planner agent. Checks the change for │
   │ ╭───────────╮ ╭─────────────────╮    │
   │ │ Uninstall │ │ Preview / audit │    │
   │ ╰───────────╯ ╰─────────────────╯    │
   │ ╭───────────────────────╮            │
   │ │ Propose local changes │            │
   │ ╰───────────────────────╯            │
   │ ╭───────────╮                        │
   │ │ Revisions │                        │
   │ ╰───────────╯                        │
──────────────────────────────────────────┘
```

New (`omany-stab@160x50`):

```text
s │ DETAILS                                │
  │ agent                                  │
  │                                        │
  │ planner                                │
  │                                        │
  │ planner agent. Checks the change for   │
  │ correctness, naming, security and      │
  │ missing tests, and reports what it     │
  │ found with file and line references.   │
  │                                        │
  │ CATALOG                                │
  │ Fixture                                │
  │                                        │
  │ Scroll: PgUp/PgDn, wheel (1/18)        │
  │                                        │
  │ Uninstall  Preview / audit (p)         │
  │ Propose local changes  Revisions (v)   │
```

### A38: Wrapped lines start with a space

- **Surface:** Details
- **Severity:** low
- **Legacy:** Words wrap cleanly.
- **New:** A continuation line can begin with a space (`" for correctness"`).
- **Suggested fix:** Wrap with the terminal text helper before rendering in `workspace.js`.

Legacy (`inv-05-api-design@160x50`):

```text
   │ planner                              │
   │                                      │
   │ planner agent. Checks the change for │
   │ ╭───────────╮ ╭─────────────────╮    │
   │ │ Uninstall │ │ Preview / audit │    │
   │ ╰───────────╯ ╰─────────────────╯    │
   │ ╭───────────────────────╮            │
```

New (`inv-05-api-design@160x50`):

```text
  │                                        │
  │ Helps with api design. Checks the      │
  │ change for correctness, naming,        │
  │ security and missing tests, and        │
  │ reports what it found with file and    │
  │ line references.                       │
  │                                        │
```

### A39: With details hidden, resource actions disappear

- **Surface:** Inventory, `D`
- **Severity:** medium
- **Legacy:** Hiding the pane moves the actions to a button row above the scope switch: Uninstall, Preview / audit, Propose local changes, Revisions.
- **New:** No row is added, so the mouse and Tab can no longer reach these actions (`inventory/screen.js`).
- **Suggested fix:** Render the resource actions in the toolbar when details are hidden.

Legacy (`inv-06-no-details@160x50`):

```text
 ╭───────────────────╮  ╭────────────────╮  ╭─────╮  ╭────────────────╮
 │ Refresh inventory │  │ Update all (2) │  │ Add │  │ Manage Catalog │
 ╰───────────────────╯  ╰────────────────╯  ╰─────╯  ╰────────────────╯
 ╭───────────╮  ╭─────────────────╮  ╭───────────────────────╮  ╭───────────╮
 │ Uninstall │  │ Preview / audit │  │ Propose local changes │  │ Revisions │
 ╰───────────╯  ╰─────────────────╯  ╰───────────────────────╯  ╰───────────╯
 ╭───────┬──────────╮ ╭────────────────╮
 │› User │  Project │ │ Hide unmanaged │
 ╰───────┴──────────╯ ╰────────────────╯

 ┌──────────────────────────────────────────────────────────────────────────────────────────────────
```

New (`inv-06-no-details@160x50`):

```text
╭───────────────────────╮  ╭────────────────────╮  ╭─────────╮  ╭────────────────────╮
│ Refresh inventory (r) │  │ Update all (2) (U) │  │ Add (a) │  │ Manage Catalog (g) │
╰───────────────────────╯  ╰────────────────────╯  ╰─────────╯  ╰────────────────────╯
╭────────────────────╮  ╭────────────────────╮
│ › User     Project │  │ Hide unmanaged (h) │
╰────────────────────╯  ╰────────────────────╯

┌───────────────────────────────────────────────────────────────────────────────────────────────────
│ INSTALLED RESOURCES
```

### A40: Tab order: each action is its own stop

- **Surface:** Focus
- **Severity:** medium
- **Legacy:** The toolbar and the resource actions are one stop each; ←/→ moves inside (`dashboard.mts:926-947`, `1104-1114`).
- **New:** Every button is a stop. In Inventory the cycle needs 4 extra Tab presses for the toolbar alone.
- **Suggested fix:** Group buttons in one focus stop with ←/→ in `dashboard/navigation.js`.

### A41: Ctrl+C in a confirmation quits Kitia

- **Surface:** All review dialogs
- **Severity:** medium
- **Legacy:** Ctrl+C cancels the confirmation (`features/resources/workflow.mts:361`). The process keeps running (checked in the uninstall dialog).
- **New:** Ink exits at once: `exitOnCtrlC: true` (`dashboard/index.js:70`).
- **Suggested fix:** Set `exitOnCtrlC: false`, handle Ctrl+C in the page, and let an open dialog consume it.

### A42: `q` closes dialogs instead of quitting or being ignored

- **Surface:** Dialogs
- **Severity:** low
- **Legacy:** In INSTALL OPTIONS `q` quits Kitia; in CONFIRM UNINSTALL it does nothing.
- **New:** `q` is the Cancel key of every dialog (`dashboard/primitives.js:473-501`).
- **Suggested fix:** Decide once for all dialogs. Closing is safer than quitting, but it is a change of behaviour.

## 2. Dialog base (shared by every modal)

These differences apply to every modal below and should be fixed once, in the shared primitives.

### A43: No opaque background or foreground

- **Surface:** All dialogs
- **Severity:** medium
- **Legacy:** Background `#111827`, foreground `#f9fafb` (`modals.mts:160-272`).
- **New:** Terminal background (`dashboard/primitives.js:473-501`).
- **Suggested fix:** Apply the legacy dialog colours in `primitives.js`.

### A44: Border colour is always cyan

- **Surface:** All dialogs
- **Severity:** medium
- **Legacy:** The accent follows the purpose: blue, yellow for warnings, bright red for errors and removals, green for a new version or success (`modals.mts:606-938`).
- **New:** Cyan everywhere (`dashboard/primitives.js:141-168`).
- **Suggested fix:** Add a tone to the dialog primitive and pass it from each caller.

### A45: Separate SHORTCUTS panel under dialogs is missing

- **Surface:** All dialogs
- **Severity:** medium
- **Legacy:** A second box under the dialog with a rule and the keys (`modals.mts:606-938`).
- **New:** None, or a small box nested inside the dialog (guide, revisions).
- **Suggested fix:** Render the legacy panel under the dialog in `primitives.js`.

Legacy (`x-confirm@160x50`):

```text
  ┌─ CONFIRM UNINSTALL ──────────────────────────────────────────┐
──│ Uninstall skill:api-design from user?                        │──
  │ Tracked paths:                                               │re
──│ • .agents/skills/api-design/SKILL.md                         │──
  │ • .claude/skills/api-design/SKILL.md                         │
  │ Kitia removes the entire managed skill folder and all of its │
  │ contents; locally modified tracked files still block         │
  │ uninstall.                                                   │
  │                                                              │
  │ ╭────────╮ ╭───────────╮                                     │
  │ │ CANCEL │ │ UNINSTALL │                                     │
  │ ╰────────╯ ╰───────────╯                                     │
  └──────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────┐
  │ SHORTCUTS                                                    │
  │ ──────────────────────────────────────────────────────────── │
  │ Actions                                                      │
──│ ENTER CONFIRM · Y/N SHORTCUTS                                │──
──│ Navigation                                                   │──
  │ ←/→ CHOOSE                                                   │
──└──────────────────────────────────────────────────────────────┘──
sh inventory · Shift+U update all · H unmanaged · P preview · V revi
```

New (`x-confirm@160x50`):

```text
──╯  ╰─────────╯  ╰────────────────────╯
  ┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
  │ api-design · user                                            │
  │ Source: Fixture · skill:api-design · fixture/team-tools      │
  │ Revision: 471fe3fa8ab5edabbdcc2898d9cdae10358c3dcc           │
──│ Target: /tmp/kp/full/n/home                                  │──
  │ .agents/skills/api-design/SKILL.md                           │su
  │ .claude/skills/api-design/SKILL.md                           │
  │ Apply reviewed changes (y)                                   │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
                               skill            Current
                               skill            Update available
```

### A46: Dialog buttons are text links

- **Surface:** All dialogs
- **Severity:** medium
- **Legacy:** Boxed uppercase buttons; the focused one has `›` and a colour; ←/→ moves (`modals.mts`).
- **New:** Lines such as `Apply reviewed changes (y)` and `Cancel (q)`, one per row (`dashboard/primitives.js:215-257`).
- **Suggested fix:** Use the boxed button row in dialogs.

### A47: Default focus is missing

- **Surface:** Confirmations
- **Severity:** medium
- **Legacy:** CANCEL is focused, so Enter cancels safely. Install options focus Scope, so ←/→ works at once.
- **New:** Nothing is focused. Enter and ←/→ do nothing until Tab is pressed (`x-confirm-enter-default`, `keys-1-scope-right`).
- **Suggested fix:** Set an initial focus for each dialog.

Legacy (`keys-1-scope-right@160x50`):

```text
  │ License: MIT                                                 │
  │ › Scope                                                      │
──│ [User] [Project]                                             │──
  │ Target: /private/tmp/kp/keys-160x50/l/project                │re
──│ Destinations                                                 │──
```

New (`keys-1-scope-right@160x50`):

```text
  ┌─ INSTALL OPTIONS ────────────────────────────────────────────┐
  │ commit-helper · skill                                        │
  │ Scope: user (←/→)                                            │
──│ Target: /tmp/kp/keys-160x50/n/home                           │──
  │ Destinations                                                 │su
```

### A48: `N` does not cancel

- **Surface:** Confirmations
- **Severity:** medium
- **Legacy:** `Y` confirms and `N` cancels (`features/resources/workflow.mts:361`).
- **New:** Only `y`, `q` and Esc are bound. The dialog stays open after `n` (`x-confirm-n`).
- **Suggested fix:** Bind `n` in `packages/react-ui/src/dashboard/operations.js` or in the terminal dialog.

### A49: Dialogs cover the header controls

- **Surface:** All dialogs
- **Severity:** low
- **Legacy:** The top of a dialog stays below the controls (`modals.mts:160-272`).
- **New:** Centred in the screen; tall dialogs cover toolbar, filters, tabs and even the wordmark (see A141).
- **Suggested fix:** Give the overlay the legacy top boundary.

### A50: Overflow hint differs

- **Surface:** Long dialogs
- **Severity:** low
- **Legacy:** Page keys and a page indicator in the shortcuts panel.
- **New:** `Scroll: Shift+↑/↓, wheel (1/24)` in the body (`dashboard/primitives.js:461`).
- **Suggested fix:** Use the legacy text and keys.

### A51: Closing text is “Cancel (q)” even after success

- **Surface:** Result dialogs
- **Severity:** low
- **Legacy:** `CLOSE`, or no dialog at all.
- **New:** `Cancel (q)` stays after `Complete` (see A103).
- **Suggested fix:** Change the label when nothing can be cancelled any more.

## 3. Loading and progress

### A52: No loading modal

- **Surface:** Every asynchronous action
- **Severity:** high
- **Legacy:** A `LOADING` modal, 72 columns wide with a blue border, an animated cyan sleeping cat and a live message (`modals.mts:221-272`).
- **New:** A small static cat next to a text, inside whatever dialog is open, or plain text only (`dashboard/primitives.js:202-209`).
- **Suggested fix:** Create the legacy loading modal in `primitives.js` and use it for all `Busy` states. This is the root of the other entries in this section.

Legacy (`iapply-3-progress-2@160x50`):

```text
  ┌─ LOADING ────────────────────────────────────────────────────────────┐
──│ Installing skill:commit-helper...                                    │
  │                            /\_/\                                     │
  │                           (-.-  )___ z                               │
  │                            (___/____)                                │
  └──────────────────────────────────────────────────────────────────────┘
```

New (`iapply-3-progress-2@160x50`):

```text
  ┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
  │ commit-helper · user                                         │
──│ Source: Fixture · skill:commit-helper · fixture/team-tools   │
  │ Revision: 471fe3fa8ab5edabbdcc2898d9cdae10358c3dcc           │
  │ Target: /tmp/kp/iapply-160x50/n/home                         │
  │ .agents/skills/commit-helper/SKILL.md                        │
  │ Audit: complete                                              │
  │  /\_/\                                                       │
  │ ( -.- ) zZ Applying reviewed changes…                        │
  │  (___)                                                       │
  └──────────────────────────────────────────────────────────────┘
```

### A53: Startup looks like an empty inventory

- **Surface:** Startup
- **Severity:** high
- **Legacy:** Modal `Loading inventory and catalogs...` over the page.
- **New:** No modal. The page shows `0 results`, `Update all (0)` and “No resources found.” in the details, next to `Loading inventory…` (`inventory/screen.js:284`, `dashboard/chrome.js:106`).
- **Suggested fix:** Show the loading modal, and do not render empty-state texts while loading.

Legacy (`start-loading-2@160x50`):

```text
 ╭───────────────────╮  ╭────────────────╮  ╭─────╮  ╭────────────────╮
 │ Refresh inventory │  │ Update all (0) │  │ Add │  │ Manage Catalog │
 ╰───────────────────╯  ╰────────────────╯  ╰─────╯  ╰────────────────╯
 ╭───────┬──────────╮ ╭────────────────╮
 │› User │  Project │ │ Hide unmanaged │
 ╰───────┴──────────╯ ╰────────────────╯

 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │INSTALLED RESOURCES                                                                                         0 results│ DETAILS                              │
 │─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼ ─────────────────────────────────────│
 │   RESOURCE                                                             KIND              STATUS                     │ No resources found.                  │
 │No matching resources.                                                                                               │                                      │
 │                                          ┌─ LOADING ────────────────────────────────────────────────────────────┐   │                                      │
 │                                          │ Loading inventory and catalogs...                                    │   │                                      │
 │                                          │                            /\_/\      z                              │   │                                      │
 │                                          │                           (-.-  )___                                 │   │                                      │
 │                                          │                            (___/____)                                │   │                                      │
 │                                          └──────────────────────────────────────────────────────────────────────┘   │                                      │
 │                                                                                                                     │                                      │
```

New (`start-loading-2@160x50`):

```text
┌───────────────────────────────────────────────────┐ ┌──────────────────────────────────────────────────┐ ┌───────────────────────────────────────────────────┐
│ PROJECT                                           │ │ USER                                             │ │ UPDATES                                           │
│ Loading inventory…                             …  │ │ Loading inventory…                             … │ │ 0 current · 0 warning(s)                       0  │
└───────────────────────────────────────────────────┘ └──────────────────────────────────────────────────┘ └───────────────────────────────────────────────────┘
Search                                                                               Kind                 Catalog              License              Sort by
╭──────────────────────────────────────────────────────────────────────────────────╮ ╭──────────────────╮ ╭──────────────────╮ ╭──────────────────╮ ╭──────────╮
│ Search resources…                                                                │ │ All kinds ▾      │ │ All catalogs ▾   │ │ All licenses ▾   │ │ Default  │
╰──────────────────────────────────────────────────────────────────────────────────╯ ╰──────────────────╯ ╰──────────────────╯ ╰──────────────────╯ ╰──────────╯
╭───────────────────────╮  ╭────────────────────╮  ╭─────────╮  ╭────────────────────╮
│ Refresh inventory (r) │  │ Update all (0) (U) │  │ Add (a) │  │ Manage Catalog (g) │
╰───────────────────────╯  ╰────────────────────╯  ╰─────────╯  ╰────────────────────╯
╭────────────────────╮  ╭────────────────────╮
│ › User     Project │  │ Hide unmanaged (h) │
╰────────────────────╯  ╰────────────────────╯

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ INSTALLED RESOURCES                                                                                       0 results │ DETAILS                                │
│   RESOURCE                                                                 KIND             STATUS                  │ No resources found.                    │
│ Loading inventory…                                                                                                  │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
```

### A54: Refresh empties the list

- **Surface:** Inventory, `R`
- **Severity:** high
- **Legacy:** The list stays visible under `Refreshing inventory...`.
- **New:** The list is cleared to 0 results until the refresh ends, then selection and scroll are rebuilt.
- **Suggested fix:** Keep the previous snapshot while reloading (`packages/react-ui/src/dashboard/index.js`, `useDashboardResource`) and overlay the modal.

Legacy (`start-refresh-2@160x50`):

```text
 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │INSTALLED RESOURCES                                                                                         6 results│ DETAILS                     PgUp/PgDn│
 │─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼ ─────────────────────────────────────│
 │   RESOURCE                                                             KIND              STATUS                     │ agent                                │
 │›  my-agent                                                             agent             Unmanaged                  │                                      │
 │   my-local-skill                         ┌─ LOADING ────────────────────────────────────────────────────────────┐   │ my-agent                             │
 │   planner                                │ Refreshing inventory...                                              │   │                                      │
 │   api-design                             │                            /\_/\                                     │   │ Local agent.                         │
 │   code-review                            │                           (-.-  )___ z                               │   │                                      │
 │   release-notes                          │                            (___/____)                                │   │ INSTALLED FOR                        │
 │                                          └──────────────────────────────────────────────────────────────────────┘   │ Claude Code                          │
 │                                                                                                                     │ ╭────────╮ ╭─────────────────╮       │
```

New (`start-refresh-2@160x50`):

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ INSTALLED RESOURCES                                                                                       0 results │ DETAILS                                │
│   RESOURCE                                                                 KIND             STATUS                  │ No resources found.                    │
│ Loading inventory…                                                                                                  │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
│                                                                                                                     │                                        │
```

### A55: Opening Add shows a full loading page

- **Surface:** Add
- **Severity:** medium
- **Legacy:** Add opens at once, because its data is loaded with the workspace.
- **New:** The whole workspace is replaced by `Loading catalog resources…` (`packages/react-ui/src/dashboard/index.js:202`).
- **Suggested fix:** Load browse data with the workspace, or keep the page frame and overlay the modal.

### A56: Installation steps are not reported

- **Surface:** Install
- **Severity:** medium
- **Legacy:** `Installing skill:commit-helper...`, `Retrieving the pinned resource...` and other live steps.
- **New:** One constant text, `Applying reviewed changes…` (`packages/react-ui/src/dashboard/operations.js:81-86`).
- **Suggested fix:** Expose the progress callback of the adapters and show its message.

### A57: Update-all steps are not reported

- **Surface:** Update all
- **Severity:** medium
- **Legacy:** `Updating eligible skills...`, then `Invoking GitHub CLI to update code-review for standard...`.
- **New:** `Reviewing files…`, then `Applying reviewed changes…`.
- **Suggested fix:** Same as above, for the bulk operation.

Legacy (`obulk-progress-3@160x50`):

```text
  ┌─ LOADING ────────────────────────────────────────────────────────────┐
  │ Invoking GitHub CLI to update code-review for standard...            │
  │                            /\_/\                                     │
  │                           (-.-  )___ z                               │
  │                            (___/____)                                │
  └──────────────────────────────────────────────────────────────────────┘
```

New (`obulk-progress-2@160x50`):

```text
  ┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
  │  /\_/\                                                       │
──│ ( -.- ) zZ Reviewing files…                                  │──
  │  (___)                                                       │su
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A58: An extra review-loading step appears before every confirmation

- **Surface:** Install, update, uninstall
- **Severity:** medium
- **Legacy:** The confirmation opens at once. The source is retrieved and audited after the user confirms, under the loading modal.
- **New:** `REVIEW CHANGES` first shows a static cat, `Reviewing files…` and `Cancel (q)`. The audit runs before the confirmation, so a blocked audit is also reported earlier.
- **Suggested fix:** Reviewing first is safer and can stay, but it needs acceptance. Show the loading modal until the review is ready.

New (`iapply-0-reviewing-2@160x50`):

```text



──┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
  │  /\_/\                                                       │
  │ ( -.- ) zZ Reviewing files…                                  │
  │  (___)                                                       │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A59: Preview loading leaves the current screen

- **Surface:** Preview / audit
- **Severity:** medium
- **Legacy:** Modal `Previewing skill:code-review...` over the current page.
- **New:** The page is replaced by a “Source inspection” frame with `Loading source…`.
- **Suggested fix:** Keep the page and overlay the modal in `packages/react-ui/src/source-inspection/index.js`.

### A60: Revision loading text and layout differ

- **Surface:** Revisions
- **Severity:** low
- **Legacy:** Modal `Loading commit history for code-review...`.
- **New:** The dialog is already open with “Select a commit…”, its keys and `Loading revisions…`, without the cat (`source-inspection/revisions.js`).
- **Suggested fix:** Use the loading modal.

New (`rev-loading-2@160x50`):

```text
  ┌─ RESOURCE REVISIONS ┐
  │ Fixture / skill:code-review                                  │
──│ Select a commit, then choose the installation scope.         │
  │ Loading revisions…                                           │
  │ ┌──────────────────────────────────────────────────────────┐ │
  │ │ SHORTCUTS                                                │ │
  │ │ ↑↓ select · Enter continue · Esc back                    │ │
  │ └──────────────────────────────────────────────────────────┘ │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A61: Plugin operations show an inline yellow line

- **Surface:** Plugin install
- **Severity:** medium
- **Legacy:** Modals `Preparing plugin installation...` and `Applying native plugin action...`.
- **New:** A yellow line that ends with `Ctrl+C quits Kitia.` (`plugins/operation.js:42-45`).
- **Suggested fix:** Use the loading modal.

### A62: The cat is a different drawing and does not move

- **Surface:** Loading
- **Severity:** low
- **Legacy:** Four animated frames of a lying cat with `z`.
- **New:** One frame: `( -.- ) zZ` (`dashboard/primitives.js:202-209`).
- **Suggested fix:** Port the legacy frames.

## 4. Startup states, notices, guide and update notice

### A63: Workspace load failure is not blocking and shows endless loading cards

- **Surface:** Startup with an invalid `catalogSources.json`
- **Severity:** high
- **Legacy:** Red modal `COULD NOT LOAD WORKSPACE` with the message and `Press Q or Ctrl+C to quit.` (`dashboard.mts:1419-1425`).
- **New:** The page opens, with one raw JSON error per scope. The PROJECT and USER cards stay on `Loading inventory…` for ever, and all actions stay available (`dashboard/chrome.js:106`).
- **Suggested fix:** Return an error state from the workspace snapshot and render the modal; add an error state to the cards.

Legacy (`ostartfail-1@160x50`):

```text
  ┌─ COULD NOT LOAD WORKSPACE ───────────────────────────────────┐
──│ Expected property name or '}' in JSON at position 2 (line 1  │──
  │ column 3)                                                    │re
──│ Press Q or Ctrl+C to quit.                                   │──
  └──────────────────────────────────────────────────────────────┘
```

New (`ostartfail-1@160x50`):

```text
┌───────────────────────────────────────────────────┐ ┌──────────────────────────────────────────────────┐ ┌──
│ PROJECT                                           │ │ USER                                             │ │ U
│ Loading inventory…                             …  │ │ Loading inventory…                             … │ │ 0
└───────────────────────────────────────────────────┘ └──────────────────────────────────────────────────┘ └──
Search                                                                               Kind                 Cata
╭──────────────────────────────────────────────────────────────────────────────────╮ ╭──────────────────╮ ╭───
│ Search resources…                                                                │ │ All kinds ▾      │ │ Al
╰──────────────────────────────────────────────────────────────────────────────────╯ ╰──────────────────╯ ╰───
╭───────────────────────╮  ╭────────────────────╮  ╭─────────╮  ╭────────────────────╮
│ Refresh inventory (r) │  │ Update all (0) (U) │  │ Add (a) │  │ Manage Catalog (g) │
╰───────────────────────╯  ╰────────────────────╯  ╰─────────╯  ╰────────────────────╯
╭────────────────────╮  ╭────────────────────╮
│ › User     Project │  │ Hide unmanaged (h) │
╰────────────────────╯  ╰────────────────────╯
USER · Expected property name or '}' in JSON at position 2 (line 1 column 3)
PROJECT · Expected property name or '}' in JSON at position 2 (line 1 column 3)

┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────
│ INSTALLED RESOURCES                                                                                       0
│   RESOURCE                                                                 KIND             STATUS
│ No matching resources.
```

### A64: Card shows “Loading inventory…” when one scope failed

- **Surface:** Inventory with a corrupt lock
- **Severity:** medium
- **Legacy:** The card shows `0 managed · 0 unmanaged` and `0`.
- **New:** The card stays on `Loading inventory…` and `…` after loading has ended.
- **Suggested fix:** Distinguish error from loading in `dashboard/chrome.js:106`.

Legacy (`oerror-1@160x50`):

```text
 ┌──────────────────────────────────────────────────┐
 │ USER                                             │
 │ 0 managed · 0 unmanaged                        0 │
 └──────────────────────────────────────────────────┘
```

New (`oerror-1@160x50`):

```text
 ┌──────────────────────────────────────────────────┐
 │ USER                                             │
 │ Loading inventory…                             … │
 └──────────────────────────────────────────────────┘
```

### A65: Inventory errors have another text

- **Surface:** Inventory notice
- **Severity:** medium
- **Legacy:** `USER · CATALOG_ERROR: Cannot read .agents/kitia-lock.json: …`, and “restore it from version control before continuing”.
- **New:** `USER · Cannot read installation lock: …` and `USER · Invalid installation lock structure`: no code, no file name and no recovery advice.
- **Suggested fix:** Keep the error code, the path and the advice in the adapter message.

Legacy (`oerror-1@160x50`):

```text
 USER · CATALOG_ERROR: Cannot read .agents/kitia-lock.json: Expected property name or '}' in JSON at position 2 (line 1 column 3)
```

New (`oerror-1@160x50`):

```text
USER · Cannot read installation lock: Expected property name or '}' in JSON at position 2 (line 1 column 3)
```

### A66: Unavailable catalog warning differs

- **Surface:** Inventory and Add
- **Severity:** medium
- **Legacy:** Inventory: `CATALOG · CATALOG_UNAVAILABLE: Broken catalog unavailable: Catalog index not found for Broken`. Add shows nothing.
- **New:** `Broken: Not indexed yet. Refresh this catalog.`, also in Add, where it pushes the page down by one row.
- **Suggested fix:** Use the legacy prefix and code, and do not repeat the notice in Add.

Legacy (`ocatalog-1@160x50`):

```text
 CATALOG · CATALOG_UNAVAILABLE: Broken catalog unavailable: Catalog index not found for Broken
```

New (`ocatalog-1@160x50`):

```text
Broken: Not indexed yet. Refresh this catalog.
```

### A67: No blank rows around inventory notices

- **Surface:** Inventory notice
- **Severity:** low
- **Legacy:** One blank row above and below.
- **New:** The notice touches the toolbar (same capture).
- **Suggested fix:** Add the margins in `inventory/screen.js`.

### A68: Migration modal is replaced by a line

- **Surface:** Inventory needs migration
- **Severity:** medium
- **Legacy:** Blocking modal `INVENTORY MIGRATION REQUIRED` (`features/notices/modals.mts:8-41`, `dashboard.mts:1002-1005`).
- **New:** One line that recommends `kitia migrate --dry-run` (`packages/react-ui/src/dashboard/index.js`, `migrationNotice`).
- **Suggested fix:** Render a terminal modal. Code comparison only: version 1 is current in both products, so no older valid lock exists to trigger it.

### A69: Guide texts differ in all three steps

- **Surface:** Getting started
- **Severity:** medium
- **Legacy:** Texts in `features/notices/modals.mts:43-78`.
- **New:** Shorter, different descriptions and different key lists (`packages/react-ui/src/onboarding/index.js:3-19`).
- **Suggested fix:** Pass the legacy texts for the terminal, for example from `dashboard/guide.js`, so that the Web UI keeps its own.

Legacy (`guide-1@160x50`):

```text
  ┌─ 1/3 · CATALOG ──────────────────────────────────────────────────────┐
──│ Your installed resources live here. Choose User or Project to switch │
  │ scope; the list shows each resource, kind, and status. Move the      │
──│ selection to inspect its details.                                    │
  │                                                                      │
  │ I Catalog · M Marketplace · A Add · G Manage Catalog · ↑ / ↓ move ·  │
  │ F filter · D details                                                 │
  │                                                                      │
  └──────────────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────────────┐
  │ SHORTCUTS                                                            │
  │ ──────────────────────────────────────────────────────────────────── │
  │ Navigation                                                           │
  │ ENTER / SPACE / → NEXT · ← BACK · ESC FINISH                         │
  └──────────────────────────────────────────────────────────────────────┘
```

New (`guide-1@160x50`):

```text
──┌─ 1/3 · CATALOG ──────────────────────────────────────────────────────┐
──│ Inspect project and user installations, preview local files, and     │
h)│ review updates or removals.                                          │
──│                                                                      │
  │ 1 User / 2 Project · ↑↓ select · A Add · G Manage Catalog            │
──│                                                                      │
  │ ┌──────────────────────────────────────────────────────────────────┐ │
  │ │ SHORTCUTS                                                        │ │
  │ │ ← back · → next · Esc close                                      │ │
  │ │ Next                                                             │ │
  │ └──────────────────────────────────────────────────────────────────┘ │
  │ Close guide (q)                                                      │
  └──────────────────────────────────────────────────────────────────────┘
```

Legacy (`guide-3@160x50`):

```text
se┌─ 3/3 · MANAGE CATALOG ───────────────────────────────────────────────┐
──│ Manage the GitHub catalogs that supply resources. Refreshing updates │
  │ the catalog index; it does not change installed resources.           │
──│                                                                      │
  │ I Catalog · M Marketplace · R refresh selected · Shift+R refresh all │
──│                                                                      │
  └──────────────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────────────┐
  │ SHORTCUTS                                                            │
  │ ──────────────────────────────────────────────────────────────────── │
  │ Navigation                                                           │
  │ ENTER / SPACE / ← BACK · ESC FINISH                                  │
  └──────────────────────────────────────────────────────────────────────┘
```

New (`guide-3@160x50`):

```text
──┌─ 3/3 · MANAGE CATALOG ───────────────────────────────────────────────┐
  │ Add, import, or refresh GitHub catalogs. Refreshing an index does    │
──│ not change installed files.                                          │
  │                                                                      │
  │ A add · P presets · I import · X export · Shift-R refresh all        │
  │                                                                      │
  │ ┌──────────────────────────────────────────────────────────────────┐ │
  │ │ SHORTCUTS                                                        │ │
  │ │ ← back · → next · Esc close                                      │ │
  │ │ Back Finish guide                                                │ │
  │ └──────────────────────────────────────────────────────────────────┘ │
  │ Close guide (q)                                                      │
  └──────────────────────────────────────────────────────────────────────┘
```

### A70: Guide accent is cyan and the page is not highlighted

- **Surface:** Getting started
- **Severity:** low
- **Legacy:** Yellow accent; the workspace border turns yellow during a step.
- **New:** Cyan dialog; the page is unchanged (`dashboard/guide.js`).
- **Suggested fix:** Use the warning accent and the `tourStep` border.

### A71: Guide has extra buttons and its keys are inside the dialog

- **Surface:** Getting started
- **Severity:** low
- **Legacy:** Keys only: `ENTER / SPACE / → NEXT · ← BACK · ESC FINISH`.
- **New:** A nested box with `Next`, `Back`, `Finish guide`, plus `Close guide (q)`. Enter and Space are not listed.
- **Suggested fix:** Use the legacy panel.

### A72: Closing the guide opened from Add returns to Add

- **Surface:** Getting started
- **Severity:** medium
- **Legacy:** Returns to Inventory (`dashboard.mts:1015-1018`, `1026-1028`).
- **New:** Returns to the previous page, with its selection (`packages/react-ui/src/dashboard/index.js`, `guidePage`).
- **Suggested fix:** The new behaviour is arguably better. Restore the legacy one for strict parity, or accept it explicitly.

### A73: Update notice has another title and less information

- **Surface:** New version
- **Severity:** medium
- **Legacy:** Green, 76 columns, `NEW VERSION AVAILABLE`; Installed and Available versions and the changelog URL (`features/notices/modals.mts:80-117`).
- **New:** Cyan, 64 columns, `Kitia update available`; one sentence, no installed version, no changelog link (`packages/react-ui/src/dashboard/index.js`, `versionDialog`).
- **Suggested fix:** Render the legacy content in a terminal dialog.

Legacy (`version@160x50`):

```text
┌─ NEW VERSION AVAILABLE ──────────────────────────────────────────────────┐
│ A newer version of Kitia is available.                                   │──
│                                                                          │s│
│ Installed: 5.3.3                                                         │─┼
│ Available: 6.1.0                                                         │ │
│                                                                          │ │
│ Changelog for this version:                                              │ │
│ https://github.com/grasdouble/Kitia/blob/main/app/CHANGELOG.md#610       │ │
│                                                                          │ │
│ If self-update is unavailable, use your original installer or rerun npx  │ │
│ or pnpm dlx with @grasdouble/kitia@latest.                               │ │
└──────────────────────────────────────────────────────────────────────────┘ │
                                                                             │
┌──────────────────────────────────────────────────────────────────────────┐ │
│ SHORTCUTS                                                                │ │
│ ──────────────────────────────────────────────────────────────────────── │ │
│ Actions                                                                  │ │
│ ENTER / ESC CLOSE                                                        │ │
└──────────────────────────────────────────────────────────────────────────┘──
```

New (`version@160x50`):

```text
───╯  ┌─ Kitia update available ─────────────────────────────────────┐
      │ Kitia 6.1.0 is available.                                    │
──────│ Update with your original installer. For one-off runs, use   │────────
      │ npx --yes @grasdouble/kitia@latest or pnpm dlx               │sults │
      │ @grasdouble/kitia@latest.                                    │      │
      │ Later (q)                                                    │      │
      └──────────────────────────────────────────────────────────────┘      │
```

### A74: Self-update offer has no focusable Later/Update buttons or check step

- **Surface:** New version with a known package manager
- **Severity:** medium
- **Legacy:** `Checking the global installation…` with the cat, then Later/Update with ←/→ and `U` (`features/notices/modals.mts:80-117`).
- **New:** A text action in the same dialog. Compared by code only.
- **Suggested fix:** Port the steps with the loading modal and the boxed buttons.

## 5. Add screen

### A75: INSTALLED shows yes/no instead of the scope

- **Surface:** Results
- **Severity:** medium
- **Legacy:** `user`, `project`, `both`, `no` (`screens/catalog.mts:157-172`).
- **New:** `yes` or `no` (`catalogs/index.js:198`).
- **Suggested fix:** Return the scope label from `installedInScopes`.

Legacy (`add-01-start@160x50`):

```text
                     KIND          CATALOG     INSTALLED   │
w-columns            skill         Fixture     no          │
                     skill         Fixture     no          │
                     skill         Fixture     user        │
```

New (`add-01-start@160x50`):

```text
IND                CATALOG                      INSTALLED │
kill               Fixture                      no        │
kill               Fixture                      no        │
kill               Fixture                      yes       │
kill               Fixture                      no        │
```

### A76: INSTALLED does not count plugin clients

- **Surface:** Results, plugins
- **Severity:** medium
- **Legacy:** `0/3`, or `0/3 ?` when a client cannot be read.
- **New:** `no`.
- **Suggested fix:** Port the client count.

### A77: Rows are not coloured by kind

- **Surface:** Results
- **Severity:** medium
- **Legacy:** skill yellow, agent cyan, instruction green, plugin magenta.
- **New:** White. Inventory does colour them in both products.
- **Suggested fix:** Pass the kind colour in `catalogs/index.js`.

Styles, written `«foreground/background/attributes»` (`B` bold, `D` dim, `I` inverse):

```text
legacy  «yellow//»accessibility-audit
new     «//»accessibility-audit
```

### A78: Search covers only name, kind and catalog

- **Surface:** Search
- **Severity:** high
- **Legacy:** Every word is searched in catalog, kind, id, description, licence, category, owner, tags, status, use-when, example, expected output, repository and path (`app/src/core/resources/catalog-view.ts:12-50`, `search.ts:5-9`).
- **New:** The whole text must be a substring of `name · kind · catalog` (`packages/react-ui/src/catalogs/index.js:3-14`, `145-158`). Searching for `merged`, a word of the code-review description, finds nothing. Inventory search does find it.
- **Suggested fix:** Share one matching function between Inventory and Add.

Legacy (`x-search-description@160x50`):

```text
 › Search                                                                                   Kind           Catalog           License           Sort by
 ╭────────────────────────────────────────────────────────────────────────────────────────╮ ╭────────────╮ ╭───────────────╮ ╭───────────────╮ ╭──────────────╮
 │ merged▏                                                                                │ │ All kinds▾ │ │ All catalogs▾ │ │ All licenses▾ │ │ Default      │
 ╰────────────────────────────────────────────────────────────────────────────────────────╯ ╰────────────╯ ╰───────────────╯ ╰───────────────╯ ╰──────────────╯
 ╭─────────────────╮
 │ Back to Catalog │
 ╰─────────────────╯

 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │ADD FROM CATALOG                                                                                            1 results│ DETAILS                              │
 │─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼ ─────────────────────────────────────│
 │   RESOURCE                                                      KIND              CATALOG            INSTALLED      │ skill                                │
 │›  code-review                                                   skill             Fixture            user           │                                      │
 │                                                                                                                     │ code-review                          │
 │                                                                                                                     │                                      │
```

New (`x-search-description@160x50`):

```text
› Search                                   Kind                 Catalog              License              Tag                  Status               Sort by
╭────────────────────────────────────────╮ ╭──────────────────╮ ╭──────────────────╮ ╭──────────────────╮ ╭──────────────────╮ ╭──────────────────╮ ╭──────────╮
│ merged                                 │ │ All kinds ▾      │ │ All catalogs ▾   │ │ All licenses ▾   │ │ All tags ▾       │ │ All statuses ▾   │ │ Default  │
╰────────────────────────────────────────╯ ╰──────────────────╯ ╰──────────────────╯ ╰──────────────────╯ ╰──────────────────╯ ╰──────────────────╯ ╰──────────╯

╭─────────────────╮
│ Back to Catalog │
╰─────────────────╯

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ADD FROM CATALOG                                                                                                                                   0 results │
│   RESOURCE                                                                       KIND                        CATALOG                               INSTALLED │
│                                                                                                                                                              │
│                                                                                                                                                              │
```

### A79: Search results are not sorted by relevance

- **Surface:** Search
- **Severity:** medium
- **Legacy:** Exact name, prefix, tag and description scores (`app/src/core/resources/search.ts:12-49`).
- **New:** The default order is kept. Several words also have to be adjacent.
- **Suggested fix:** Port `searchRelevance` and the per-word matching.

### A80: Search field shows no editing state

- **Surface:** Search
- **Severity:** medium
- **Legacy:** `▏` cursor, cyan border, `› Search`; the placeholder disappears.
- **New:** No cursor; the border is not highlighted and the placeholder stays until the first character. Inventory has the cursor.
- **Suggested fix:** Reuse the Inventory search field in `catalogs/index.js`.

Legacy (`add-05-search-empty@160x50`):

```text
 › Search
 ╭──────────────────────────────────────────────────────────
 │ ▏
 ╰──────────────────────────────────────────────────────────
```

New (`add-05-search-empty@160x50`):

```text
› Search                                   Kind
╭────────────────────────────────────────╮ ╭────────────────
│ Search resources…                      │ │ All kinds ▾
╰────────────────────────────────────────╯ ╰────────────────
```

### A81: Empty result: no message and no details pane

- **Surface:** Results
- **Severity:** medium
- **Legacy:** `No matching catalog resources.` in the list and in the details.
- **New:** An empty list. The details pane disappears and the list takes the full width.
- **Suggested fix:** Render the empty text and keep the pane in `catalogs/index.js`.

Legacy (`add-08-search-nomatch@160x50`):

```text
 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │ADD FROM CATALOG                                                                                            0 results│ DETAILS                              │
 │─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼ ─────────────────────────────────────│
 │   RESOURCE                                                      KIND              CATALOG            INSTALLED      │ No matching catalog resources.       │
 │No matching catalog resources.                                                                                       │                                      │
 │                                                                                                                     │                                      │
 │                                                                                                                     │                                      │
 │                                                                                                                     │                                      │
 │                                                                                                                     │                                      │
```

New (`add-08-search-nomatch@160x50`):

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ADD FROM CATALOG                                                                                                                                   0 results │
│   RESOURCE                                                                       KIND                        CATALOG                               INSTALLED │
│                                                                                                                                                              │
│                                                                                                                                                              │
│                                                                                                                                                              │
│                                                                                                                                                              │
│                                                                                                                                                              │
│                                                                                                                                                              │
```

### A82: `D` does not hide the details

- **Surface:** Add
- **Severity:** medium
- **Legacy:** `D` toggles the pane, as in Inventory.
- **New:** Nothing happens.
- **Suggested fix:** Bind the key and add `D details` to the shortcuts.

Legacy (`add-10-key-d@160x50`):

```text



────────────────────────────────────────────────────────────────────┐
                                                          45 results│
────────────────────────────────────────────────────────────────────│
```

New (`add-10-key-d@160x50`):

```text
─────────────────────────────────────────────────────────────────────┐
                 45 results │ DETAILS                                │
                  INSTALLED │ skill                                  │
                  no        │ A-VERY-LONG-SKILL-IDENTIFIER-THAT-DOES │
                  no        │ -NOT-FIT-IN-NARROW-COLUMNS             │
                  yes       │ Helps with a very long skill           │
```

### A83: Digit keys select rows

- **Surface:** Add
- **Severity:** low
- **Legacy:** Digits do nothing.
- **New:** `3` selects the third row (`packages/react-ui/src/catalogs/index.js:59-63`). Not documented.
- **Suggested fix:** Do not pass digits to the list in the terminal.

### A84: Search and Sort are not Tab stops

- **Surface:** Focus
- **Severity:** low
- **Legacy:** tabs, back, search, kind, catalog, license, sort, actions, list.
- **New:** The cycle starts at Kind and skips Search and Sort.
- **Suggested fix:** Add both controls to the focus order.

### A85: Blank row above “Back to Catalog”

- **Surface:** Toolbar
- **Severity:** low
- **Legacy:** The button follows the filters.
- **New:** One extra blank row, so the list loses a row.
- **Suggested fix:** Remove the margin.

Legacy (`add-01-start@160x50`):

```text
 ╰──────────────────────────────────────────────────────────
 ╭─────────────────╮
 │ Back to Catalog │
 ╰─────────────────╯

 ┌──────────────────────────────────────────────────────────
```

New (`add-01-start@160x50`):

```text
╰────────────────────────────────────────╯ ╰────────────────

╭─────────────────╮
│ Back to Catalog │
╰─────────────────╯

┌───────────────────────────────────────────────────────────
```

### A86: Resource name is uppercase and cyan

- **Surface:** Details
- **Severity:** low
- **Legacy:** Bold, original case, truncated to one line.
- **New:** Uppercase, bold cyan and wrapped (`dashboard/chrome.js:101-103`). The displayed name is no longer the identifier.
- **Suggested fix:** Render the raw id in bold.

Legacy (`add-01-start@160x50`):

```text
   │ skill                                │
   │                                      │
   │ a-very-long-skill-identifier-that-...│
   │                                      │
   │ Helps with a very long skill         │
   │ identifier that does not fit in      │
   │ narrow columns. Checks the change for│
   │ correctness, naming, security and    │
   │ ╭──────────────────╮                 │
   │ │ Install resource │                 │
   │ ╰──────────────────╯                 │
   │ ╭─────────────────╮                  │
   │ │ Preview / audit │                  │
   │ ╰─────────────────╯                  │
   │ ╭───────────╮                        │
   │ │ Revisions │                        │
   │ ╰───────────╯                        │
```

New (`add-01-start@160x50`):

```text
D │ skill                                  │
  │ A-VERY-LONG-SKILL-IDENTIFIER-THAT-DOES │
  │ -NOT-FIT-IN-NARROW-COLUMNS             │
  │ Helps with a very long skill           │
  │ identifier that does not fit in narrow │
  │  columns. Checks the change for        │
  │ correctness, naming, security and      │
  │ missing tests, and reports what it     │
  │ found with file and line references.   │
  │ CATALOG                                │
  │ Fixture                                │
  │ LICENSE                                │
  │ MIT                                    │
  │                                        │
  │ Install resource  Preview / audit (p)  │
  │ Revisions (v)                          │
  │                                        │
```

### A87: Field labels, spacing and colours differ

- **Surface:** Details
- **Severity:** low
- **Legacy:** White bold labels, a blank row between fields, gray description, kind in its colour.
- **New:** Cyan labels, no blank rows, white description, plain kind.
- **Suggested fix:** Reuse the Inventory details renderer for `browseDetails`.

### A88: INSTALLED IN, PINNED SOURCE and MESSAGE are missing

- **Surface:** Details
- **Severity:** medium
- **Legacy:** INSTALLED IN with the scopes, PINNED SOURCE with repository, path and commit, MESSAGE with the last result.
- **New:** Only CATALOG and LICENSE (`packages/react-ui/src/dashboard/index.js`, `browseMetadata`). At 220x60 half of the pane is empty.
- **Suggested fix:** Add the fields.

Legacy (`add-02-down@220x60`):

```text
│ skill                                              │
│                                                    │
│ accessibility-audit                                │
│                                                    │
│ Helps with accessibility audit. Checks the change  │
│ for correctness, naming, security and missing      │
│ tests, and reports what it found with file and line│
│ references.                                        │
│                                                    │
│ CATALOG                                            │
│ Fixture                                            │
│                                                    │
│ LICENSE                                            │
│ Apache-2.0                                         │
│                                                    │
│ INSTALLED IN                                       │
│ none                                               │
│                                                    │
│ PINNED SOURCE                                      │
│ fixture/team-tools/skills/                         │
│ accessibility-audit@471fe3fa8ab5edabbdcc2898d9cdae1│
│ ╭──────────────────╮ ╭─────────────────╮           │
│ │ Install resource │ │ Preview / audit │           │
│ ╰──────────────────╯ ╰─────────────────╯           │
│ ╭───────────╮                                      │
│ │ Revisions │                                      │
│ ╰───────────╯                                      │
─────────────────────────────────────────────────────┘
```

New (`add-02-down@220x60`):

```text
skill                                                 │
ACCESSIBILITY-AUDIT                                   │
Helps with accessibility audit. Checks the change for │
 correctness, naming, security and missing tests, and │
 reports what it found with file and line references. │
CATALOG                                               │
Fixture                                               │
LICENSE                                               │
Apache-2.0                                            │
                                                      │
╭──────────────────╮  ╭─────────────────────╮         │
│ Install resource │  │ Preview / audit (p) │         │
╰──────────────────╯  ╰─────────────────────╯         │
╭───────────────╮                                     │
│ Revisions (v) │                                     │
╰───────────────╯                                     │
                                                      │
                                                      │
                                                      │
                                                      │
                                                      │
                                                      │
                                                      │
                                                      │
                                                      │
                                                      │
                                                      │
                                                      │
```

### A89: Plugin details lack the state of each client

- **Surface:** Details, plugins
- **Severity:** medium
- **Legacy:** The state for Claude Code, GitHub Copilot CLI and Oh My Pi, for example “Native marketplace points to a different source” or “Not installed”.
- **New:** `CATALOG` and `LICENSE Not reported`; no client state, and no hint that the native marketplace conflicts.
- **Suggested fix:** Add a plugin branch to `browseDetails`.

Legacy (`add-04-plugin@160x50`):

```text
 45 results│ DETAILS                     PgUp/PgDn│
───────────┼ ─────────────────────────────────────│
NSTALLED   │ plugin                               │
roject     │                                      │
o          │ team-flow                            │
o          │                                      │
o          │ Claude Code                          │
o          │ Native marketplace points to a       │
ser        │ different source                     │
roject     │ GitHub Copilot CLI                   │
o          │ Not installed                        │
o          │ Oh My Pi                             │
o          │ Not installed                        │
roject     │ ╭─────────────────╮ ╭───────────╮    │
o          │ │ Preview / audit │ │ Revisions │    │
o          │ ╰─────────────────╯ ╰───────────╯    │
o          │ ╭────────────────╮                   │
/3 ?       │ │ Install plugin │                   │
/3         │ ╰────────────────╯                   │
──────────────────────────────────────────────────┘
```

New (`add-04-plugin@160x50`):

```text
5 results │ DETAILS                                │
INSTALLED │ plugin                                 │
no        │ TEAM-FLOW                              │
no        │ CATALOG                                │
yes       │ Fixture                                │
no        │ LICENSE                                │
no        │ Not reported                           │
no        │                                        │
no        │ Install resource  Preview / audit (p)  │
yes       │ Revisions (v)                          │
yes       │                                        │
no        │                                        │
no        │                                        │
no        │                                        │
yes       │                                        │
no        │                                        │
no        │                                        │
no        │                                        │
no        │                                        │
no        │                                        │
```

### A90: Plugin action is called “Install resource”

- **Surface:** Details, plugins
- **Severity:** low
- **Legacy:** `Install plugin`.
- **New:** `Install resource`.
- **Suggested fix:** Choose the label from the kind (same capture).

### A91: A licence filter also changes which plugins are listed

- **Surface:** Filters
- **Severity:** low
- **Legacy:** A licence filter hides all plugins.
- **New:** Plugins follow the new filter rules (`matchesOfferGroup`).
- **Suggested fix:** Apply the legacy rule (`dashboard.mts:292`). Code comparison only.

## 6. Install options and review dialogs

### A92: Header, description and licence are missing

- **Surface:** INSTALL OPTIONS
- **Severity:** medium
- **Legacy:** `FIXTURE / skill:commit-helper`, a two-line description and `License: MIT` (`features/resources/modals.mts:38-209`).
- **New:** `commit-helper · skill` (`packages/react-ui/src/dashboard/operations.js:19-62`). A user cannot see which catalog a resource with the same name comes from.
- **Suggested fix:** Render the three blocks.

Legacy (`iskill-01-options@160x50`):

```text
  ┌─ INSTALL OPTIONS ────────────────────────────────────────────┐ c
──│ FIXTURE / skill:commit-helper                                │──
  │ Helps with commit helper. Checks the change for correctness, │
  │ naming, security and missing tests, and reports what...      │
  │ License: MIT                                                 │
  │ › Scope                                                      │
──│ [User] [Project]                                             │──
  │ Target: /tmp/kp/iskill-160x50/l/home                         │re
──│ Destinations                                                 │──
  │ ╭──────────────────────────────────────────────────────────╮ │D
  │ │ Standard▾                                                │ │
  │ ╰──────────────────────────────────────────────────────────╯ │
  │ Kitia audits the pinned source before every dashboard        │
  │ install; findings or incomplete coverage block it.           │
  │                                      ╭──────────╮ ╭────────╮ │
  │                                      │ VALIDATE │ │ CANCEL │ │
  │                                      ╰──────────╯ ╰────────╯ │
  │ ←/→ SWITCH SCOPE · TAB MOVE · ESC BACK                       │
  └──────────────────────────────────────────────────────────────┘
```

New (`iskill-01-options@160x50`):

```text
  ┌─ INSTALL OPTIONS ────────────────────────────────────────────┐
  │ commit-helper · skill                                        │
  │ Scope: user (←/→)                                            │
──│ Target: /tmp/kp/iskill-160x50/n/home                         │──
  │ Destinations                                                 │su
  │                                                              │AL
  │ standard  copilot  claude  mistral                           │
  │ Kitia audits the pinned source before installing. Findings   │
  │ or incomplete coverage block installation.                   │
  │ Review installation (i)                                      │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A93: Scope is text instead of a segmented choice

- **Surface:** INSTALL OPTIONS
- **Severity:** medium
- **Legacy:** `[User] [Project]`, clickable. ←/→ works at once.
- **New:** `Scope: user (←/→)`; it needs Tab first. A click focuses it, but does not change it (`mouse-2-scope`).
- **Suggested fix:** Render both options and focus them first.

### A94: Destinations are a line of raw identifiers

- **Surface:** INSTALL OPTIONS
- **Severity:** high
- **Legacy:** A select field with a pop-up list: `› ✓ Standard · ~/.agents/skills/`, `□ GitHub Copilot · ~/.copilot/skills/`, `Claude Code`, `Mistral Vibe`.
- **New:** `standard  copilot  claude  mistral`. The only sign of selection is a blue background. No names, paths or check marks; without colour the selection cannot be read.
- **Suggested fix:** Port the multi-select to a terminal component and pass it to `operations.js`.

Legacy (`imenu-1-destinations@160x50`):

```text
──│ › Destinations                                               │──
  │ ╭──────────────────────────────────────────────────────────╮ │D
  │ │ Standard▴                                                │ │
  │ ╰──────────────────────────────────────────────────────────╯ │
  │ ╭──────────────────────────────────────────────────────────╮ │
  │ │ › ✓ Standard · ~/.agents/skills/                         │ │
  │ │   □ GitHub Copilot · ~/.copilot/skills/                  │ │
  │ │   □ Claude Code · ~/.claude/skills/                      │ │
  │ │   □ Mistral Vibe · ~/.vibe/skills/                       │ │
  │ ╰──────────────────────────────────────────────────────────╯ │
```

New (`imenu-1-destinations@160x50`):

```text
  │ Scope: user (←/→)                                            │
──│ Target: /tmp/kp/imenu-160x50/n/home                          │──
  │ Destinations                                                 │su
  │                                                              │AL
  │ standard  copilot  claude  mistral                           │
  │ Kitia audits the pinned source before installing. Findings   │
  │ or incomplete coverage block installation.                   │
  │ Review installation (i)                                      │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A95: Copies that are already installed are not marked

- **Surface:** INSTALL OPTIONS
- **Severity:** medium
- **Legacy:** They are marked `[Installed]` and disabled; `Select at least one new destination.`; VALIDATE is hidden.
- **New:** All destinations look alike and the review can be started.
- **Suggested fix:** Pass installed destinations and disable them.

Legacy (`iinstalled-options@160x50`):

```text
──│ Destinations                                                 │──
  │ ╭──────────────────────────────────────────────────────────╮ │D
  │ │ 0 selected▾                                              │ │
  │ ╰──────────────────────────────────────────────────────────╯ │
  │ Select at least one new destination.                         │
  │ Kitia audits the pinned source before every dashboard        │
  │ install; findings or incomplete coverage block it.           │
  │                                                   ╭────────╮ │
  │                                                   │ CANCEL │ │
  │                                                   ╰────────╯ │
  │ ←/→ SWITCH SCOPE · TAB MOVE · ESC BACK                       │
  └──────────────────────────────────────────────────────────────┘
```

New (`iinstalled-options@160x50`):

```text
  ┌─ INSTALL OPTIONS ────────────────────────────────────────────┐
  │ api-design · skill                                           │
  │ Scope: user (←/→)                                            │
──│ Target: /tmp/kp/iinstalled-160x50/n/home                     │──
  │ Destinations                                                 │su
  │                                                              │AL
  │ standard  copilot  claude  mistral                           │
  │ Kitia audits the pinned source before installing. Findings   │
  │ or incomplete coverage block installation.                   │
  │ Review installation (i)                                      │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A96: Instruction scope text differs

- **Surface:** INSTALL OPTIONS, instruction
- **Severity:** low
- **Legacy:** `Scope: Project` and `Instructions are project-scoped.`
- **New:** `Scope: project (←/→)`, although it cannot change.
- **Suggested fix:** Use the legacy text when only one scope exists.

Legacy (`iinstr-options@160x50`):

```text
  │ License: not-declared                                        │
  │ Scope: Project                                               │
──│ Instructions are project-scoped.                             │──
  │ Target: /private/tmp/kp/iinstr-160x50/l/project              │re
──│ › Destinations                                               │──
```

New (`iinstr-options@160x50`):

```text
  │ commits · instruction                                        │
  │ Scope: project (←/→)                                         │
──│ Target: /private/tmp/kp/iinstr-160x50/n/project              │──
  │ Destinations                                                 │su
  │                                                              │AL
```

### A97: Audit text, blank row and hint line differ

- **Surface:** INSTALL OPTIONS
- **Severity:** low
- **Legacy:** “Kitia audits the pinned source before every dashboard install; findings or incomplete coverage block it.” and `←/→ SWITCH SCOPE · TAB MOVE · ESC BACK`.
- **New:** “Kitia audits the pinned source before installing. …”, a blank row under Destinations and no hint line.
- **Suggested fix:** Use the legacy strings.

### A98: Buttons are named “Review installation (i)” and “Cancel (q)”

- **Surface:** INSTALL OPTIONS
- **Severity:** low
- **Legacy:** `VALIDATE` and `CANCEL`.
- **New:** Text links.
- **Suggested fix:** Rename and box them.

### A99: Replacing an installed resource with a revision is not announced

- **Surface:** INSTALL OPTIONS from Revisions
- **Severity:** medium
- **Legacy:** `Selected revision will replace the installed resource in user scope.`, `Selected commit: … The catalog pin remains unchanged.` and `REPLACE`.
- **New:** The normal options dialog, without the commit or the replacement. The commit is shown only in the next step.
- **Suggested fix:** Pass the revision to the options dialog.

Legacy (`rev-05-options@160x50`):

```text
  ┌─ INSTALL OPTIONS ────────────────────────────────────────────┐ c
──│ FIXTURE / skill:code-review                                  │──
  │ Reviews a diff before it is merged. Checks the change for    │
  │ correctness, naming, security and missing tests, and repo... │
  │ License: MIT                                                 │
  │ › Scope                                                      │
──│ [User] [Project]                                             │──
  │ Target: /tmp/kp/rev-160x50/l/home                            │re
──│ Selected revision will replace the installed resource in     │──
  │ user scope.                                                  │D
  │ Selected commit: fb504134505119f0bfe4c154907b4cd3643ea800.   │
  │ The catalog pin remains unchanged.                           │
  │ Kitia audits the pinned source before every dashboard        │
  │ install; findings or incomplete coverage block it.           │
  │                                       ╭─────────╮ ╭────────╮ │
  │                                       │ REPLACE │ │ CANCEL │ │
  │                                       ╰─────────╯ ╰────────╯ │
  │ ←/→ SWITCH SCOPE · TAB MOVE · ESC BACK                       │
  └──────────────────────────────────────────────────────────────┘
```

New (`rev-05-options@160x50`):

```text
  ┌─ INSTALL OPTIONS ────────────────────────────────────────────┐
  │ code-review · skill                                          │
  │ Scope: user (←/→)                                            │
──│ Target: /tmp/kp/rev-160x50/n/home                            │──
  │ Destinations                                                 │su
  │                                                              │AL
  │ standard  copilot  claude  mistral                           │
  │ Kitia audits the pinned source before installing. Findings   │
  │ or incomplete coverage block installation.                   │
  │ Review installation (i)                                      │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A100: Unavailable scope is not explained

- **Surface:** INSTALL OPTIONS
- **Severity:** low
- **Legacy:** An error line under Scope.
- **New:** Not shown. Code comparison only.
- **Suggested fix:** Show the error.

### A101: One generic “REVIEW CHANGES” dialog replaces all confirmations

- **Surface:** Install, update, uninstall
- **Severity:** high
- **Legacy:** `CONFIRM INSTALL`, `CONFIRM UPDATE`, `CONFIRM UNINSTALL`, each with a question that names resource and scope, a bulleted path list and a safeguard text (`features/resources/modals.mts:211-431`).
- **New:** `REVIEW CHANGES` with `api-design · user`. Nothing says that the action is an uninstall: title, button and text are those of an installation (`packages/react-ui/src/dashboard/operations.js:64-184`).
- **Suggested fix:** Pass the action to the dialog, and render the legacy title, question, safeguard and button label.

Legacy (`ouninstall-1-confirm@160x50`):

```text
  ┌─ CONFIRM UNINSTALL ──────────────────────────────────────────┐
──│ Uninstall skill:api-design from user?                        │──
  │ Tracked paths:                                               │re
──│ • .agents/skills/api-design/SKILL.md                         │──
  │ • .claude/skills/api-design/SKILL.md                         │
  │ Kitia removes the entire managed skill folder and all of its │
  │ contents; locally modified tracked files still block         │
  │ uninstall.                                                   │
  │                                                              │
  │ ╭────────╮ ╭───────────╮                                     │
  │ │ CANCEL │ │ UNINSTALL │                                     │
  │ ╰────────╯ ╰───────────╯                                     │
  └──────────────────────────────────────────────────────────────┘
```

New (`ouninstall-1-confirm@160x50`):

```text
  ┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
  │ api-design · user                                            │
  │ Source: Fixture · skill:api-design · fixture/team-tools      │
  │ Revision: 471fe3fa8ab5edabbdcc2898d9cdae10358c3dcc           │
──│ Target: /tmp/kp/ouninstall-160x50/n/home                     │──
  │ .agents/skills/api-design/SKILL.md                           │su
  │ .claude/skills/api-design/SKILL.md                           │
  │ Apply reviewed changes (y)                                   │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

Legacy (`iapply-1-confirm@160x50`):

```text
  ┌─ CONFIRM INSTALL ────────────────────────────────────────────┐ c
──│ Install skill:commit-helper?                                 │──
  │ Selected paths (user):                                       │
  │ • .agents/skills/commit-helper/SKILL.md                      │
  │ Normal CLI safeguards apply; --force is not used.            │
  │                                                              │
──│ ╭────────╮ ╭─────────╮                                       │──
  │ │ CANCEL │ │ INSTALL │                                       │re
──│ ╰────────╯ ╰─────────╯                                       │──
  └──────────────────────────────────────────────────────────────┘D
```

New (`iapply-1-confirm@160x50`):

```text
  ┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
  │ commit-helper · user                                         │
──│ Source: Fixture · skill:commit-helper · fixture/team-tools   │──
  │ Revision: 471fe3fa8ab5edabbdcc2898d9cdae10358c3dcc           │su
  │ Target: /tmp/kp/iapply-160x50/n/home                         │AL
  │ .agents/skills/commit-helper/SKILL.md                        │
  │ Audit: complete                                              │
  │ Apply reviewed changes (y)                                   │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A102: Update dialog lacks its explanations

- **Surface:** CONFIRM UPDATE
- **Severity:** medium
- **Legacy:** “Updates to the latest upstream version and releases the install pin. Kitia checks local changes first.”, and another text for agents.
- **New:** No explanation; the files are listed without `•`.
- **Suggested fix:** Port `updateSafeguard`.

Legacy (`oupdate-1-confirm@160x50`):

```text
  ┌─ CONFIRM UPDATE ─────────────────────────────────────────────┐
──│ Update skill:code-review from user?                          │──
  │ Tracked paths:                                               │re
──│ • .agents/skills/code-review/SKILL.md                        │──
  │ Updates to the latest upstream version and releases the      │
  │ install pin. Kitia checks local changes first.               │
  │                                                              │
  │ ╭────────╮ ╭────────╮                                        │
  │ │ CANCEL │ │ UPDATE │                                        │
  │ ╰────────╯ ╰────────╯                                        │
  └──────────────────────────────────────────────────────────────┘
```

New (`oupdate-1-confirm@160x50`):

```text
) ┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
──│ code-review · user                                           │
  │ Source: Fixture · skill:code-review · fixture/team-tools     │
  │ Revision: 471fe3fa8ab5edabbdcc2898d9cdae10358c3dcc           │
  │ Target: /tmp/kp/oupdate-160x50/n/home                        │
  │ .agents/skills/code-review/SKILL.md                          │
──│ .agents/skills/code-review/references/checklist.md           │──
  │ .agents/skills/code-review/references/deep/notes.md          │su
  │ .agents/skills/code-review/scripts/run.js                    │
  │ .agents/skills/code-review/scripts/run.sh                    │
  │ Audit: complete                                              │
  │ Apply reviewed changes (y)                                   │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A103: Dialog stays open after success

- **Surface:** Install, update, uninstall, remove
- **Severity:** medium
- **Legacy:** It closes by itself, the inventory is refreshed and the result appears as MESSAGE in the details.
- **New:** The review stays with `Complete` and `Cancel (q)`, and must be closed by hand (`operations.js:84`).
- **Suggested fix:** Close on success in the terminal and show the message in the details.

Legacy (`iapply-4-done@160x50`):

```text
                                            │ │ All kinds▾ │ │ All c
────────────────────────────────────────────╯ ╰────────────╯ ╰──────




────────────────────────────────────────────────────────────────────
                                                                1 re
────────────────────────────────────────────────────────────────────
                     KIND              CATALOG            INSTALLED
                     skill             Fixture            user
```

New (`iapply-4-done@160x50`):

```text

  ┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
  │ commit-helper · user                                         │
──│ Source: Fixture · skill:commit-helper · fixture/team-tools   │──
  │ Revision: 471fe3fa8ab5edabbdcc2898d9cdae10358c3dcc           │su
  │ Target: /tmp/kp/iapply-160x50/n/home                         │AL
  │ .agents/skills/commit-helper/SKILL.md                        │
  │ Audit: complete                                              │
  │ Complete                                                     │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A104: Blocked audit gives no reason

- **Surface:** Install with audit findings
- **Severity:** high
- **Legacy:** Red `INSTALL FAILED` modal, 88 columns: “Kitia could not complete this action.”, `3 finding(s); installation blocked`, coverage and `WARNING path:line [code] message` for each finding.
- **New:** The normal review dialog with `code: path`: no line, no message, no sentence that the installation is blocked. `Apply reviewed changes (y)` is still displayed, but disabled. `auditRows` reads `reason`, not the message and line (`operations.js:64-72`).
- **Suggested fix:** Render line and message, and use an error dialog without an Apply action.

Legacy (`iaudit-blocked@160x50`):

```text
  ┌─ INSTALL FAILED ─────────────────────────────────────────────────────────────────────┐
──│ Kitia could not complete this action.                                                │
  │ Audit found 3 finding(s); installation blocked. Inspect the reported files and lines │
  │ before installing.                                                                   │
  │ AUDIT REPORT                                                                         │
  │ Audit coverage: 1/1 files analyzed; no files skipped.                                │
──│ WARNING skills/secret-scan/SKILL.md:10 [instruction-override] Attempts to override   │
  │ or disregard existing instructions.                                                  │
──│ WARNING skills/secret-scan/SKILL.md:10 [secret-collection] Reads or collects a       │
  │ common secret or credential file.                                                    │
  │ WARNING skills/secret-scan/SKILL.md:11 [privileged-download-execution] Downloads and │
  │ executes remote content in a shell.                                                  │
  └──────────────────────────────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────────────────────────────┐
  │ SHORTCUTS                                                                            │
  │ ──────────────────────────────────────────────────────────────────────────────────── │
  │ Actions                                                                              │
  │ ENTER / ESC CLOSE                                                                    │
  └──────────────────────────────────────────────────────────────────────────────────────┘
                                                                                     │ ╭──
```

New (`iaudit-blocked@160x50`):

```text
  ┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
  │ secret-scan · user                                           │
  │ Source: Fixture · skill:secret-scan · fixture/team-tools     │
──│ Revision: 471fe3fa8ab5edabbdcc2898d9cdae10358c3dcc           │──
  │ Target: /tmp/kp/iaudit-160x50/n/home                         │su
  │ .agents/skills/secret-scan/SKILL.md                          │AL
  │ Audit: complete                                              │
  │ instruction-override: skills/secret-scan/SKILL.md            │
  │ secret-collection: skills/secret-scan/SKILL.md               │
  │ privileged-download-execution: skills/secret-scan/SKILL.md   │
  │ Apply reviewed changes (y)                                   │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A105: Failures are plain text in the same dialog

- **Surface:** Install, preview, revisions
- **Severity:** medium
- **Legacy:** Red modals `INSTALL FAILED`, `PREVIEW FAILED`, `VERSIONS FAILED`, with paging and `CLOSE`.
- **New:** A message without its own title or colour.
- **Suggested fix:** Add an error dialog to the terminal primitives.

### A106: Local conflict dialog lost its warning

- **Surface:** Update or replace with local edits
- **Severity:** medium
- **Legacy:** `LOCAL CONFLICT`: the question, the reason, the files, “Forcing will overwrite the locally modified tracked files listed above.”, `NO / CANCEL` and `YES, RETRY WITH --FORCE`. One step.
- **New:** `REVIEW CHANGES` with “Installed file was modified:” and `Review local overwrite (y)`, then a second review with `Replace reviewed local changes (y)`.
- **Suggested fix:** Add the title, the consequence and the warning colour. The second review can stay, but needs acceptance.

Legacy (`conflict-1@160x50`):

```text
  ┌─ LOCAL CONFLICT ─────────────────────────────────────────────┐ c
──│ Conflict detected while updating skill:code-review (catalog  │──
  │ Fixture · scope user). Force update and retry?               │
  │ Refusing to overwrite locally modified Fixture catalog skill │
  │ files: .agents/skills/code-review/SKILL.md. Review them and  │
  │ pass --force.                                                │
──│ • .agents/skills/code-review/SKILL.md                        │──
  │ Forcing will overwrite the locally modified tracked files    │re
──│ listed above.                                                │──
  │                                                              │D
  │ ╭─────────────╮ ╭─────────────────────────╮                  │
  │ │ NO / CANCEL │ │ YES, RETRY WITH --FORCE │                  │
  │ ╰─────────────╯ ╰─────────────────────────╯                  │
  └──────────────────────────────────────────────────────────────┘
```

New (`conflict-1@160x50`):

```text
──┌─ REVIEW CHANGES ─────────────────────────────────────────────┐──
  │ Installed file was modified:                                 │su
  │ .agents/skills/code-review/SKILL.md                          │AL
  │ Review local overwrite (y)                                   │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

Second step in new (`conflict-2@160x50`):

```text
  ┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
  │ code-review · user                                           │
  │ Source: Fixture · skill:code-review · fixture/team-tools     │
  │ Selected revision: fb504134505119f0bfe4c154907b4cd3643ea800  │
──│ (catalog pin unchanged)                                      │──
  │ Target: /tmp/kp/conflict-160x50/n/home                       │su
  │ .agents/skills/code-review/SKILL.md                          │AL
  │ .agents/skills/code-review/references/checklist.md           │
  │ .agents/skills/code-review/references/deep/notes.md          │
  │ .agents/skills/code-review/scripts/run.js                    │
  │ .agents/skills/code-review/scripts/run.sh                    │
  │ Audit: complete                                              │
  │ Replace reviewed local changes (y)                           │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A107: “GH REQUESTS OVERWRITE” does not exist

- **Surface:** GitHub CLI asks to overwrite
- **Severity:** low
- **Legacy:** A separate confirmation (`features/resources/modals.mts:295`).
- **New:** No equivalent step; new does not update through `gh`.
- **Suggested fix:** Record as an implementation difference, or map it to the conflict dialog.

### A108: Removal of an unmanaged artifact has no explanation

- **Surface:** Remove, both steps
- **Severity:** medium
- **Legacy:** “Kitia will remove the entire detected skill folder and all of its contents.”, then “This artifact is not managed by a Kitia catalog. This action is irreversible; all data in its skill directory will be permanently lost.”
- **New:** The titles are the same, but the bodies contain only target and path.
- **Suggested fix:** Add `removalWarning` to both steps and use the error accent.

Legacy (`oremove-2-final@160x50`):

```text
  ┌─ CONFIRM PERMANENT REMOVAL ──────────────────────────────────┐
──│ Permanently remove unmanaged skill:my-local-skill?           │──
  │ This artifact is not managed by a Kitia catalog. This action │re
──│ is irreversible; all data in its skill directory will be     │──
  │ permanently lost.                                            │
  │                                                              │
  │ ╭────────╮ ╭────────────────────╮                            │
  │ │ CANCEL │ │ REMOVE PERMANENTLY │                            │
  │ ╰────────╯ ╰────────────────────╯                            │
  └──────────────────────────────────────────────────────────────┘
```

New (`oremove-2-final@160x50`):

```text
  ┌─ CONFIRM PERMANENT REMOVAL ──────────────────────────────────┐
  │ my-local-skill · user                                        │
──│ Target: /tmp/kp/oremove-160x50/n/home                        │──
  │ .agents/skills/my-local-skill                                │su
  │ Permanently remove (y)                                       │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A109: Removal buttons have other names

- **Surface:** Remove
- **Severity:** low
- **Legacy:** `REMOVE`, then `REMOVE PERMANENTLY`.
- **New:** `Continue to final confirmation (y)`, then `Permanently remove (y)` (`operations.js:75-76`).
- **Suggested fix:** Use the legacy labels.

### A110: Title changes to “Remove unmanaged artifact” at the end

- **Surface:** Remove, result
- **Severity:** low
- **Legacy:** The dialog closes.
- **New:** A third title in another style, with `Complete`.
- **Suggested fix:** Fixed by closing on success.

New (`oremove-3-result@160x50`):

```text
  ┌─ Remove unmanaged artifact ──────────────────────────────────┐
  │ my-local-skill · user                                        │
──│ Target: /tmp/kp/oremove-160x50/n/home                        │──
  │ .agents/skills/my-local-skill                                │su
  │ Complete                                                     │
  │ Cancel (q)                                                   │
  └──────────────────────────────────────────────────────────────┘
```

### A111: Selection moves to the first row after a removal

- **Surface:** Inventory after uninstall or remove
- **Severity:** low
- **Legacy:** The next resource is selected.
- **New:** The first row is selected.
- **Suggested fix:** Keep the index in `inventory/screen.js`.

Legacy (`ouninstall-3-after@160x50`):

```text
 │   RESOURCE
 │   my-agent
 │   my-local-skill
 │   planner
 │›  code-review
 │   release-notes
```

New (`ouninstall-3-after@160x50`):

```text
│   RESOURCE
│ › my-agent
│   my-local-skill
│   planner
│   code-review
│   release-notes
```

### A112: Update all asks for a review and stays open

- **Surface:** Update all
- **Severity:** medium
- **Legacy:** It starts at once, with progress. The result is a notice above the list (`features/resources/workflow.mts:40-68`).
- **New:** `REVIEW CHANGES` lists all files of all skills; then a result list that must be closed by hand.
- **Suggested fix:** A review is safer, but it is a change. Accept it explicitly, or restore the direct run with a notice.

Legacy (`obulk-1@160x50`):

```text
 ╭───────┬──────────╮ ╭────────────────╮
 │› User │  Project │ │ Hide unmanaged │
 ╰───────┴──────────╯ ╰────────────────╯

 user: No skill updates available.

 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 │INSTALLED RESOURCES                                                                                         6 re
 │────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 │   RESOURCE                                                             KIND              STATUS
 │›  my-agent                                                             agent             Unmanaged
```

New (`obulk-1@160x50`):

```text
╭───────────────────────╮  ╭────────────────────╮  ╭─────────╮  ╭────────────────────╮
│ Refresh inventory (r) │  │ Update all (2) (U) │  │ Add (a) │  │ Manage Catalog (g) │
╰───────────────────────╯  ╰────────────────────┌─ REVIEW CHANGES ─────────────────────────────────────────────┐
╭────────────────────╮  ╭────────────────────╮  │ 2 skill updates · user                                       │
│ › User     Project │  │ Hide unmanaged (h) │  │ Target: /tmp/kp/obulk-160x50/n/home                          │
╰────────────────────╯  ╰────────────────────╯  │ .agents/skills/code-review/SKILL.md                          │
                                                │ .agents/skills/code-review/references/checklist.md           │
┌───────────────────────────────────────────────│ .agents/skills/code-review/references/deep/notes.md          │──
│ INSTALLED RESOURCES                           │ .agents/skills/code-review/scripts/run.js                    │su
│   RESOURCE                                    │ .agents/skills/code-review/scripts/run.sh                    │
│ › my-agent                                    │ .agents/skills/release-notes/SKILL.md                        │
│   my-local-skill                              │ Apply reviewed changes (y)                                   │
│   planner                                     │ Cancel (q)                                                   │
│   api-design                                  └──────────────────────────────────────────────────────────────┘
```

### A113: Update all has no notice after it ends

- **Surface:** Update all
- **Severity:** medium
- **Legacy:** `user: No skill updates available.`, or the result, stays above the list.
- **New:** Nothing remains after the dialog closes.
- **Suggested fix:** Write the result to the inventory notice.

## 7. Plugin installation from Add

### A114: Plugin options are a numbered text menu

- **Surface:** Plugin INSTALL OPTIONS
- **Severity:** high
- **Legacy:** Titled dialog with a Client select, a Scope select, `Marketplace: team-market`, a note on the version, VALIDATE and CANCEL (`features/plugin-actions.mts:345-471`).
- **New:** An untitled box, `lint-pack · package targets`, with lines such as `1. [ ] Select claude` and `2. claude scope: user (cycle scope)` (`plugins/install.js`).
- **Suggested fix:** Rebuild the dialog in `plugins/install.js` with the shared select and buttons.

Legacy (`iplugin-1@160x50`):

```text
──┌─ INSTALL OPTIONS ────────────────────────────────────────────┐──
  │ FIXTURE / plugin:lint-pack                                   │
  │ › Client                                                     │
  │ ╭──────────────────────────────────────────────────────────╮ │
  │ │ Claude Code▾                                             │ │
──│ ╰──────────────────────────────────────────────────────────╯ │──
  │ Scope                                                        │re
──│ ╭──────────────────────────────────────────────────────────╮ │──
  │ │ User▾                                                    │ │D
  │ ╰──────────────────────────────────────────────────────────╯ │
  │ Marketplace: team-market                                     │
  │ The native client selects the installed version.             │
  │                                      ╭──────────╮ ╭────────╮ │
  │                                      │ VALIDATE │ │ CANCEL │ │
  │                                      ╰──────────╯ ╰────────╯ │
  │ TAB MOVE · ENTER / SPACE ACTIVATE · ESC BACK                 │
  └──────────────────────────────────────────────────────────────┘
```

New (`iplugin-1@160x50`):

```text

  ┌──────────────────────────────────────────────────────────────┐
  │ lint-pack · package targets                                  │
  │ lint-pack · Claude                                           │
  │ 1. [ ] Select claude                                         │
──│ 2. Inspect claude                                            │──
  │ lint-pack · Copilot                                          │su
  │ 3. [ ] Select copilot                                        │AL
  │ 4. Inspect copilot                                           │
  │ lint-pack · Oh My Pi                                         │
  │ 5. [ ] Select omp                                            │
  │ 6. Inspect omp                                               │
  │ 7. Install selected targets (unavailable)                    │
  │ Back                                                         │
  └──────────────────────────────────────────────────────────────┘
```

### A115: Tab does not show a focused control

- **Surface:** Plugin options
- **Severity:** medium
- **Legacy:** Tab moves `›` through Client, Scope and the buttons.
- **New:** No visible change; the options are reached only by number.
- **Suggested fix:** Fixed by using the shared controls.

### A116: Raw client names

- **Surface:** Plugin options
- **Severity:** medium
- **Legacy:** `Claude Code · team-market`, `GitHub Copilot CLI · team-market`, `Oh My Pi · team-market`.
- **New:** `claude`, `copilot` and `omp`, with the headings `Claude`, `Copilot` and `Oh My Pi`. The marketplace is not shown.
- **Suggested fix:** Use display names and the marketplace.

### A117: Confirmation hides provenance and risk

- **Surface:** Plugin CONFIRM INSTALL
- **Severity:** high
- **Legacy:** Provenance, client, scope, components, “Review only; not a security audit. Plugins can run code with your permissions.”, catalog, CANCEL and INSTALL.
- **New:** `install lint-pack claude:user / Press Y or Enter to approve; N or Esc to cancel.` in a box above the menu (`plugins/native.js:225-366`).
- **Suggested fix:** Render the legacy dialog. The warning that a plugin runs code must not be lost.

Legacy (`papprove-1@160x50`):

```text
  ┌─ CONFIRM INSTALL ────────────────────────────────────────────┐ c
──│ install: lint-pack@team-market                               │──
  │ Provenance: fixture/team-tools                               │
  │ Client: Claude Code                                          │
  │ Scope: user                                                  │
  │ Components: Unknown                                          │
──│ Review only; not a security audit. Plugins can run code with │──
  │ your permissions.                                            │re
──│ Catalog: Fixture (https://github.com/fixture/team-tools).    │──
  │ The native client selects the package version.               │D
  │                                       ╭────────╮ ╭─────────╮ │
  │                                       │ CANCEL │ │ INSTALL │ │
  │                                       ╰────────╯ ╰─────────╯ │
  └──────────────────────────────────────────────────────────────┘
```

New (`iplugin-4-confirm@160x50`):

```text
ll┌──────────────────────────────────────────────────────────────┐ta
──│ ╭──────────────────────────────────────────────────────────╮ │──
  │ │ Confirm native plugin action                             │ │
  │ │ install lint-pack claude:user                            │ │
  │ │ Press Y or Enter to approve; N or Esc to cancel.         │ │
  │ ╰──────────────────────────────────────────────────────────╯ │
  │ lint-pack · package targets                                  │
──│ lint-pack · Claude                                           │──
  │ 1. [x] Select claude                                         │su
  │ 2. claude scope: user (cycle scope)                          │AL
  │ 3. Inspect claude                                            │
  │ lint-pack · Copilot                                          │
  │ 4. [ ] Select copilot                                        │
  │ 5. Inspect copilot                                           │
  │ lint-pack · Oh My Pi                                         │
  │ 6. [ ] Select omp                                            │
  │ 7. Inspect omp                                               │
  │ 8. Install selected targets                                  │
  │ Back                                                         │
  └──────────────────────────────────────────────────────────────┘
```

### A118: Marketplace registration is not explained before it happens

- **Surface:** CONFIRM MARKETPLACE REGISTRATION
- **Severity:** high
- **Legacy:** A dialog with source, provenance, client, scope and “Installation requires a separate confirmation.”; then CONFIRM INSTALL.
- **New:** The same generic line as for an installation.
- **Suggested fix:** Add the registration step to `plugins/native.js`.

Legacy (`pregister-1@160x50`):

```text
  ┌─ CONFIRM MARKETPLACE REGISTRATION ───────────────────────────┐ c
──│ marketplace-add: https://github.com/fixture/team-tools       │──
  │ Provenance: https://github.com/fixture/team-tools            │
  │ Client: Claude Code                                          │
  │ Scope: user                                                  │
  │ Register team-market for lint-pack@team-market from Fixture. │
──│ Installation requires a separate confirmation.               │──
  │                                      ╭────────╮ ╭──────────╮ │re
──│                                      │ CANCEL │ │ REGISTER │ │──
  │                                      ╰────────╯ ╰──────────╯ │D
  └──────────────────────────────────────────────────────────────┘
```

### A119: Approval of a third-party command needs a typed SHA-256

- **Surface:** NATIVE APPROVAL REQUIRED
- **Severity:** high
- **Legacy:** The dialog shows the exact command, with CANCEL and APPROVE.
- **New:** The user must type all 64 characters of the digest. A wrong digest gives only `Cancelled` (`plugins/native.js:315`, `453-589`).
- **Suggested fix:** Show the exact command and one Approve button; pass the digest in code.

Legacy (`papprove-2@160x50`):

```text
──┌─ NATIVE APPROVAL REQUIRED ───────────────────────────────────┐──
  │ This plugin runs a command.                                  │
  │ Claude requests approval for this exact command:             │
  │ sh -c "npm install -g something && echo done"                │
  │                                       ╭────────╮ ╭─────────╮ │
──│                                       │ CANCEL │ │ APPROVE │ │──
  │                                       ╰────────╯ ╰─────────╯ │re
──└──────────────────────────────────────────────────────────────┘──
                                                                  D
  ┌──────────────────────────────────────────────────────────────┐
  │ SHORTCUTS                                                    │
  │ ──────────────────────────────────────────────────────────── │
  │ Actions                                                      │
  │ ENTER CONFIRM · Y/N SHORTCUTS                                │
  │ Navigation                                                   │
  │ ←/→ CHOOSE                                                   │
  └──────────────────────────────────────────────────────────────┘
```

New (`papprove-2@160x50`):

```text
──┌──────────────────────────────────────────────────────────────┐──
ll│ ╭──────────────────────────────────────────────────────────╮ │ta
──│ │ Approve exact native command                             │ │──
  │ │ install lint-pack@team-market user                       │ │
  │ │ sh -c "npm install -g something && echo done"            │ │
  │ │ Type this exact SHA-256 digest and press Enter: bbbbbbbb │ │
  │ │ bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb │ │
  │ ╰──────────────────────────────────────────────────────────╯ │
──│ lint-pack · package targets                                  │──
  │ lint-pack · Claude                                           │su
  │ 1. [x] Select claude                                         │AL
  │ 2. claude scope: user (cycle scope)                          │
  │ 3. Inspect claude                                            │
  │ lint-pack · Copilot                                          │
  │ 4. [ ] Select copilot                                        │
  │ 5. Inspect copilot                                           │
  │ lint-pack · Oh My Pi                                         │
  │ 6. [ ] Select omp                                            │
  │ 7. Inspect omp                                               │
  │ 8. Install selected targets                                  │
  │ Back                                                         │
  └──────────────────────────────────────────────────────────────┘
```

### A120: Result is an inline line

- **Surface:** PLUGIN INSTALLED / PLUGIN INSTALL FAILED
- **Severity:** medium
- **Legacy:** A modal with the client output and CLOSE (`features/plugin-actions.mts:138`, `209-210`).
- **New:** `claude user: Complete`, or the message, at the end of the menu (`installations/index.js:19`). Long menus push it out of view.
- **Suggested fix:** Use result dialogs with success and error accents.

Legacy (`papprove-3@160x50`):

```text
  ┌─ PLUGIN INSTALLED ───────────────────────────────────────────┐
  │ done                                                         │
  │                                                    ╭───────╮ │
──│                                                    │ CLOSE │ │──
  │                                                    ╰───────╯ │re
──└──────────────────────────────────────────────────────────────┘──
                                                                  D
  ┌──────────────────────────────────────────────────────────────┐
  │ SHORTCUTS                                                    │
  │ ──────────────────────────────────────────────────────────── │
  │ Actions                                                      │
  │ ENTER / ESC CLOSE                                            │
  └──────────────────────────────────────────────────────────────┘
```

New (`papprove-3@160x50`):

```text
  ┌──────────────────────────────────────────────────────────────┐
  │ lint-pack · package targets                                  │
  │ lint-pack · Claude                                           │
  │ 1. [x] Select claude                                         │
  │ 2. claude scope: user (cycle scope)                          │
──│ 3. Inspect claude                                            │──
  │ lint-pack · Copilot                                          │su
  │ 4. [ ] Select copilot                                        │AL
  │ 5. Inspect copilot                                           │
  │ lint-pack · Oh My Pi                                         │
  │ 6. [ ] Select omp                                            │
  │ 7. Inspect omp                                               │
  │ 8. Install selected targets                                  │
  │ Claude Code · user: Cancelled                                │
  │ Back                                                         │
  └──────────────────────────────────────────────────────────────┘
```

### A121: CONFIRM PROJECT ACTIVATION is missing

- **Surface:** Plugin, project scope
- **Severity:** medium
- **Legacy:** A separate confirmation (`features/plugin-actions.mts:345-471`).
- **New:** No own dialog. Code comparison only.
- **Suggested fix:** Add the step.

## 8. Preview / audit

### A122: Most of a long file cannot be read

- **Surface:** SOURCE pane
- **Severity:** high
- **Legacy:** Pages show every wrapped line (`components/source-pane.mts`).
- **New:** Only 15 wrapped lines are rendered (`lines.slice(0, 15)`, `source-inspection/index.js:171`), but a page advances by `rows − 18` source lines. In SKILL.md page 1 stops inside line 3 and page 2 starts at line 33: lines 4 to 32 can never be displayed. An audit of the source is not possible.
- **Suggested fix:** Page over wrapped lines with the real pane height, in `source-inspection/index.js`.

Legacy (`skillmd-1@160x50`):

```text
┌───────────────────────────────────────────────────────────────────────────────
│ › SOURCE · PAGE 1/6
│ FILE SKILL.md · PART 1/6
│ ──────────────────────────────────────────────────────────────────────────────
│  1 │ ---
│  2 │ name: code-review
│  3 │ description: Reviews a diff before it is merged. Checks the change for co
│    │  and missing tests, and reports what it found with file and line referenc
│    │ orrectness, naming, security and missing tests, and reports what it found
│    │ ces. Checks the change for correctness, naming, security and missing test
│    │ d with file and line references. Checks the change for correctness, namin
│    │ ts, and reports what it found with file and line references. Checks the c
│    │ ng, security and missing tests, and reports what it found with file and l
│  4 │ license: MIT
│  5 │ ---
│  6 │ # code-review
│  7 │
│  8 │ Use this skill when the user asks for code-review.
│  9 │
│ 10 │ ## Steps
│ 11 │
│ 12 │ 1. Step 1: read the file, **then** check `value_0` against [the checklist
│ 13 │ 2. Step 2: read the file, **then** check `value_1` against [the checklist
│ 14 │ 3. Step 3: read the file, **then** check `value_2` against [the checklist
│ 15 │ 4. Step 4: read the file, **then** check `value_3` against [the checklist
│ 16 │ 5. Step 5: read the file, **then** check `value_4` against [the checklist
│ 17 │ 6. Step 6: read the file, **then** check `value_5` against [the checklist
│ 18 │ 7. Step 7: read the file, **then** check `value_6` against [the checklist
│ 19 │ 8. Step 8: read the file, **then** check `value_7` against [the checklist
│ 20 │ 9. Step 9: read the file, **then** check `value_8` against [the checklist
│ 21 │ 10. Step 10: read the file, **then** check `value_9` against [the checkli
│    │ ).
│ 22 │ 11. Step 11: read the file, **then** check `value_10` against [the checkl
│    │ d).
└───────────────────────────────────────────────────────────────────────────────
```

New (`skillmd-1@160x50`):

```text
────────────────────────────────────────────────────────────────────────────────


─┐ ┌────────────────────────────────────────────────────────────────────────────
 │ │ › SOURCE · PAGE 1/3
 │ │ FILE skills/code-review/SKILL.md
 │ │ ────────────────────────────────────────────────
 │ │  1│ 1 | ---
 │ │  2│ 2 | name: code-review
 │ │  3│ 3 | description: Reviews a diff before it is merged. Ch
 │ │ │ ecks the change for correctness, naming, security and m
 │ │ │ issing tests, and reports what it found with file and l
 │ │ │ ine references. Checks the change for correctness, nami
 │ │ │ ng, security and missing tests, and reports what it fou
 │ │ │ nd with file and line references. Checks the change for
 │ │ │  correctness, naming, security and missing tests, and r
 │ │ │ eports what it found with file and line references. Che
 │ │ │ cks the change for correctness, naming, security and mi
 │ │ │ ssing tests, and reports what it found with file and li
─┘ │ │ ne references. Checks the change for correctness, namin
─┐ │ │ g, security and missing tests, and reports what it foun
 │ │ │ d with file and line references.
 │ │
.│ │
 │ │
 │ │
 │ │
 │ │
─┘ └────────────────────────────────────────────────────────────────────────────

────────────────────────────────────────────────────────────────────────────────
```

Legacy (`skillmd-2@160x50`):

```text
┌───────────────────────────────────────────────────────────────────────────────
│ › SOURCE · PAGE 2/6
│ FILE SKILL.md · PART 2/6
│ ──────────────────────────────────────────────────────────────────────────────
│ 23 │ 12. Step 12: read the file, **then** check `value_11` against [the checkl
│    │ d).
│ 24 │ 13. Step 13: read the file, **then** check `value_12` against [the checkl
│    │ d).
```

New (`skillmd-2@160x50`):

```text
────────────────────────────────────────────────────────────────────────────────


─┐ ┌────────────────────────────────────────────────────────────────────────────
 │ │ › SOURCE · PAGE 2/3
 │ │ FILE skills/code-review/SKILL.md
 │ │ ────────────────────────────────────────────────
 │ │  1│ 33 | 22. Step 22: read the file, **then** check `value_
 │ │ │ 21` against [the checklist]
```

### A123: The wrong file opens first

- **Surface:** SOURCE pane
- **Severity:** medium
- **Legacy:** `SKILL.md`, or the main file of the resource.
- **New:** The first file in alphabetical order, `references/checklist.md`.
- **Suggested fix:** Choose the main file in `packages/react-ui/src/source-inspection/index.js`.

Legacy (`prev-01@160x50`):

```text
 SOURCE PREVIEW · Fixture / skill:code-review
 ┌──────────────────────────────────────────────┐ ┌───────────────────────────────────────────────────────────
 │ SOURCE TREE · code-review/                   │ │ › SOURCE · PAGE 1/6
 │ ──────────────────────────────────────────── │ │ FILE SKILL.md · PART 1/6
 │ › ├── SKILL.md                               │ │ ──────────────────────────────────────────────────────────
 │   ├── references/                            │ │  1 │ ---
 │   │   ├── checklist.md                       │ │  2 │ name: code-review
 │   │   └── deep/                              │ │  3 │ description: Reviews a diff before it is merged. Chec
 │   │       └── notes.md                       │ │    │  and missing tests, and reports what it found with fi
 │   └── scripts/                               │ │    │ orrectness, naming, security and missing tests, and r
 │       ├── run.js                             │ │    │ ces. Checks the change for correctness, naming, secur
 │       └── run.sh                             │ │    │ d with file and line references. Checks the change fo
 │                                              │ │    │ ts, and reports what it found with file and line refe
 │                                              │ │    │ ng, security and missing tests, and reports what it f
 │                                              │ │  4 │ license: MIT
 │                                              │ │  5 │ ---
 │                                              │ │  6 │ # code-review
 │                                              │ │  7 │
 │                                              │ │  8 │ Use this skill when the user asks for code-review.
```

New (`prev-01@160x50`):

```text
┌─ Source inspection ─────────────────────────────────────────────────────────────────────────────────────────
│ Source preview / audit
│ Revision: 471fe3fa8ab5edabbdcc2898d9cdae10358c3dcc
│ ┌──────────────────────────────────────────────────────┐ ┌──────────────────────────────────────────────────
│ │ SOURCE TREE                                          │ │ › SOURCE · PAGE 1/1
│ │ Source files                                         │ │ FILE skills/code-review/references/checklist.md
│ │ Search files: (empty) (/ to edit)                    │ │ ────────────────────────────────────────────────
│ │   [DIR] 1. skills/                                   │ │ 1│1 | # Checklist
│ │   [DIR] 2. skills/code-review/                       │ │ 2│2 |
│ │   [DIR] 3. skills/code-review/references/            │ │ 3│3 | - [ ] Tests 24
│ │ › [FILE] 4.                                          │ │ 4│4 | - [ ] Names
│ │ skills/code-review/references/checklist.md           │ │ 5│5 |
│ │   [DIR] 5. skills/code-review/references/deep/       │ │
│ │   [FILE] 6.                                          │ │
│ │ skills/code-review/references/deep/notes.md          │ │
│ │   [DIR] 7. skills/code-review/scripts/               │ │
│ │   [FILE] 8. skills/code-review/scripts/run.js        │ │
│ │   [FILE] 9. skills/code-review/scripts/run.sh        │ │
│ │   [FILE] 10. skills/code-review/SKILL.md             │ │
│ └──────────────────────────────────────────────────────┘ │
```

### A124: Text wraps at 60 columns and leaves the pane mostly empty

- **Surface:** SOURCE pane
- **Severity:** medium
- **Legacy:** Wraps at the pane width.
- **New:** Wraps at 60 columns, even at 220 columns.
- **Suggested fix:** Measure the pane.

### A125: Double line numbers

- **Surface:** SOURCE pane
- **Severity:** low
- **Legacy:** ` 4 │ license: MIT`.
- **New:** `4│4 | license: MIT`; the first number restarts on each page.
- **Suggested fix:** Keep one gutter, with real line numbers.

### A126: No syntax highlighting and no gray gutter

- **Surface:** SOURCE pane
- **Severity:** medium
- **Legacy:** Highlighted code and Markdown; gray gutter.
- **New:** Plain text.
- **Suggested fix:** Port the highlighter from `components/source-pane.mts`.

### A127: File rule has a fixed width and “PART n/m” is missing

- **Surface:** SOURCE pane
- **Severity:** low
- **Legacy:** Full-width rule and `FILE SKILL.md · PART 1/6`.
- **New:** 48-character rule and no part.
- **Suggested fix:** Use the pane width and add the part.

### A128: Panes do not fill the height

- **Surface:** Preview
- **Severity:** low
- **Legacy:** Panes and shortcuts use all 50 rows.
- **New:** They stop at row 41 with an unused area below.
- **Suggested fix:** Give the page the full height.

### A129: Page title does not name the resource

- **Surface:** Preview
- **Severity:** medium
- **Legacy:** `SOURCE PREVIEW · Fixture / skill:code-review` (`screens/inspection.mts:389`).
- **New:** A frame “Source inspection” with `Source preview / audit` and `Revision: …`. The resource name is absent.
- **Suggested fix:** Use the legacy title and drop the outer frame.

### A130: Tree is a numbered list of full paths

- **Surface:** SOURCE TREE
- **Severity:** medium
- **Legacy:** Branches `├──` under `SOURCE TREE · code-review/`, bold cyan directories, `•` on the open file (`components/file-tree-pane.mts`).
- **New:** `[DIR] 1. skills/`, `[FILE] 4. skills/code-review/…`, which wraps to two rows (see the capture of the first-file entry).
- **Suggested fix:** Port the tree, rooted at the resource.

### A131: Two `›` markers at once

- **Surface:** Preview
- **Severity:** low
- **Legacy:** One marker, on the focused pane or item.
- **New:** The focused pane and the tree item are both marked.
- **Suggested fix:** Show the tree marker only when the tree is focused.

### A132: Find line is always visible and has another text

- **Surface:** SOURCE TREE
- **Severity:** low
- **Legacy:** `Find a file: ▏`, only during a search.
- **New:** `Search files: (empty) (/ to edit)`, always, plus the subheading “Source files”.
- **Suggested fix:** Port the legacy line.

Legacy (`prev-07-search@160x50`):

```text
 ┌──────────────────────────────────────────────┐
 │ › SOURCE TREE · code-review/                 │
 │ Find a file: ▏                               │
 │ ──────────────────────────────────────────── │
 │   ├── SKILL.md                               │
 │   ├── references/                            │
 │   │   ├── checklist.md                       │
 │   │   └── deep/                              │
 │ › │       └── notes.md                       │
 │   └── scripts/                               │
```

New (`prev-07-search@160x50`):

```text
│ ┌──────────────────────────────────────────────────────┐ ┌
│ │ › SOURCE TREE                                        │ │
│ │ Source files                                         │ │
│ │ Search files: (empty) (Enter to finish)              │ │
│ │   [DIR] 1. skills/                                   │ │
│ │   [DIR] 2. skills/code-review/                       │ │
│ │ › [DIR] 3. skills/code-review/references/            │ │
│ │ › [FILE] 4.                                          │ │
│ │ skills/code-review/references/checklist.md           │ │
│ │   [DIR] 5. skills/code-review/references/deep/       │ │
│ │   [FILE] 6.                                          │ │
│ │ skills/code-review/references/deep/notes.md          │ │
```

### A133: Directories can be selected and collapsed; digits select entries

- **Surface:** SOURCE TREE
- **Severity:** low
- **Legacy:** Only files are entries.
- **New:** Directories are entries (`[DIR]`, `[+]`), and digits select options.
- **Suggested fix:** Skip directories in the terminal.

### A134: Enter behaves differently in the tree and in the search

- **Surface:** SOURCE TREE
- **Severity:** medium
- **Legacy:** Enter opens the file and moves the focus to the source. In a search, Enter opens the match.
- **New:** The focus stays in the tree. In a search, Enter only ends editing.
- **Suggested fix:** Move the focus after opening.

### A135: The displayed file changes while a search is typed

- **Surface:** SOURCE TREE
- **Severity:** low
- **Legacy:** It changes on Enter.
- **New:** It changes with each character.
- **Suggested fix:** Open only on Enter.

### A136: Audit findings have no line and no message

- **Surface:** AUDIT REPORT
- **Severity:** high
- **Legacy:** `WARNING path:line [code] message`, with coverage and pages.
- **New:** `Audit findings` followed by `code (path)`.
- **Suggested fix:** Render line and message in `source-inspection/index.js`.

Legacy (`prevfind-1@160x50`):

```text
                                                  │    │
 ┌──────────────────────────────────────────────┐ │    │
 │ AUDIT REPORT · PAGE 1/2                      │ │    │
 │ ──────────────────────────────────────────── │ │    │
 │ Audit coverage: 1/1 files analyzed; no files │ │    │
 │ skipped.                                     │ │    │
 │ WARNING skills/secret-scan/SKILL.md:10       │ │    │
 │ [instruction-override] Attempts to override  │ │    │
 │ or disregard existing instructions.          │ │    │
 │ WARNING skills/secret-scan/SKILL.md:10       │ │    │
 │ [secret-collection] Reads or collects a      │ │    │
 │ common secret or credential file.            │ │    │
 │ WARNING skills/secret-scan/SKILL.md:11       │ │    │
 └──────────────────────────────────────────────┘ └─────────
```

New (`prevfind-1@160x50`):

```text
│ │ Audit coverage: 1/1 files analyzed; no files skipped.│ │
│ │                                                      │ │
│ │ Audit findings                                       │ │
│ │ Finding instruction-override                         │ │
│ │ (skills/secret-scan/SKILL.md)                        │ │
│ │ Finding secret-collection                            │ │
│ │ (skills/secret-scan/SKILL.md)                        │ │
│ │ Finding privileged-download-execution                │ │
│ │ (skills/secret-scan/SKILL.md)                        │ │
│ └──────────────────────────────────────────────────────┘ └
│
│ ┌─────────────────────────────────────────────────────────
│ │ SHORTCUTS
│ │ Display  S source · A audit · T tree · V tree/source
│ │ Navigation  / find file · ↑/↓ move · ENTER open file · T
│ └─────────────────────────────────────────────────────────
│ Back to dashboard (q)
└───────────────────────────────────────────────────────────
```

### A137: Audit pane cannot be paged

- **Surface:** AUDIT REPORT
- **Severity:** low
- **Legacy:** `PAGE 1/2`, with the page keys and `[` / `]`.
- **New:** No pages; the `[` and `]` keys are missing.
- **Suggested fix:** Page the pane.

### A138: Focus colours and tree width differ

- **Surface:** Preview
- **Severity:** low
- **Legacy:** Focused pane blue, others gray; tree at most 48 columns.
- **New:** Focused cyan, others blue; tree 36% of the width.
- **Suggested fix:** Use the legacy values.

### A139: Mouse does not work in the preview

- **Surface:** Preview
- **Severity:** medium
- **Legacy:** A click focuses a pane or opens a file; the wheel scrolls source, tree and audit.
- **New:** The wheel has no effect on the panes.
- **Suggested fix:** Add wheel regions in `source-inspection/index.js`.

## 9. Revisions

### A140: Dialog is 64 columns wide and subjects wrap

- **Surface:** RESOURCE REVISIONS, from Add
- **Severity:** medium
- **Legacy:** Full-width dialog, one row per commit (`features/resources/modals.mts:433-531`).
- **New:** 64 columns. A long subject takes three rows (`source-inspection/revisions.js`).
- **Suggested fix:** Use `columns − 4` and truncate to one row.

### A141: Commit list is not windowed

- **Surface:** RESOURCE REVISIONS, from Add
- **Severity:** medium
- **Legacy:** 14 commits at a time, `Showing 1-14 of 25 commits.`
- **New:** All 25 commits are drawn at once: the dialog covers rows 5 to 46, over the header, tabs and filters. With more or longer commits it is cut by the screen (`count = rows − 16` ignores wrapping).
- **Suggested fix:** Window by rendered rows and show the range.

Legacy (`rev-01@160x50`):

```text
 │┌─────────────────────────────────────────────────────────────────────────────────────────────────
 ╰│ RESOURCE REVISIONS
 ╭│ Fixture / skill:code-review
 ││ Select a commit, then choose the installation scope.
 ╰│ Showing 1-14 of 25 commits.
  │ ────────────────────────────────────────────────────────────────────────────────────────────────
 ┌│
 ││ › 09e43db  2026-...  fix(code-review): refine step 24
 ││ fb50413    2026-...  fix(code-review): refine step 23
 ││ a8219d5    2026-...  fix(code-review): refine step 22
 ││ 5cae0a5    2026-...  fix(code-review): refine step 21
 ││ e40dc84    2026-...  feat(code-review): a much longer commit subject that explains in detail why
 ││ 9795196    2026-...  fix(code-review): refine step 19
 ││ 4e8d00f    2026-...  fix(code-review): refine step 18
 ││ 426c13c    2026-...  fix(code-review): refine step 17
 ││ 3cfe9c4    2026-...  fix(code-review): refine step 16
 ││ ba6674e    2026-...  feat(code-review): a much longer commit subject that explains in detail why
 ││ e43aee5    2026-...  fix(code-review): refine step 14
 ││ ef68c9d    2026-...  fix(code-review): refine step 13
 ││ e468cdb    2026-...  fix(code-review): refine step 12
 ││ e13de08    2026-...  fix(code-review): refine step 11
 │└─────────────────────────────────────────────────────────────────────────────────────────────────
 │
 │┌─────────────────────────────────────────────────────────────────────────────────────────────────
 ││ SHORTCUTS
 ││ ────────────────────────────────────────────────────────────────────────────────────────────────
 └│ Actions
 ┌│ ENTER CONTINUE
 ││ Navigation
 ││ ↑↓ SELECT · ESC BACK
 │└─────────────────────────────────────────────────────────────────────────────────────────────────
 │ Filters: F filter · C catalog · K kind · L license
 │ Display: ? guide · D details
 │ Navigation: I Catalog · M Marketplace · Esc back · ↑↓ navigate · Q quit
 └──────────────────────────────────────────────────────────────────────────────────────────────────
```

New (`rev-01@160x50`):

```text
███  ▄█▀▀█▄
██   ██▄▄██
██▄  ██▀▀██
▀▀▀  ▀▀  ▀▀
    ┌─ RESOURCE REVISIONS ─────────────────────────────────────────┐
────│ Fixture / skill:code-review                                  │────
    │ Select a commit, then choose the installation scope.         │
────│ › 09e43dbefde3…  ·  fix(code-review): refine step 24         │────
    │   fb5041345051…  ·  fix(code-review): refine step 23         │
────│   a8219d57f3ea…  ·  fix(code-review): refine step 22         │────
    │   5cae0a559f3d…  ·  fix(code-review): refine step 21         │ATES
    │   e40dc84057b8…  ·  feat(code-review): a much longer commit  │urre
────│ subject that explains in detail why step 20 of the review    │────
ind │ changed and what the reader should expect from it afterwards │
────│   97951967fa1a…  ·  fix(code-review): refine step 19         │────
 All│   4e8d00f967b4…  ·  fix(code-review): refine step 18         │tags
────│   426c13cd979b…  ·  fix(code-review): refine step 17         │────
    │   3cfe9c4a35a6…  ·  fix(code-review): refine step 16         │
    │   ba6674e6e013…  ·  feat(code-review): a much longer commit  │
    │ subject that explains in detail why step 15 of the review    │
    │ changed and what the reader should expect from it afterwards │
    │   e43aee5d6377…  ·  fix(code-review): refine step 14         │
────│   ef68c9df86c6…  ·  fix(code-review): refine step 13         │────
    │   e468cdb4c695…  ·  fix(code-review): refine step 12         │sult
    │   e13de08907ba…  ·  fix(code-review): refine step 11         │ALLE
    │   08bb6c574996…  ·  feat(code-review): a much longer commit  │
    │ subject that explains in detail why step 10 of the review    │
    │ changed and what the reader should expect from it afterwards │
    │   2b833898ffb4…  ·  fix(code-review): refine step 9          │
    │   15c701822d4f…  ·  fix(code-review): refine step 8          │
    │   b94d66b969f5…  ·  fix(code-review): refine step 7          │
    │   a16a064611bd…  ·  fix(code-review): refine step 6          │
    │   a0ba95c0dd0a…  ·  feat(code-review): a much longer commit  │
    │ subject that explains in detail why step 5 of the review     │
    │ changed and what the reader should expect from it afterwards │
    │   9afd38ef9c35…  ·  fix(code-review): refine step 4          │
    │   6c70587dd87e…  ·  fix(code-review): refine step 3          │
    │   473c1d4459ab…  ·  fix(code-review): refine step 2          │
    │   c7fd58c78a24…  ·  fix(code-review): refine step 1          │
    │   477adec5f4da…  ·  feat: add the team tools                 │
    │ ┌──────────────────────────────────────────────────────────┐ │
    │ │ SHORTCUTS                                                │ │
    │ │ ↑↓ select · Enter continue · Esc back                    │ │
────│ └──────────────────────────────────────────────────────────┘ │────
    │ Cancel (q)                                                   │
────└──────────────────────────────────────────────────────────────┘────
```

### A142: Commit date is missing and the hash format differs

- **Surface:** RESOURCE REVISIONS
- **Severity:** medium
- **Legacy:** `09e43db  2026-...  subject`. The legacy date column is itself cut to `2026-...`.
- **New:** `09e43dbefde3…  ·  subject`.
- **Suggested fix:** Add the date and use 7 characters.

### A143: Rule and shortcuts panel differ

- **Surface:** RESOURCE REVISIONS
- **Severity:** low
- **Legacy:** A rule under the title and the separate SHORTCUTS panel.
- **New:** A nested box and `Cancel (q)`.
- **Suggested fix:** Fixed by the shared dialog base.

### A144: `V` from Inventory opens the source preview instead of the revision list

- **Surface:** Inventory
- **Severity:** high
- **Legacy:** `RESOURCE REVISIONS`: “Select a commit to update; the catalog pin remains unchanged.”; Enter opens CONFIRM UPDATE.
- **New:** The source inspection page with a “Revision history” under the tree. At 160x50 only the first entries fit; the list is cut at the bottom of the screen. Enter loads that revision, and a further action, “Install this revision”, opens the install options.
- **Suggested fix:** Open the same dialog as in Add (`packages/react-ui/src/dashboard/index.js`, `browseHistory`), with the update text and the review.

Legacy (`revinv-1@160x50`):

```text
 │ Search resources…                                                                      │ │ All ki
 ╰────────────────────────────────────────────────────────────────────────────────────────╯ ╰───────
 ╭───────────────────╮  ╭────────────────╮  ╭─────╮  ╭────────────────╮
 │ Refresh inventory │  │ Update all (2) │  │ Add │  │ Manage Catalog │
 ╰───────────────────╯  ╰────────────────╯  ╰─────╯  ╰────────────────╯
 ╭───────┬──────────╮ ╭────────────────╮
 │› User │  Project │ │ Hide unmanaged │
 ╰───────┴──────────╯ ╰────────────────╯
  ┌─────────────────────────────────────────────────────────────────────────────────────────────────
 ┌│ RESOURCE REVISIONS
 ││ Fixture / skill:code-review
 ││ Select a commit to update; the catalog pin remains unchanged.
 ││ Showing 1-14 of 25 commits.
 ││ ────────────────────────────────────────────────────────────────────────────────────────────────
 ││
 ││ › 09e43db  2026-...  fix(code-review): refine step 24
 ││ fb50413    2026-...  fix(code-review): refine step 23
 ││ a8219d5    2026-...  fix(code-review): refine step 22
 ││ 5cae0a5    2026-...  fix(code-review): refine step 21
 ││ e40dc84    2026-...  feat(code-review): a much longer commit subject that explains in detail why
 ││ 9795196    2026-...  fix(code-review): refine step 19
 ││ 4e8d00f    2026-...  fix(code-review): refine step 18
 ││ 426c13c    2026-...  fix(code-review): refine step 17
 ││ 3cfe9c4    2026-...  fix(code-review): refine step 16
 ││ ba6674e    2026-...  feat(code-review): a much longer commit subject that explains in detail why
 ││ e43aee5    2026-...  fix(code-review): refine step 14
 └│ ef68c9d    2026-...  fix(code-review): refine step 13
 ┌│ e468cdb    2026-...  fix(code-review): refine step 12
 ││ e13de08    2026-...  fix(code-review): refine step 11
 │└─────────────────────────────────────────────────────────────────────────────────────────────────
 │
```

New (`revinv-1@160x50`):

```text
│ ┌──────────────────────────────────────────────────────┐ │
│ │ AUDIT REPORT                                         │ │
│ │ Audit complete                                       │ │
│ │ Audit coverage: 1/1 files analyzed; no files skipped.│ │
│ │                                                      │ │
│ │ Audit findings                                       │ │
│ │ No configured audit rules matched. This is not a     │ │
│ │ safety guarantee.                                    │ │
│ └──────────────────────────────────────────────────────┘ │
│ Revision history                                         │
│ › [REV] 1. 09e43dbefde3… · fix(code-review): refine step │
│ 24                                                       │
│   [REV] 2. fb5041345051… · fix(code-review): refine step │
│ 23                                                       │
│   [REV] 3. a8219d57f3ea… · fix(code-review): refine step │
│ 22                                                       │
│   [REV] 4. 5cae0a559f3d… · fix(code-review): refine step │
│ 21                                                       │
│   [REV] 5. e40dc84057b8… · feat(code-review): a much     │
│ longer commit subject that explains in detail why step   │
│ 20 of the review changed and what the reader should      │
│ Scroll: Shift+↑/↓, wheel (1/53)
│ Back to dashboard (q)
└───────────────────────────────────────────────────────────────────────────────────────────────────
```

### A145: Plugin revisions use the same page

- **Surface:** Plugin, `V`
- **Severity:** medium
- **Legacy:** `PLUGIN REVISIONS` with date, hash, version and subject; Enter previews (`dashboard.mts:1385`).
- **New:** Source inspection with “Revision history”; no date and no version.
- **Suggested fix:** Add the dialog.

Legacy (`revplugin-1@160x50`):

```text
  ┌─ PLUGIN REVISIONS ───────────────────────────────────────────┐
  │ › 2026-01-30 471fe3f 1.2.0 chore: touch release notes        │
  │ 2026-01-05 477adec 1.2.0 feat: add the team tools            │
──└──────────────────────────────────────────────────────────────┘──
                                                                  re
──┌──────────────────────────────────────────────────────────────┐──
  │ SHORTCUTS                                                    │D
  │ ──────────────────────────────────────────────────────────── │
  │ Actions                                                      │
  │ ENTER PREVIEW / AUDIT                                        │
  │ Navigation                                                   │
  │ ↑↓ SELECT · ESC BACK                                         │
  └──────────────────────────────────────────────────────────────┘
```

New (`revplugin-1@160x50`):

```text
┌─ Source inspection ─────────────────────────────────────────────────
│ Source preview / audit
│ Revision: 471fe3fa8ab5edabbdcc2898d9cdae10358c3dcc
│ ┌──────────────────────────────────────────────────────┐ ┌──────────
│ │ SOURCE TREE                                          │ │ SOURCE ·
│ │ Source files                                         │ │ FILE plug
│ │ Search files: (empty) (/ to edit)                    │ │ ─────────
│ │   [DIR] 1. plugins/                                  │ │ 1│1 | {
│ │   [DIR] 2. plugins/team-flow/                        │ │ 2│2 |   "
│ │   [DIR] 3. plugins/team-flow/.claude-plugin/         │ │ 3│3 |   "
│ │ › [FILE] 4.                                          │ │ 4│4 |   "
│ │ plugins/team-flow/.claude-plugin/plugin.json         │ │ │ change
│ │   [DIR] 5. plugins/team-flow/commands/               │ │ │sts, and
│ │   [FILE] 6. plugins/team-flow/commands/go.md         │ │ │nces. "
│ └──────────────────────────────────────────────────────┘ │ 5│5 | }
│ ┌──────────────────────────────────────────────────────┐ │
│ │ AUDIT REPORT                                         │ │
│ │ Audit complete                                       │ │
│ │ Audit coverage: 2/2 files analyzed; no files skipped.│ │
│ │                                                      │ │
│ │ Audit findings                                       │ │
│ │ No configured audit rules matched. This is not a     │ │
│ │ safety guarantee.                                    │ │
│ └──────────────────────────────────────────────────────┘ │
│ Revision history                                         │
```

## 10. Inventory

### A146: Metadata fields are missing from the details

- **Surface:** Details
- **Severity:** medium
- **Legacy:** CATEGORY, TAGS, USE WHEN, EXAMPLE, PREREQUISITES, OWNER, EXPECTED OUTPUT, LIMITATIONS, DEPRECATION, REPLACEMENT, APPLIES TO and MESSAGE, when present (`screens/inventory.mts:346-357`).
- **New:** Not rendered (`inventory/screen.js:55-68`).
- **Suggested fix:** Add the fields in `inventory/screen.js`. Code comparison: the fixture catalogs do not declare these fields.

### A147: Paging in the details moves by another amount

- **Surface:** Details, PgUp/PgDn
- **Severity:** low
- **Legacy:** A page is the visible text height next to the boxed actions.
- **New:** 12 rows, because the actions take less space. Follows A37.
- **Suggested fix:** Fixed with the actions layout.

### A148: “Update resource” is not offered as the first boxed action

- **Surface:** Details, outdated resource
- **Severity:** medium
- **Legacy:** `Update resource` in cyan, first, next to `Uninstall`.
- **New:** Plain `Update resource (u)`.
- **Suggested fix:** Fixed by the button and tone entries.

Legacy (`inv-11-search@160x50`):

```text
lts│ DETAILS                              │
───┼ ─────────────────────────────────────│
   │ skill                                │
   │                                      │
   │ code-review                          │
   │                                      │
   │ ╭─────────────────╮ ╭───────────╮    │
   │ │ Update resource │ │ Uninstall │    │
   │ ╰─────────────────╯ ╰───────────╯    │
   │ ╭─────────────────╮                  │
   │ │ Preview / audit │                  │
   │ ╰─────────────────╯                  │
   │ ╭───────────────────────╮            │
   │ │ Propose local changes │            │
   │ ╰───────────────────────╯            │
   │ ╭───────────╮                        │
   │ │ Revisions │                        │
   │ ╰───────────╯                        │
──────────────────────────────────────────┘
```

New (`inv-11-search@160x50`):

```text
s │ DETAILS                                │
  │ skill                                  │
  │                                        │
  │ code-review                            │
  │                                        │
  │ Reviews a diff before it is merged.    │
  │ Checks the change for correctness,     │
  │ naming, security and missing tests,    │
  │ and reports what it found with file    │
  │ and line references. Checks the change │
  │  for correctness, naming, security and │
  │  missing tests, and reports what it    │
  │ Scroll: PgUp/PgDn, wheel (1/49)        │
  │                                        │
  │ Update resource (u)  Uninstall         │
  │ Preview / audit (p)                    │
  │ Propose local changes  Revisions (v)   │
───────────────────────────────────────────┘
```

## Not compared, or compared by code only

- **Self-update offer and its progress:** it needs a real global npm or pnpm installation. Only the notice without a known manager was captured.
- **Inventory migration modal:** no older inventory version exists, so neither product can reach it with valid data.
- **`GH REQUESTS OVERWRITE`:** it depends on a prompt of the real GitHub CLI.
- **Real Claude Code, Copilot CLI and Oh My Pi clients:** fakes return fixed output. Real output can be longer.
- **Plugin project activation:** compared by code only.
- **Resource metadata of section 10 (category, tags, use-when and others):** the fixture catalogs do not declare these fields.
- **Offline installation:** legacy also succeeds or fails depending on its cache. With the fake remotes, new installs from its cached clone and legacy reports an error. This is a difference between adapters, not between screens.
- **Installations made by the other product:** a skill installed with the new command is shown as `Attention` with `LOCAL_MODIFICATIONS` in legacy. All captures therefore use fixtures installed by legacy.
- **Random mascot activities:** they depend on time, so only the code was compared.
- **Windows, Linux and other terminal emulators:** captures were made on macOS with an emulated xterm.

## Previously accepted differences

These decisions are recorded in `docs/migrations/_archives_/pre-main-parity/tracker.md` and need no change:

- The minimum terminal size is 140 × 50. Smaller terminals show “Terminal too small”.
- Tag, Status and Sort stay in Add, with their keys `T`, `S` and `O`. Their boxes make the search field narrower; only the box style is reported above.
- In Manage Catalog, `↑` selects the last visible catalog when a search hides the selection.
