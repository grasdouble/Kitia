---
name: release-announcement
description: Generate or revise a Kitia release announcement with ready-to-paste English social copy and a matching editable SVG and optimized WebP. Use when asked for a release post, LinkedIn announcement, or announcement graphic for a Kitia version.
---

# Kitia Release Announcement

Produce both the post and the visual for the requested version unless the user asks for only one. If no version is specified, use the latest released version in `packages/kitia/CHANGELOG.md`. Do not publish the post, create a release, or change the changelog.

## Ground the announcement

1. Read the exact version section in `packages/kitia/CHANGELOG.md`. Use `docs/feature-matrix.md`, `docs/cli-contract.md`, or the implementation to resolve ambiguity about interface coverage, command flags, and prerequisites. Read the `engines.node` requirement in `packages/kitia/package.json`; for an older release, use its tagged manifest when available.
2. Review a prior announcement in `docs/announcement/` for voice and visual hierarchy. The `5.2.0` text and SVG are reference examples, not templates whose feature claims should carry forward.
3. Lead with the most meaningful user outcome. Show one realistic before-and-after workflow, then highlight up to three changes. Keep differences between the terminal dashboard, local web interface, and CLI explicit where they matter. Omit internal dependency changes unless they materially affect users.
4. Check the exact release URL, for example with `gh release view "@grasdouble/kitia@<version>" --repo grasdouble/Kitia --json url`. If the release is unpublished, label the announcement as a draft in your handoff and omit the release link rather than inventing one.

## Write the post

Write plain, ready-to-paste English text: one headline, a concrete usage example, optional short feature highlights, version-pinned try commands, relevant links, and a short set of hashtags. Use `npx --yes @grasdouble/kitia@<version>` for the terminal and append ` web` for the local web interface when supported. Distinguish the hosted [terminal demo](https://grasdouble.github.io/Kitia/demo/) from the local web interface. Link to the [project site](https://grasdouble.github.io/Kitia/), [repository](https://github.com/grasdouble/Kitia), and verified release notes as appropriate.

## Design and export the visual

- Use a 4:5 portrait artboard (`viewBox="0 0 800 1000"`, with matching width and height). Use the mascot from `web/public/kitia-mascot.svg`, a dark background, pale blue headline accent, and mint call to action. Keep the version badge and installation command legible at feed size.
- Build the lettering, panels, and artwork as editable SVG elements. Use an accessible `<title>` and `<desc>`. Keep the file self-contained: no external images or fonts, scripts, or embedded bitmap. Use generic font fallbacks.
- Depict the lead workflow rather than repeating the post. Label a simplified product UI `ILLUSTRATED EXAMPLE`; use accurate control names and show only plausible states. Do not present an illustration as a screenshot.
- Save files together in `docs/announcement/<version>/`: `kitia-<version>.txt`, `kitia-<version>.svg`, and `kitia-<version>.webp`. Do not keep a PNG export. When revising, preserve prior releases and update the drafts only for the requested version.
- Export from the repository root with `node .agents/skills/release-announcement/scripts/export-webp.cjs docs/announcement/<version>/kitia-<version>.svg` after installing the workspace dependencies if needed. The exporter rasterizes the SVG directly to a 1600 × 2000 lossless WebP.

## Review before handoff

Read the generated WebP at a feed-like width. Check cropped or overlapping text, contrast, version, command, and whether the visual communicates the same feature as the post. Cross-check the post against the release notes, including link targets and exact command syntax. Hand back links to the text, WebP, and editable SVG. Say whether the announcement is a draft; do not imply publication.
