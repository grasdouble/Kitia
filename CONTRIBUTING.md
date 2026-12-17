# Contributing

Contributions improve Kitia's CLI, catalog integrations, documentation, and resource lifecycle. Kitia does not maintain AI resource bodies or a built-in catalog; resource content remains in upstream repositories.

## Development

Kitia requires Node.js 26 or newer and pnpm 12.23.0. Install dependencies and run the standard checks:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @grasdouble/kitia run validate
pnpm test
pnpm --filter @grasdouble/kitia run test:package-smoke
```

`pnpm dev` starts Vite on all network interfaces and prints both localhost and LAN URLs. The development server is accessible to other devices on the local network; use `pnpm dev --host 127.0.0.1` to restrict access to this machine.

`pnpm test` runs documentation tests, no-emit type tests, CLI tests, and website component tests. For CLI or machine-readable output changes, preserve the [CLI compatibility contract](docs/cli-contract.md) and run `pnpm --filter @grasdouble/kitia run test:contract`.

Use synthetic repositories and fixtures for catalog tests; do not rely on live repositories. Integration and executable-contract tests remain under `app/test/`; focused CLI, core, and TUI source tests are colocated under `app/src/{cli,core,tui}/**/__tests__/` and run after the integration tests in `pnpm --filter @grasdouble/kitia run test`. Production TypeScript is checked with `strict: true` by the default project and build. Type-only tests under `app/src/**/__tests__/**/*.ts` and `app/src/**/__tests__/**/*.mts` are checked separately, without emitting files, by `pnpm --filter @grasdouble/kitia run typecheck:tests`. Catalog discovery and dashboard filtering has focused coverage in `app/src/tui/__tests__/dashboard-filters.test.js`. Inventory migration behavior is covered by `app/test/migrations.test.js`; when changing migrations, verify files dropped from an older inventory remain discoverable as unmanaged artifacts.

Dashboard interaction tests must wait for a complete synchronized frame showing the destination screen and the dismissed modal's absence before sending the next key. A background heading, output-length increase, or negative-only predicate can match an animation repaint or an incomplete frame while a standalone Escape is still being decoded. Loading frames precede operation execution; synchronize dispatch assertions with an explicit signal from the operation handler rather than assuming that visible progress means it has run.

The Termless dashboard test runs in CI on Ubuntu with Node.js 26. Run it locally with Node.js 26 or newer:

```sh
pnpm --filter @grasdouble/kitia-web run test:termless
pnpm --filter @grasdouble/kitia-web run screenshots:update:termless
```

GitHub Pages regenerates the dashboard screenshots after installing dependencies
and before building the site. The generator uses the checked-out package version.
If either capture is incomplete, it writes review-only drafts, leaves the existing
images untouched, and exits with an error so deployment stops. A successful
deployment bundles the regenerated images without committing them back to Git.

The local web screenshot uses the real app in dark mode and the same synthetic showcase catalog.
To regenerate it locally after installing workspace dependencies:

```sh
pnpm --filter @grasdouble/kitia run build
pnpm --filter @grasdouble/kitia-web exec playwright install --only-shell chromium
pnpm --filter @grasdouble/kitia-web run screenshots:update:local-web
```

GitHub Pages regenerates this image too, reusing the app build from the dashboard capture. The Chromium download is only needed for screenshot generation, not for the website build or the published Kitia package.

The private workspace root (`kitia-workspace`) owns orchestration scripts; the published Kitia package is `app/` (`@grasdouble/kitia`), and the private website package is `web/` (`@grasdouble/kitia-web`). Use `pnpm build` for the workspace build, or target a package directly with `pnpm --filter @grasdouble/kitia run build` or `pnpm --filter @grasdouble/kitia-web run build`. Kitia output goes to `app/dist/` and website output to `web/dist/`. The website consumes the Kitia workspace's live source and changelog, so its build and development server do not require an app build first.

`app/src/web` contains the local HTTP server and React client shipped with the Kitia package. Use `pnpm app:dev web --no-open` to build and start a local session; use the printed private URL. Vite bundles the client into `app/dist/web/client` at build time. The public site and its demos do not use the local server.

Terminal TypeScript uses static `import` and `export`. NodeNext keeps the entry point and CLI modules as CommonJS `.js` output and emits ESM `.mjs` for `.mts` sources where needed. Use `import()` at intentional lazy boundaries, such as loading the command graph only when running the regular CLI.

Client-side routes live in `web/src/router.tsx` and render through the persistent `App` layout. Use TanStack Router `Link` for internal page links; external URLs and screenshot links remain native anchors. The homepage section handler uses `router.navigate` with automatic hash scrolling disabled so its controlled animation owns the scroll. Route heads own titles and metadata; do not duplicate them in HTML entrypoints. Keep the static HTML entrypoints for `/`, `/demo`, `/docs`, and `/changelog` at their deployed paths for GitHub Pages direct visits and reloads. Verify route transitions, Back/Forward, deep links, terminal cleanup, and route page views without hash-only duplicates.

`pnpm --filter @grasdouble/kitia-web run test` uses Node's `development` export condition so TanStack Router can distinguish client-side JSDOM fixtures from server-rendered tests.

Homepage section links live in `web/src/HomePage.tsx`: a sticky sidebar on wide screens and a sticky horizontal block below the header on smaller screens. `web/src/sectionScrolling.ts` provides an interruptible 800ms eased transition, respects reduced motion, and preserves sticky-header offsets. The shared header is reserved for pages and external links. When changing section anchors or layout, verify active-section tracking, unobscured anchor destinations, animation cancellation, and keyboard/mobile navigation; section navigation must not appear on the demo or changelog pages.

The website's `/demo` page mounts the shared Ink dashboard in a browser terminal, using the same screen components, layout, modals, and mouse and keyboard controls as the local TUI. Run `pnpm dev` to explore it; click dashboard controls inside the terminal or use the keyboard and on-page key buttons.

The browser Ink plugin injects Node compatibility bindings into modules that reference them, after Vite's development prebundle. Keep this injection out of Rolldown's prebundle so the process shim does not run before its own dependencies initialize. After changing the plugin, open `/demo` with a cold Vite cache (`pnpm dev --force`) as well as a production preview.

The TUI dashboard keeps global input priority and layout composition in `app/src/tui/dashboard.mts`. Shared business logic is organized by domain under `app/src/core`; operations and domain contracts belong there, while CLI/TUI modules own user interaction and presentation. Catalog index reading, validation, and unavailable-catalog policy live together in `catalogs/indexes.ts`. Inventory readers, discovery, checks, persisted inventory records, versioning, and the persisted inventory path live in `inventory/`; `diagnostics/doctor.ts` owns read-only environment checks. Inventory may use installation file-safety and atomic inventory-recording primitives, and resource revision reads; it does not call installation lifecycle/mutation or delegated skill-installation APIs. Installation lifecycle and file/resource mutations live in `installations/`. Callers hold the target operation lock across mutation preparation through recording, with no nested lock; this operation lock is distinct from the persisted inventory file path. Keep core modules used by the browser Node-free; import browser-safe types directly rather than through a native/global barrel. CLI adapters own command parsing and result formatting. `cli/commands.ts` intentionally uses `tui/terminal.ts` for CLI tables/selections and launching the Ink dashboard; keep renderer/bootstrap dependencies there rather than moving presentation into domain modules.

`app/src/application` shares native operations across interactive frontends. Its worker owns catalog mutations and resource lifecycle calls, while the TUI owns terminal formatting and clipboard writes. Shared inspection results carry file contents, tree entries, and audit facts without embedding terminal presentation. Browser demos still use only their own fixtures, not the native worker.

Only the demo's operation handlers use in-memory fixtures: lifecycle actions, source previews, revision selection, and catalog management never contact GitHub or modify local files. Fixtures cover skills, agents, and instructions; instructions remain project-only, while skills and agents support project and user scope independently. Reset or reload restores the fixtures. Audit text explicitly identifies the simulation; real repository access, filesystem safety checks, and security audits require the installed CLI/TUI. Shared TUI color roles and the screenshot/xterm ANSI palette live in `app/src/tui/colors.ts`; `web/src/components/demo/terminalTheme.ts` resolves those roles for CSS without a separate browser semantic theme. Page surfaces and borders use the site's CSS tokens. No server process is required for the deployed demo.

Use the [dashboard-demo-maintenance skill](https://github.com/grasdouble/Kitia/blob/main/.agents/skills/dashboard-demo-maintenance/SKILL.md) when changing the demo or TUI behavior that affects it. It covers shared-renderer parity, fixture contracts, browser lifecycle, route preservation, and focused verification.

The public demo exposes Inventory, Catalog, and Marketplace tabs, but
Marketplace explicitly reports that native marketplace access is unavailable.
There are no native marketplace fixtures and no connection to native clients.
Native plugin inventory and mutations are excluded from the demo. Verify them
with isolated client configuration and controlled executable fixtures; never
install or run third-party plugins for verification.

The browser demo does not check the package registry or offer Kitia self-update. Verify that flow in the native dashboard with an isolated global npm or pnpm installation.

The public demo does not offer catalog or plugin marketplace contribution:
creating GitHub pull requests requires the native CLI, dashboard, or local web
session and an authenticated GitHub CLI. Verify plugin contribution previews and
submission safeguards against isolated repository and GitHub API fixtures.

## Versioning and releases

Use [Changesets](https://github.com/changesets/changesets) for user-facing package changes:

```sh
pnpm exec changeset
```

Select the Kitia package, `@grasdouble/kitia`, and the smallest appropriate `patch`, `minor`, or `major` bump. Do not edit package versions or `app/CHANGELOG.md` manually for routine releases.

Write each non-empty Changeset as one short description followed by detail bullets indented by exactly two spaces:

```md
---
"@grasdouble/kitia": minor
---

Short description
  - Detail 1
  - Detail 2
```

CI checks this writing format, validates Changesets metadata and package references with `pnpm exec changeset status`, and uses Lufa's `check-changesets` action in `workspace` mode to verify pull-request coverage for changed child packages. A non-empty Changeset must name the published package. The private workspace root and private website package are not versioned or tagged by Changesets. For repository-only changes or private-workspace changes that do not need a package release, create an empty no-bump Changeset with `pnpm exec changeset add --empty`; an optional `--message "..."` is allowed and exempt from the body format. The empty Changeset explicitly covers changed package files without requesting a release.

On pushes to `main`, the pinned Changesets release workflow opens or updates a version pull request. Merging it updates the package version and changelog, publishes to npm with provenance, pushes the matching version tag, and creates a GitHub Release. Use pnpm for repository dependencies and scripts; publishing remains through npm.

### Dependabot

The [central Lufa-CICD reviewer](https://github.com/grasdouble/Lufa-CICD/actions/workflows/dependabot-reviewer.yml)
handles stable direct npm patches and minors at `1.0.0` and above, and only
stable patches on `0.x`. GitHub Actions updates remain manual. Auto-merge
requires the exact app-approved commit, successful workflow lint and CI
on all three platforms, and the Changesets check.

Enable the pilot only after the shared workflow and updated `dependabot-changeset-v1`
are published. Make `LUFA_CI_SECRET_DEPENDABOT` available to Kitia as a
Dependabot secret with contents write access to Kitia; do not copy the central
reviewer app key. The generator bumps only `@grasdouble/kitia` and creates an
empty no-bump Changeset when only a private workspace manifest changed.

After CI passes on the onboarding changes, create the [main ruleset](https://github.com/grasdouble/Kitia/blob/main/.github/rulesets/main.yml):

```sh
ruby -rjson -ryaml -e 'puts JSON.generate(YAML.safe_load(File.read(ARGV.fetch(0))))' .github/rulesets/main.yml \
  | gh api --method POST repos/grasdouble/Kitia/rulesets --input -
```

Update the existing ruleset on later changes instead of creating another one.
To pause auto-merge, disable `Global:Tools:Dependabot:merge`. A successful
automatic squash explicitly starts `Release to npm` on `main` without a
version, because a `GITHUB_TOKEN` push does not trigger the normal push run.

### First npm publication

The first publication is a one-time manual bootstrap from a trusted checkout, not a local installation. Use an npm account authorized to publish for the `grasdouble` organization. Run this from the repository root; the first command changes to the published Kitia package so you do not publish the private workspace root. `app/package.json` configures public npm access:

```sh
cd app
npm login --registry=https://registry.npmjs.org
npm publish
```

After publication, install the published CLI from any directory with `npm install --global @grasdouble/kitia`, or run it without a global install with `npx --yes @grasdouble/kitia <command>`.

From the workspace root, run `pnpm app:dev` to build the local CLI and open the dashboard. Pass a CLI command to run it instead, for example `pnpm app:dev --help`. The script rebuilds on each invocation; it does not watch files.

npm requires account 2FA or a granular token with 2FA bypass for publishing. New TOTP enrollment is not supported; configure a security key (such as Touch ID or a hardware key) in the npm account's **Two-Factor Authentication** settings and keep the recovery codes safe. Set the account to protect writes (`auth-and-writes`). See [npm's 2FA setup guide](https://docs.npmjs.com/configuring-two-factor-authentication/).

After the package exists, configure its npm **Trusted Publisher** under **Settings → Trusted Publisher → GitHub Actions**:

- Organization or user: `grasdouble`
- Repository: `Kitia`
- Workflow filename: `npm-publish.yml` (filename only)
- Environment: leave unset
- Allowed action: enable direct `npm publish`

The workflow publishes through GitHub Actions OIDC; no npm token is stored in GitHub. It installs npm CLI 11.5.1 or newer, which is required for npm trusted publishing.

### GitHub Packages mirror

After Changesets publishes `@grasdouble/kitia` to npmjs.org, the release workflow
mirrors that exact tarball to `https://npm.pkg.github.com` using its GitHub token.
npmjs.org remains the public distribution channel and the source of provenance.
A mirror failure does not undo the npmjs.org release.

To mirror an already-published version or retry a failed mirror, run **Release to
npm** manually on `main` and provide the version without a `v` prefix:

```sh
gh workflow run npm-publish.yml --ref main -f version=4.1.0
```

A manual run with a version does not publish to npmjs.org. Mirroring an older version does not
move the GitHub Packages `latest` tag. After the first mirror, verify the package
is linked to `grasdouble/Kitia` and that the intended users and repositories have
read access in GitHub Packages settings.

If your user `.npmrc` already routes `@grasdouble` to GitHub Packages, the usual
`npm install --global @grasdouble/kitia` command uses the mirror. Otherwise,
configure the scope and authenticate with a classic GitHub token with
`read:packages` (even for public packages):

```sh
npm login --scope=@grasdouble --registry=https://npm.pkg.github.com --auth-type=legacy
npm install --global @grasdouble/kitia
```
