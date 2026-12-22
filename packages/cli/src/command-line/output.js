export function writeJson(stream, value) {
  stream.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function createReport(command, { dryRun = false, scope, target } = {}) {
  return {
    schema_version: 1,
    command,
    dry_run: dryRun,
    ...(scope === undefined ? {} : { scope, target }),
    status: 'ok',
    resources: [],
    actions: [],
    warnings: [],
    messages: [],
    errors: [],
  };
}
