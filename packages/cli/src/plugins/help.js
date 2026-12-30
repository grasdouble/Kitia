export const pluginHelp = `Usage:
  kitia plugin list [--client <claude|copilot|omp>] [--json]
  kitia plugin marketplace list [--client <client> | --include-discovered] [--json]
  kitia plugin marketplace browse <name> --client <client> [--json]
  kitia plugin marketplace add <source> --client <client> [--client <client> ...]
  kitia plugin marketplace update <name> --client <client>
  kitia plugin marketplace remove <name> --client <client>
  kitia plugin <install|update|enable|disable|uninstall> <plugin> --client <client> [--scope <scope>]
  kitia plugin contribute add <directory> --client <client> --marketplace <name> --destination <repository-path> [--preview-only]
  kitia plugin contribute update <directory> --client <client> --marketplace <name> --plugin <name> [--preview-only]
  kitia install plugin <name|name@marketplace> --client <client> [--catalog <catalog>] [--scope <scope>]
  kitia <update|uninstall|enable|disable> plugin <name@marketplace> --client <client> [--scope <scope>]
  kitia check --kind plugin [--client <client>] [--scope <scope>] [--json]

Clients: claude, copilot, omp. A mutation asks for a confirmation in an interactive terminal.
`;

export const wantsHelp = (args) => args.includes('--help') || args.includes('-h');
