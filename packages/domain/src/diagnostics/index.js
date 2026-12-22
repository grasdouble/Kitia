function diagnosticsFor(checks, status) {
  return checks
    .filter((check) => check.status === status)
    .map((check) => ({
      code: check.code ?? `${check.id.toUpperCase()}_${check.status.toUpperCase()}`,
      message: check.message,
    }));
}
function reportStatus(errors, warnings) {
  if (errors.length) return 'error';
  if (warnings.length) return 'attention';
  return 'ok';
}
function reportChecks(checks) {
  return checks.map(({ id, status, message }) => ({ id, status, message }));
}
export function createDiagnosticsReport({ command = 'doctor', checks = [], scope, target, messages = [] }) {
  const warnings = diagnosticsFor(checks, 'warning');
  const errors = diagnosticsFor(checks, 'error');
  return {
    schema_version: 1,
    command,
    dry_run: false,
    ...(scope === undefined ? {} : { scope }),
    ...(target === undefined ? {} : { target }),
    status: reportStatus(errors, warnings),
    resources: [],
    actions: [],
    warnings,
    messages,
    errors,
    checks: reportChecks(checks),
  };
}
