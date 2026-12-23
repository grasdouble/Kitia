# P1 comparative terminal frames

These are rendered PTY screen captures, not raw stdout snapshots. Colors are omitted. Temporary project and home directories are replaced with `<fixture>`. The candidate wide Add frame starts at the first row still visible after terminal scrolling; its missing header is part of the observation. See the [audit tracker](../pre-main-parity-tracker.md) for setup, inputs, and impact.

## Unfiltered Add at 80 × 24 after moving down 18 times

### legacy-key-80x24-deep

```text
        /\_/\       ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)      ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    ) ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /  ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/   Version 5.3.3
 ┌────────────────────────────────────────────────────────────────────────────┐
 │  Catalog 5    Marketplace                                                  │
 └────────────────────────────────────────────────────────────────────────────┘
 PROJECT 3 ·                         USER 2 ·                         UPDATES 0
 Search             Kind     Catalog         License           Sort by
 │ …ch resources… │ │ Al…▾ │ │ All catal…▾ │ │ All licenses▾ │ │ Default      │
   Back to Catalog
   Install resource   Preview / audit   Revisions
 ┌────────────────────────────────────────────────────────────────────────────┐
 │ADD FROM CATALOG                                                  52 results│
 │────────────────────────────────────────────────────────────────────────────│
 │   RESOURCE                         KIND           CATALOG      INSTALLED   │
 │›  skill-19                         skill          Fixture      no          │
 │────────────────────────────────────────────────────────────────────────────│
 │ DETAILS                                                           PgUp/PgDn│
 │ ───────────────────────────────────────────────────────────────────────────│
 │ skill                                                                      │
 │                                                                            │
 └────────────────────────────────────────────────────────────────────────────┘
```

### candidate-key-80x24-deep

```text
│   agent-04                        agent         Fixture            no        │
│   agent-05                        agent         Fixture            no        │
│   agent-06                        agent         Fixture            no        │
│   instruction-01                  instruction   Fixture            no        │
│   instruction-02                  instruction   Fixture            no        │
│   instruction-03                  instruction   Fixture            no        │
│   instruction-04                  instruction   Fixture            no        │
│   instruction-05                  instruction   Fixture            no        │
│   instruction-06                  instruction   Fixture            no        │
╰──────────────────────────────────────────────────────────────────────────────╯

╭──────────────────────────────────────────────────────────────────────────────╮
│ Details                                                                      │
│ skill                                                                        │
│ skill-17                                                                     │
│ Description for skill-17. A long detail sentence. A long detail sentence. A  │
│ long detail sentence. A long detail sentence. A long detail sentence.        │
│ CATALOG                                                                      │
│ Fixture                                                                      │
│ LICENSE                                                                      │
│ Apache-2.0                                                                   │
│ [Install resource] [Preview / audit (p)] [Revisions (v)]                     │
╰──────────────────────────────────────────────────────────────────────────────╯
I Catalog · M Marketplace · ? guide · Q quit
```

## Unfiltered Add at 120 × 42

### legacy-mouse-120x42-open

```text
        /\_/\       ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)      ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    ) ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /  ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/   Version 5.3.3
 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │  Catalog 5    Marketplace                                                                                          │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

 ┌─────────────────────────────────────┐ ┌─────────────────────────────────────┐ ┌────────────────────────────────────┐
 │PROJECT                             3│ │USER                                2│ │UPDATES                            0│
 └─────────────────────────────────────┘ └─────────────────────────────────────┘ └────────────────────────────────────┘
 Search                                             Kind           Catalog           License           Sort by
 ╭────────────────────────────────────────────────╮ ╭────────────╮ ╭───────────────╮ ╭───────────────╮ ╭──────────────╮
 │ Search resources…                              │ │ All kinds▾ │ │ All catalogs▾ │ │ All licenses▾ │ │ Default      │
 ╰────────────────────────────────────────────────╯ ╰────────────╯ ╰───────────────╯ ╰───────────────╯ ╰──────────────╯
   Back to Catalog

 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │ADD FROM CATALOG                                                             52 results│ DETAILS           PgUp/PgDn│
 │───────────────────────────────────────────────────────────────────────────────────────┼ ───────────────────────────│
 │   RESOURCE                                 KIND            CATALOG        INSTALLED   │ skill                      │
 │›  skill-01                                 skill           Fixture        no          │                            │
 │   skill-02                                 skill           Fixture        no          │ skill-01                   │
 │   skill-03                                 skill           Fixture        no          │                            │
 │   skill-04                                 skill           Fixture        no          │                            │
 │   skill-05                                 skill           Fixture        no          │ ╭──────────────────╮       │
 │   skill-06                                 skill           Fixture        no          │ │ Install resource │       │
 │   skill-07                                 skill           Fixture        no          │ ╰──────────────────╯       │
 │   skill-08                                 skill           Fixture        no          │ ╭─────────────────╮        │
 │   skill-09                                 skill           Fixture        no          │ │ Preview / audit │        │
 │   skill-10                                 skill           Fixture        no          │ ╰─────────────────╯        │
 │   skill-11                                 skill           Fixture        no          │ ╭───────────╮              │
 │   skill-12                                 skill           Fixture        no          │ │ Revisions │              │
 │   skill-13                                 skill           Fixture        no          │ ╰───────────╯              │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │ SHORTCUTS                                                                                                          │
 │ ────────────────────────────────────────────────────────────────────────────────────────────────────────────────── │
 │ Actions: ENTER install · V revisions · P preview/audit · Filters: F filter · C catalog · K kind · L license        │
 │ Display: ? guide · D details · Navigation: I Catalog · M Marketplace · Esc back · ↑↓ navigate · Q quit             │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### candidate-mouse-120x42-open

```text
│   skill-19                  skill       Fixture          no       │ │                                                │
│   skill-20                  skill       Fixture          no       │ │                                                │
│   skill-21                  skill       Fixture          no       │ │                                                │
│   skill-22                  skill       Fixture          no       │ │                                                │
│   skill-23                  skill       Fixture          no       │ │                                                │
│   skill-24                  skill       Fixture          no       │ │                                                │
│   skill-25                  skill       Fixture          no       │ │                                                │
│   skill-26                  skill       Fixture          no       │ │                                                │
│   skill-27                  skill       Fixture          no       │ │                                                │
│   skill-28                  skill       Fixture          no       │ │                                                │
│   skill-29                  skill       Fixture          no       │ │                                                │
│   skill-30                  skill       Fixture          no       │ │                                                │
│   skill-31                  skill       Fixture          no       │ │                                                │
│   skill-32                  skill       Fixture          no       │ │                                                │
│   skill-33                  skill       Fixture          no       │ │                                                │
│   skill-34                  skill       Fixture          no       │ │                                                │
│   skill-35                  skill       Fixture          no       │ │                                                │
│   skill-36                  skill       Fixture          no       │ │                                                │
│   skill-37                  skill       Fixture          no       │ │                                                │
│   skill-38                  skill       Fixture          no       │ │                                                │
│   skill-39                  skill       Fixture          no       │ │                                                │
│   skill-40                  skill       Fixture          no       │ │                                                │
│   agent-01                  agent       Fixture          no       │ │                                                │
│   agent-02                  agent       Fixture          no       │ │                                                │
│   agent-03                  agent       Fixture          no       │ │                                                │
│   agent-04                  agent       Fixture          no       │ │                                                │
│   agent-05                  agent       Fixture          no       │ │                                                │
│   agent-06                  agent       Fixture          no       │ │                                                │
│   instruction-01            instruction Fixture          no       │ │                                                │
│   instruction-02            instruction Fixture          no       │ │                                                │
│   instruction-03            instruction Fixture          no       │ │                                                │
│   instruction-04            instruction Fixture          no       │ │                                                │
│   instruction-05            instruction Fixture          no       │ │                                                │
│   instruction-06            instruction Fixture          no       │ │                                                │
╰───────────────────────────────────────────────────────────────────╯ ╰────────────────────────────────────────────────╯

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ SHORTCUTS                                                                                                            │
│ Actions: Enter install · P preview · V revisions · F search                                                          │
│ Filters: C catalog · K kind · L license · T tag · S status · O sort · Esc back · I Catalog · M Marketplace · ? guide │
│  · Q quit                                                                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Install options after filtering to skill-19 at 80 × 24

### legacy-key-80x24-dialog

```text
        /\_/\       ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)      ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    ) ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /  ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/   Version 5.3.3
 ┌────────────────────────────────────────────────────────────────────────────┐
 │  Catalog 5    Marketplace                                                  │
 └────────────────────────────────────────────────────────────────────────────┘
 PROJECT 3 ·                         USER 2 ·                         UPDATES 0
 Search             Kind     Catalog           License         Sort by
 │ skill-19       │ │ Al…▾ │ │ All catalogs▾ │ │ Apache-2.0▾ │ │ Default      │
   Back ┌─ INSTALL OPTIONS ────────────────────────────────────────────┐
   Insta│ FIXTURE / skill:skill-19                                     │
 ┌──────│ Description for skill-19. A long detail sentence. A long     │──────┐
 │ADD FR│ detail sentence. A long detail sentence. A long det...       │esults│
 │──────│ License: Apache-2.0                                          │──────│
 │   RES│ › Scope                                                      │LED   │
 │›  ski│ [User] [Project]                                             │      │
 │──────│ Target:                                                      │──────│
 │ DETAI│ <fixture>/home        │p/PgDn│
 │ ─────│ Destinations                                                 │──────│
 │ skill│ │ Standard▾                                                │ │      │
 │      │ Kitia audits the pinned source before every dashboard        │      │
 └──────↓ Shift+↑/↓ scroll                                              ──────┘
```

### candidate-key-80x24-dialog

```text
Kitia 5.3.3
┌──────────────────────────────────────────────────────────────────────────────┐
└──────────────────────────────────────────────────────────────────────────────┘

Search            Kind      Catalog   License   Tag       Status    Sort by
╭───────────────╮ ╭───────╮ ╭───────╮ ╭───────╮ ╭───────╮ ╭───────╮ ╭──────╮
│ skill-┌─ INSTALL OPTIONS ────────────────────────────────────────────┐f… │
╰───────│ skill-19 · skill                                             │───╯
[Back to│ Scope: user (←/→)                                            │
╭───────│ Target:                                                      │───────╮
╰─› skil│ <fixture>/home     │TALLED─╯
        │ Destinations                                                 │
╭───────│ [standard] [copilot] [claude] [mistral]                      │───────╮
│ skilll│ Kitia audits the pinned source before installing. Findings   │       │
│ skill-│ or incomplete coverage block installation.                   │       │
│ Descri│ [Review installation (i)]                                    │ce. A  │
│ long d│ [Cancel (q)]                                                 │       │
│ CATALO└──────────────────────────────────────────────────────────────┘       │
│ Fixture                                                                      │
│ LICENSE                                                                      │
│ Apache-2.0                                                                   │
│ [Install resource] [Preview / audit (p)] [Revisions (v)]                     │
╰──────────────────────────────────────────────────────────────────────────────╯
I Catalog · M Marketplace · ? guide · Q quit
```

## Candidate shrink to 79 × 24, Escape, and restore

### candidate-hidden-input-below

```text
Kitia 5.3.3
┌─────────────────────────────────────────────────────────────────────────────┐
└─────────────────────────────────────────────────────────────────────────────┘

Search            Kind      Catalog   License   Tag       Status    Sort by
╭───────────────╮ ╭───────╮ ╭───────╮ ╭───────╮ ╭───────╮ ╭───────╮ ╭──────╮
│ skill-┌─ INSTALL OPTIONS ────────────────────────────────────────────┐f… │
╰───────│ skill-19 · skill                                             │───╯
[Back to│ Scope: user (←/→)                                            │
╭───────│ Target:                                                      │──────╮
╰─› skil│ <fixture>/home  │ALLED─╯
        │ Destinations                                                 │
╭───────│ [standard] [copilot] [claude] [mistral]                      │──────╮
│ skilll│ Kitia audits the pinned source before installing. Findings   │      │
│ skill-│ or incomplete coverage block installation.                   │      │
│ Descri│ [Review installation (i)]                                    │ce. A │
│  long │ [Cancel (q)]                                                 │      │
│ CATALO└──────────────────────────────────────────────────────────────┘      │
│ Fixture                                                                     │
│ LICENSE                                                                     │
│ Apache-2.0                                                                  │
│ [Install resource] [Preview / audit (p)] [Revisions (v)]                    │
╰─────────────────────────────────────────────────────────────────────────────╯
I Catalog · M Marketplace · ? guide · Q quit
```

### candidate-hidden-input-restored

```text
        /\_/\        ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)       ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    )  ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /   ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/    Version 5.3.3
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│  Catalog 5    Marketplace                                                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
Search                    Kind (K)          Catalog (C)       License (L)       Tag (T)           Status (S)
╭───────────────────────╮ ╭───────────────╮ ╭───────────────╮ ╭───────────────╮ ╭───────────────╮ ╭───────────────╮
│ skill-19              │ │ All kinds     │ │ All catalogs  │ │ All licenses  │ │ All tags      │ │ All statuses  │
╰───────────────────────╯ ╰───────────────╯ ╰───────────────╯ ╰───────────────╯ ╰───────────────╯ ╰───────────────╯

Sort by (O)
╭─────────────╮
│ Default     │
╰─────────────╯
[Back to Catalog]
╭───────────────────────────────────────────────────────────────────╮ ╭────────────────────────────────────────────────╮
│ ADD FROM CATALOG                                       1 results  │ │ Details                                        │
│   RESOURCE                  KIND        CATALOG          INSTALLED│ │ skill                                          │
│ › skill-19                  skill       Fixture          no       │ │ skill-19                                       │
│                                                                   │ │ Description for skill-19. A long detail        │
│                                                                   │ │ sentence. A long detail sentence. A long detail│
│                                                                   │ │  sentence. A long detail sentence. A long      │
│                                                                   │ │ detail sentence.                               │
│                                                                   │ │ CATALOG                                        │
│                                                                   │ │ Fixture                                        │
│                                                                   │ │ LICENSE                                        │
│                                                                   │ │ Apache-2.0                                     │
│                                                                   │ │ [Install resource] [Preview / audit (p)]       │
│                                                                   │ │ [Revisions (v)]                                │
╰───────────────────────────────────────────────────────────────────╯ ╰────────────────────────────────────────────────╯

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ SHORTCUTS                                                                                                            │
│ Actions: Enter install · P preview · V revisions · F search                                                          │
│ Filters: C catalog · K kind · L license · T tag · S status · O sort · Esc back · I Catalog · M Marketplace · ? guide │
│  · Q quit                                                                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Catalog management at 120 × 42

### legacy-screens-catalogs

```text
        /\_/\       ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)      ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    ) ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /  ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/   Version 5.3.3
 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │  Catalog 5    Marketplace                                                                                          │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

 ┌─────────────────────────────────────┐ ┌─────────────────────────────────────┐ ┌────────────────────────────────────┐
 │PROJECT                             3│ │USER                                2│ │UPDATES                            0│
 └─────────────────────────────────────┘ └─────────────────────────────────────┘ └────────────────────────────────────┘
 Search                                                                         Sort by
 ╭────────────────────────────────────────────────────────────────────────────╮ ╭─────────────────────────────────────╮
 │ Search resources…                                                          │ │ Default                             │
 ╰────────────────────────────────────────────────────────────────────────────╯ ╰─────────────────────────────────────╯
 ╭─────────────────╮ ╭─────────────╮ ╭─────────╮ ╭─────────────╮ ╭────────╮ ╭────────╮
 │ Back to Catalog │ │ Add catalog │ │ Presets │ │ Refresh all │ │ Import │ │ Export │
 ╰─────────────────╯ ╰─────────────╯ ╰─────────╯ ╰─────────────╯ ╰────────╯ ╰────────╯

 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │CONNECTED CATALOGS 1                                                                   │ DETAILS           PgUp/PgDn│
 │───────────────────────────────────────────────────────────────────────────────────────┼ ───────────────────────────│
 │   CATALOG                         RESOURCES          INSTALLED        STATUS          │ catalog                    │
 │›  Fixture                         52                 0                UP TO DATE      │                            │
 │                                                                                       │ ╭──────╮ ╭─────────╮       │
 │                                                                                       │ │ Edit │ │ Refresh │       │
 │                                                                                       │ ╰──────╯ ╰─────────╯       │
 │                                                                                       │ ╭────────╮                 │
 │                                                                                       │ │ Remove │                 │
 │                                                                                       │ ╰────────╯                 │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘


 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │ SHORTCUTS                                                                                                          │
 │ ────────────────────────────────────────────────────────────────────────────────────────────────────────────────── │
 │ Actions: A add · P presets · E edit · R refresh · Shift+R refresh all · Delete remove · Shift+I import · X export  │
 │ Filters: F filter · Tab focus controls                                                                             │
 │ Display: ? guide · D details                                                                                       │
 │ Navigation: I Catalog · M Marketplace · ↑↓ navigate · Esc back · Q quit                                            │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### candidate-screens-catalogs

```text
        /\_/\        ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)       ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    )  ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /   ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/    Version 5.3.3
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│  Catalog 5    Marketplace                                                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
[Back to Catalog]
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Catalogs                                                                                                             │
│ Search:  (F to edit)                                                                                                 │
│ Sort: name (S to change)                                                                                             │
│ Add catalog (A) Add from preset (P) Import configuration (Shift-I) Export configuration (X)                          │
│                                                                                                                      │
│ Refresh all catalogs (Shift-R)                                                                                       │
│ CATALOG                 RESOURCES  INSTALLED   STATUS                                DETAILS                         │
│ › Fixture                     52          0  CURRENT [E edit] [D remove] [R refresh] Name: Fixture                   │
│                                                                                      Repository: https://github.com/ │
│                                                                                      fixture/team-tools              │
│                                                                                      Freshness: current              │
│                                                                                      Resources: 52                   │
│                                                                                      Installed: 0                    │
│                                                                                      Custom mappings: {}             │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ SHORTCUTS                                                                                                            │
│ Actions: A add · P presets · Shift-I import · X export · Shift-R refresh all                                         │
│ Navigation: F search · S sort · 1–9 select · I Catalog · M Marketplace · ? guide · Q quit                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Unavailable native clients: offer views at 120 × 42

### legacy-screens-offers

```text
        /\_/\       ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)      ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    ) ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /  ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/   Version 5.3.3
 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │  Catalog 5    Marketplace                                                                                          │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
 Search                                                         Client           Marketplace           Sort by
 ╭────────────────────────────────────────────────────────────╮ ╭──────────────╮ ╭───────────────────╮ ╭──────────────╮
 │ Search resources…                                          │ │ All clients▾ │ │ All marketplaces▾ │ │ Default      │
 ╰────────────────────────────────────────────────────────────╯ ╰──────────────╯ ╰───────────────────╯ ╰──────────────╯
 ╭─────────────────────╮  ╭─────────────╮  ╭─────────────────────────────────╮
 │ Back to Marketplace │  │ Reload list │  │ Client / marketplace issues (6) │
 ╰─────────────────────╯  ╰─────────────╯  ╰─────────────────────────────────╯

 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │MARKETPLACE OFFERS                                                            0 results│ DETAILS                    │
 │───────────────────────────────────────────────────────────────────────────────────────┼ ───────────────────────────│
 │  PLUGIN                                                            CLIENTS            │                            │
 │No results. Open Client / marketplace issues for details.                              │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 │                                                                                       │                            │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
 ┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
 │ SHORTCUTS                                                                                                          │
 │ Actions: Esc back · R reload                                                                                       │
 │ Filters: / search · Tab to Client / Marketplace                                                                    │
 │ Navigation: I Catalog · M Marketplace · ↑↓ navigate · Q quit                                                       │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### candidate-screens-offers

```text
Each child in a list should have a unique "key" prop.

Check the render method of `Box`. It was passed a child from NativePluginInventory. See https://react.dev/link/warning-k
eys for more information.
        /\_/\        ██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄
       (=o.o=)       ███▀     ██     ██     ██   ██▄▄██
       /:>^<:\    )  ██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██
      / .| |. \  /   ▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀
      \__|_|__/_/    Version 5.3.3
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│  Catalog 5    Marketplace                                                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
Search: … Client: All (←/→) Marketplace: All (←/→) Sort by: Default (←/→)
[Back to Marketplace] [Reload list (r)]
╭───────────────────────────────────────────────────────────────────╮ ╭────────────────────────────────────────────────╮
│ MARKETPLACE OFFERS                                     0 results  │ │ DETAILS                                        │
│   PLUGIN                                     CLIENTS              │ │ Select an offer to view its details.           │
│ No offers match the current filters.                              │ │                                                │
╰───────────────────────────────────────────────────────────────────╯ ╰────────────────────────────────────────────────╯

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ SHORTCUTS                                                                                                            │
│ Actions: N install · P preview/audit · R reload · Esc back                                                           │
│ Filters: F search · Tab to Client / Marketplace / Sort by                                                            │
│ Navigation: ↑↓ select · Tab focus · I Catalog · M Marketplace · ? guide · Q quit                                     │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```
