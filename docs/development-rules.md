# Development Rules for the Package Architecture

These rules apply to code under `packages/*`. The legacy implementation in `app/` and the public website in root `web/` are read-only; only `app/` is a behavior reference for the CLI, TUI, and packaged local Web interface. The public website is out of scope for these rules. Only a task explicitly scoped to that change may touch package metadata, build wiring, or dispatch entry points, and it must not rewrite or delete legacy implementation files.

## Package boundaries

The package graph is:

```mermaid
flowchart TD
  Kitia["kitia composition point"]
  Domain["domain"]
  Application["application"]
  NodeAdapters["node-adapters"]
  ReactUI["react-ui"]
  CLI["cli"]
  TUI["tui and Ink host"]
  WebServer["web/server on Node"]
  WebClient["web/client in browser"]
  Application --> Domain
  NodeAdapters --> Application
  NodeAdapters --> Domain
  CLI --> Application
  CLI --> Domain
  CLI --> NodeAdapters
  TUI --> Application
  TUI --> Domain
  TUI --> NodeAdapters
  TUI --> ReactUI
  WebServer --> NodeAdapters
  Kitia -->|"command-line"| CLI
  Kitia -->|"dashboard"| TUI
  Kitia -->|"server"| WebServer
  TUI -. "dashboard session runner, injected at runtime" .-> WebServer
```

This graph shows the current internal dependencies, as the imports in each package's `src/` (excluding `__tests__/`) and its `package.json` declare them. `domain`, `application`, and `react-ui` have no direct Node built-in dependencies; `application` owns use cases and port contracts and depends on domain. `react-ui` has no internal dependency. `node-adapters` implements each shared Node I/O port once and depends on `application` and `domain`. CLI and TUI assemble those implementations; interface-specific terminal and browser interaction remains local. The Web server imports only `node-adapters`, and the `web` package has separate Node server and browser client entry graphs; `web/client` imports no internal package. `domain`, `application`, `react-ui`, and `web/client` must not import `node-adapters` or Node built-ins. `react-ui` holds the state of the dashboard and receives the components that draw it from the TUI, its only host. CLI, TUI, and Web must not depend on one another; `packages/kitia` is the composition point that wires them together. `kitia web` shows the TUI all the same: `packages/kitia` imports the CLI, TUI, and Web entry points and gives the Web server a function that runs the TUI dashboard session on the streams it receives, so the Web server never imports the TUI. The checker additionally permits `web/server` to import `application` and `domain`, and `web/client` to import `react-ui`, which the current code does not use.

Only the user-facing Kitia package is published. All other packages under `packages/*` are private workspace packages. The published distributable must include the code from private packages; it must not rely on private runtime dependencies that are unavailable from npm.

Imports crossing package boundaries MUST use the dependency's exported package-name subpath (for example, `@grasdouble/kitia-domain/catalogs`), never a relative path into another package's `src/`. Declare every cross-package import as a workspace dependency in the importing package's manifest. Relative imports are reserved for modules within the same package.

Import every value from the package that defines it. A production module MUST NOT re-export another package's export, whether directly, after importing it, or through a constant alias, and MUST NOT wrap it in a function that only forwards its arguments. A function around an imported one is justified when it adds behavior, such as validation, defaults, formatting, or dependency wiring. A capability's `index.js` may export its own package's modules: it is that package's entry point.

## Organizing code

Organize modules by capability inside each package, for example `inventory/`, `catalogs/`, `plugins/`, `installations/`, and `inspection/`. Keep rules in the domain capability, use cases and port contracts in the matching application capability, and shared Node I/O implementations in the matching `node-adapters` capability. Keep renderer-specific interaction in the CLI, TUI, or Web capability. Thin Node composition roots assemble application ports; the Web server and browser client remain distinct subgraphs.

Do not create a catch-all `utils/` directory, a package per widget, or a file split based only on line count. Keep one coherent responsibility per module. When a file starts coordinating multiple capabilities or mixes transport, presentation, and mutation policy, split it by responsibility and capability. File size is a review signal; it is not the primary architectural rule.

Do not import or re-export implementation from legacy `app/` or `web/` into `packages/*`, including relative paths, aliases, type-only imports, dynamic imports, or re-exports. Legacy source may be read to understand behavior. Implement the agreed target contract in the new architecture rather than copying legacy modules. A duplication detector may report similarities for human review but is not, by itself, a correctness gate.

## Unit tests

Unit tests MUST live in a `__tests__/` directory adjacent to the source module under test. Package tests belong under `packages/<package>/src/<capability>/__tests__/`; split unit tests that exercise different modules or separate Web client/server modules so each test stays beside its target. Preserve cross-module behavior that must verify a real boundary as an explicitly named integration test (`*.integration.test.*`) in the `__tests__/` directory beside its primary orchestration module; do not replace the real boundary with test doubles. Repository tooling unit tests belong in `scripts/__tests__/`. Do not keep package-root `test/` mirrors.

Architecture import restrictions apply to production modules. Files under `__tests__/` may import Node built-ins required by the test runner, but cross-package imports in tests must still use package names and obey the dependency graph.

Documentation validation tests remain in `docs/test/` because they validate repository documentation as a whole rather than one source module. Legacy `app/test/` and public `web/test/` remain unchanged because `app/` and `web/` are read-only; they are not covered by the package test rule above.

## Functional design

Keep domain rules and deterministic transformations pure where practical. Declare shared effect ports in `application`; implement each shared Node filesystem, process, and network adapter once in `node-adapters`. CLI, TUI, and the Web server composition root assemble those ports. Keep terminal and browser interaction adapters in their interface packages. Do not claim that effectful orchestration is pure; keep its decisions small and testable.

Prefer named predicates and small decision functions to nested conditional trees. New production functions have a maximum cyclomatic complexity of 8 and maximum nesting depth of 2. Exceptions require a short rationale and separate review. There is no arbitrary maximum line count per file or function; decomposition is based on responsibilities and capabilities.

## Cross-interface behavior

The local Web interface shows the TUI itself, drawn by xterm.js. Build a screen, an action, or a text once, in the TUI. `packages/web` owns only what surrounds it: the session, its transport, and the page. Test the dashboard through the TUI, and in the browser only what the page adds or could break: access, keys, mouse, colors, size, reload, another page, and the end of the session.

The CLI keeps its own interaction contract and may add, change, or remove commands when target scenarios justify it. Such changes must be intentional, tested, documented, and versioned. All three interfaces must use the same applicable domain rules and application use cases.

## Automated architecture gates

`pnpm-workspace.yaml` and the root Oxfmt `format` glob must include `packages/*`. A change to this configuration must not change `app/` or `web/` implementation code.

CI must enforce the package dependency graph and forbidden legacy/interface imports. In production files, the same checker rejects these forms of re-exporting another `@grasdouble` package: `export … from` and `export * from`; exporting an imported name, including as the default export; and exporting a constant that is an imported name, a member of a namespace import, or a name destructured from one. It does not detect functions that only forward their arguments, objects that group imported values, or constants that read a member of an imported object: check these in review. Tests of the architecture checker must include negative fixtures for ordinary imports, `import type`, dynamic imports, and re-exports. They must prove that `domain`, `application`, `react-ui`, and `web/client` cannot import `node-adapters` or Node built-ins. Test the guardrail itself; a rule with no failing fixture is not considered verified. Any change to a rule, threshold, exclusion, or guardrail contract test needs an explicit rationale and independent review.

Coverage instrumentation must include every production source file in a package, including files not imported by tests. The accepted line/branch thresholds are 90%/85% for `domain` and `application`, and 80%/70% for `node-adapters`, `react-ui`, `cli`, `tui`, and `web`. CI must enforce these thresholds.

CI must also check for newly introduced secrets and vulnerable dependencies. New findings block the change; findings already present in untouched legacy code are tracked separately and do not silently become blockers for work in `packages/*`. Complexity and nesting gates apply to new production code.

## Formatting and package acceptance

The root format script must include all supported source files under `packages/*`; run the formatter on only modified supported files. Keep package boundaries independent of the public website in `web/`.

Before a release, create the public Kitia package tarball with `pnpm pack`, install it outside the workspace, and exercise the CLI, TUI, and local Web packaged paths. Workspace-only success is not package acceptance.
