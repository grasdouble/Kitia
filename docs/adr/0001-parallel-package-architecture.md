# Build the new package architecture alongside the legacy code

**Status:** Accepted, and carried out. The part that preserves the legacy source after cutover is superseded by [ADR 0002](0002-remove-legacy-application.md): `app/` was removed on 2026-12-29. The rest still applies; the text below is unchanged.

The CLI, TUI, and local Web interface have drifted despite sharing operations, while changing the current package in place makes comparison and regression control harder. Build private packages under root `packages/` beside the legacy implementation, organize them by domain/application/renderer boundary and capability, and share React component source through primitives injected by Ink and the DOM. Put one Node adapter implementation per shared application I/O port in a private `node-adapters` package, assembled by CLI, TUI, and Web server composition roots; keep it inaccessible to `react-ui` and `web/client`. Use the TUI as the local-Web experience reference while allowing the CLI contract to evolve intentionally. Keep legacy source read-only during construction and preserve it after cutover, but integrate private package code into the single public Kitia artifact and verify the packed install outside the workspace before routing production entry points to it.

## Considered options

- Continue refactoring `app/` in place: rejected because the current implementation remains the only reference and feature work can deepen the existing coupling and interface drift.
- Build entirely separate TUI and Web component trees: rejected because it leaves the main parity problem without a shared component source.
- Make shared React components import Ink, DOM, or Node adapter implementations directly: rejected because it couples shared code to a host and risks opposite-interface or browser-to-Node dependencies.

## Consequences

The workspace temporarily contains old and new implementations. The new packages need explicit dependency-graph checks, capability-level contract tests, and package acceptance before cutover. The public package build must include private package code; private runtime dependencies cannot be assumed to exist on npm.
