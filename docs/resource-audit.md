# Resource text audit

For standalone skills, agents, and instructions, `kitia preview <kind> <id> --audit` and `kitia install <kind> <id> --audit` opt in to deterministic checks of pinned text before preview or installation. Native plugins have a [separate, read-only audit workflow](#catalog-plugins). The checks are local pattern matches; the audit does not execute resource content, contact a scanning service, or make an exhaustive security assessment.

For skills, the audited text is the resource's `SKILL.md` entrypoint. For agents and instructions, it is the pinned Markdown resource file. Auxiliary skill files are not included in this initial audit. Findings identify a rule, file and line, and are warnings rather than a claim that malicious intent has been proven. The CLI writes each one as `WARNING <file>:<line> [<rule>] <message>`, in the review, in the preview, and before the error of a blocked install. Any finding blocks an audited install. Incomplete coverage also blocks installation; preview reports findings and coverage without blocking the preview.

The same gate applies to replacing an already tracked installation with `kitia install … --ref … --audit`: Kitia audits the selected revision before writing any runtime destination or updating the inventory. The native dashboard requests an audit for installs and previews, including selected-revision replacements. A collection signature identifies a signer and verifies integrity; it does not attest to the safety of upstream content or replace this audit.

If an audit blocks an installation, the dashboard's failure dialog shows the
report that blocked it, including coverage, skipped files and reasons, and each
finding's path, line number, rule, and message. Use `PageUp` and `PageDown` when
the report spans multiple pages.

The initial rules flag instruction-override language, requests to disclose hidden prompts or secrets, common credential collection or transfer patterns, destructive shell commands, and download-to-shell execution. Pattern matching can miss malicious behavior and can flag benign text; review the reported source before acting.

The override rule distinguishes a reference to existing ignore rules from a
command to ignore instructions. The disclosure rule recognizes explicit
prohibitions, including the final item of a negated list split across adjacent
lines. These are narrow heuristics; independent requests and conditional
disclosures can still be flagged.

The scanner processes at most 500 UTF-8 text files, each at most 1 MiB. Invalid UTF-8 and over-limit files are explicitly reported as skipped. Coverage reports discovered and analyzed files, skipped paths and reasons, and whether coverage is complete. A complete report with no matches means only that no configured rule matched the analyzed text; it is not a safety guarantee. No resource content is described as safe by this audit.

## Catalog plugins

`kitia preview plugin <id> --catalog <catalog> --audit`
scans the plugin package at the indexed commit. With `--ref` or `--version`,
it scans the selected historical revision instead. It also flags scripts,
executable files, and declarations of hooks, servers, extensions, or
dependencies. A declaration is a review signal, not proof of malicious
behavior. The preview analyzes at most 128 text files, up to 256 KiB per
file and 2 MiB of file contents in total. Binary files, symlinks, submodules,
and files over these limits are not analyzed. Kitia never installs or runs
the package or its dependencies during inspection.

Unlike an audited standalone installation, native plugin installation is
not gated by a preview report: the selected client controls installation
and may use a different revision. Marketplace overrides and external files
are not part of this package audit. The dashboard requests the audit when
previewing a plugin from Add or Marketplace.

See the [native plugin guide](native-plugins.md#preview-versions-and-installation-are-separate)
for what the indexed commit, version label, and native offer each control.
