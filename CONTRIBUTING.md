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

`pnpm test` runs documentation tests, the tests of every package, and website tests that need no browser. For CLI or machine-readable output changes, preserve the [CLI compatibility contract](docs/cli-contract.md) and run `pnpm --filter @grasdouble/kitia run test:contract`.

Use synthetic repositories and fixtures for catalog tests; do not rely on live repositories. New implementation tests live next to their source under `packages/`. The public package's executable contract tests live in `packages/kitia/test/contract/`; run `pnpm --filter @grasdouble/kitia run test:cutover` to pack and install the tarball outside the workspace and exercise the CLI, terminal dashboard, and local Web interface.

Dashboard interaction tests must wait for a complete synchronized frame showing the destination screen and the dismissed modal's absence before sending the next key. A background heading, output-length increase, or negative-only predicate can match an animation repaint or an incomplete frame while a standalone Escape is still being decoded. Loading frames precede operation execution; synchronize dispatch assertions with an explicit signal from the operation handler rather than assuming that visible progress means it has run.

The website has two sets of tests. `pnpm web:test` covers its pages, the samples of its demo, and what its bundle contains. `pnpm web:test:site` builds the site and drives it in a browser, on a desktop and a phone size: it needs Chromium, or `KITIA_BROWSER_CHANNEL=chrome` to use an installed Google Chrome. CI runs both, the second on Ubuntu only. The dashboard itself is tested in `packages/tui`.

The screenshots of the website come from the built Kitia package, as `kitia web` shows it, over sample files in a temporary home. The network and the plugin clients of the machine cannot be reached. To update them:

```sh
pnpm --filter @grasdouble/kitia-web exec playwright install --only-shell chromium
pnpm web:screenshots:update
```

No image is replaced unless every screen shows what it must. Look at each one before you commit it. GitHub Pages runs the same command before it builds the site, without committing the images back to Git.

The private workspace root (`kitia-workspace`) owns orchestration scripts. The only published npm package is `packages/kitia/` (`@grasdouble/kitia`); its build output is `packages/kitia/dist/`. The other packages under `packages/` are private, and their code is bundled into it. The legacy application that `packages/` replaced is no longer in the tree: Git keeps it, up to commit `ad55d82`. The private website package (`web/`, `@grasdouble/kitia-web`) builds to `web/dist/`. Its demo runs the dashboard of `packages/tui` from source, and its release notes read the public package changelog. Neither requires a build of Kitia first.

`packages/web/` contains the local HTTP server and the xterm.js page that show the terminal dashboard in a browser. It does not import the dashboard: `packages/kitia/src/package-entry.mjs` gives the server a function that runs one. Use `pnpm app:dev web --no-open` to build and start a local session; use the printed private URL. Vite bundles the page into `packages/kitia/dist/local-web/` at build time. The demo of the public site has no server: it only shares the terminal of the page, `packages/web/src/client/terminal/terminal.js`.

The packages are JavaScript ES modules with static `import` and `export`; only the executable, `packages/kitia/src/package-bin.cjs`, is CommonJS. Use `import()` at intentional lazy boundaries, such as loading an interface or a command only when it runs.

Client-side routes live in `web/src/router.tsx` and render through the persistent `App` layout. Use TanStack Router `Link` for internal page links; external URLs and screenshot links remain native anchors. The homepage section handler uses `router.navigate` with automatic hash scrolling disabled so its controlled animation owns the scroll. Route heads own titles and metadata; do not duplicate them in HTML entrypoints. Keep the static HTML entrypoints for `/`, `/demo`, `/docs`, and `/changelog` at their deployed paths for GitHub Pages direct visits and reloads. Verify route transitions, Back/Forward, deep links, terminal cleanup, and route page views without hash-only duplicates.

The public site measures its audience with [Patoune](https://patoune.grasdouble.fr), which needs no consent banner: each HTML entrypoint loads its script with the key `kitia`, and the footer link marked `data-patoune-privacy` opens its privacy window. It records one view per path, without query or hash, and records no clicks.

`pnpm --filter @grasdouble/kitia-web run test` uses Node's `development` export condition so TanStack Router can distinguish client-side JSDOM fixtures from server-rendered tests.

Homepage section links live in `web/src/HomePage.tsx`: a sticky sidebar on wide screens and a sticky horizontal block below the header on smaller screens. `web/src/sectionScrolling.ts` provides an interruptible 800ms eased transition, respects reduced motion, and preserves sticky-header offsets. The shared header is reserved for pages and external links. When changing section anchors or layout, verify active-section tracking, unobscured anchor destinations, animation cancellation, and keyboard/mobile navigation; section navigation must not appear on the demo or changelog pages.

The `/demo` page of the website runs the real dashboard, `packages/tui/src/dashboard/session.js`, in the terminal that `kitia web` uses. Run `pnpm dev` to explore it. `session.js` does no I/O of its own: its host supplies the actions, the plugin clients, and the contributions. `launch.js` is the host for Node, and `web/src/components/demo/demoHost.ts` the one for the demo. No module that `session.js` reaches may import `node-adapters`; a test of the website checks its bundle.

The browser Ink plugin injects Node compatibility bindings into modules that reference them, after Vite's development prebundle. Keep this injection out of Rolldown's prebundle so the process shim does not run before its own dependencies initialize. After changing the plugin, open `/demo` with a cold Vite cache (`pnpm dev --force`) as well as a production preview.

The TUI dashboard keeps its session, global input priority, and layout composition in `packages/tui/src/dashboard/`. Shared code is organized by capability: rules in `packages/domain`, use cases and the ports they need in `packages/application`, and one Node implementation of each shared port in `packages/node-adapters`. The CLI and TUI own user interaction and presentation. In `node-adapters`, `catalogs/` reads, validates, and refreshes catalog indexes; `inventory/` finds installed and unmanaged copies; `diagnostics/` holds the read-only checks; and `installations/` changes installed files and records them. An installation holds the operation lock of its target from preparation through recording, with no nested lock; this operation lock is distinct from the persisted inventory file. Keep `domain`, `application`, and `react-ui` free of Node, because a browser runs them too. The [development rules](https://github.com/grasdouble/Kitia/blob/main/docs/development-rules.md) give the full package graph.

`packages/application` shares its operations across the interfaces, while the TUI owns terminal formatting. Shared inspection results carry file contents and audit facts without embedding terminal presentation.

The demo runs the use cases of `packages/application` over sample data in the memory of the page. It never contacts GitHub, reads or changes a file, starts a plugin client, or runs an audit, and says so: above the terminal, in the audit report, and in the result of each plugin change and pull request. Its only real effect is the clipboard, when the user copies. Reset or reload starts again from the samples in `web/src/components/demo/demoData.ts`, which the screenshots use too. It offers no update of Kitia.

The dashboard needs 140 columns by 50 rows. The page shrinks its font to fit, down to 8 pixels. Below 768 pixels wide it shows a screenshot and says why, without downloading the terminal.

Use the [dashboard-demo-maintenance skill](https://github.com/grasdouble/Kitia/blob/main/.agents/skills/dashboard-demo-maintenance/SKILL.md) when changing the demo or TUI behavior that affects it. It covers shared-renderer parity, fixture contracts, browser lifecycle, route preservation, and focused verification.

The demo proves nothing about real files, clients, or GitHub. Verify those with isolated client configuration, repositories, and controlled executable fixtures; never install or run third-party plugins for verification.

## Versioning and releases

Use [Changesets](https://github.com/changesets/changesets) for user-facing package changes:

```sh
pnpm exec changeset
```

Select the Kitia package, `@grasdouble/kitia`, and the smallest appropriate `patch`, `minor`, or `major` bump. Do not edit package versions or `packages/kitia/CHANGELOG.md` manually for routine releases.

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

Never name a private package in a Changeset, not even beside `@grasdouble/kitia`: `changeset version` never removes a Changeset that names only private packages, and fails on one that mixes both, so the release workflow cannot publish. `pnpm changeset:format` rejects both. A website-only change therefore takes an empty Changeset; the site is deployed with the next release, or by running **Deploy GitHub Pages** manually.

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

The first publication is a one-time manual bootstrap from a trusted checkout, not a local installation. Use an npm account authorized to publish for the `grasdouble` organization. Run this from the repository root; the first command changes to the published Kitia package so you do not publish the private workspace root. `packages/kitia/package.json` configures public npm access:

```sh
cd packages/kitia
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
