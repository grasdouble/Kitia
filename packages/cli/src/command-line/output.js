export function writeJson(stream, value) {
  stream.write(`${JSON.stringify(value, null, 2)}\n`);
}

// A failed child process has a numeric code: that is its exit status, not an error code.
export function errorDiagnostic({ code, message }) {
  return { code: typeof code === 'string' ? code : 'CATALOG_ERROR', message };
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
