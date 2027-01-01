export const cliHelp = `Usage: kitia [command] [options]

  dashboard                      Open the terminal dashboard (default command)
  web [--no-open]                Open the local Web dashboard
  list | search <query>          Discover catalog resources
  show | preview [<kind>] <id>   Inspect catalog metadata or pinned source
  versions <kind> <id>           Browse catalog source revisions
  inspect <kind> <entry-path>    Audit one installed copy (kitia inspect --help)
  install | update | uninstall   Manage standalone resources or native plugins
  enable plugin | disable plugin Change native plugin activation
  check | doctor | validate      Report inventory, environment or catalog state
  catalog                        Manage catalog configuration and indexes
  collection                     Import or export pinned resource references
  contribute                     Propose a standalone resource or local changes
  plugin                         Manage native plugins and marketplaces (kitia plugin --help)
  migrate                        Inspect or apply inventory format migrations
  self-update [-y, --yes]        Update an eligible global Kitia installation

Catalog kinds: skill, agent, instruction, plugin
Native clients: claude, copilot, omp
Scopes: Project/User for skills and agents; Project-only for instructions.
Native plugin scopes depend on the client and operation.

Discovery: --catalog, --kind, --license, --tag, --status, --json
Inventory: check --scope <project|user> [--target <dir>] [--json]
Diagnostics: doctor [--network] [--json]; validate [--catalog <name>]
Lifecycle: --scope, --target, --ref, --dry-run, --json
Install: --destination <standard|copilot|claude|mistral> (repeat for multiple copies)
Consent: install, update, uninstall -y, --yes (show the review, do not ask; not for native plugins)
Use --target only with Project scope. Use --audit for pinned source or a new installation.

  --version                      Print the running Kitia version
  -h, --help                     Show this help
`;
