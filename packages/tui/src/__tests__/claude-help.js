// Excerpts of what `claude plugin <command> --help` prints (Claude Code 2.1.352): the options Kitia may send.
export const claudeHelp = {
  install: `Usage: claude plugin install|i [options] <plugin>
  --accept-command <sha256>  Accept the marketplace-declared command (a
  --json                     Print one machine-readable result line on stdout
  -s, --scope <scope>        Installation scope: user, project, or local
`,
  update: `Usage: claude plugin update [options] <plugin>
  --accept-command <sha256>  Accept the marketplace-declared command (a
  --json                     Print one machine-readable result line on stdout
  -s, --scope <scope>        Installation scope: user, project, local, managed
`,
  enable: `Usage: claude plugin enable [options] <plugin>
  --json               Print one machine-readable result line on stdout instead
  -s, --scope <scope>  Installation scope: user, project, local (default:
`,
  disable: `Usage: claude plugin disable [options] [plugin]
  --json               Print one machine-readable result line on stdout instead
  -s, --scope <scope>  Installation scope: user, project, local (default:
`,
  uninstall: `Usage: claude plugin uninstall|remove [options] <plugin>
  --json               Print one machine-readable result line on stdout instead
  -s, --scope <scope>  Uninstall from scope: user, project, or local (default:
`,
  'marketplace add': `Usage: claude plugin marketplace add [options] <source>
  --json               Print one machine-readable result line as the last line
  --scope <scope>      Where to declare the marketplace: user (default),
`,
  'marketplace update': `Usage: claude plugin marketplace update [options] [name]
  --json      With a marketplace name: print one machine-readable result line as
`,
  'marketplace remove': `Usage: claude plugin marketplace remove|rm [options] <name>
  --json           Print one machine-readable result line as the last line on
  --scope <scope>  Remove the marketplace declaration from a specific settings
`,
};
