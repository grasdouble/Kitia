import { diagnoseEnvironment } from '@grasdouble/kitia-application/diagnostics';

function humanOutput(report) {
  const title = `${report.command[0].toLocaleUpperCase()}${report.command.slice(1)}`;
  const checks = report.checks.map(({ id, status, message }) => `${status.toLocaleUpperCase()} ${id}: ${message}`);
  return [`${title}: ${report.status}`, ...checks].join('\n') + '\n';
}
export async function runDiagnosticsCommand(request, ports) {
  const report = await diagnoseEnvironment(request, ports);
  return {
    report,
    output: request.json === false ? humanOutput(report) : `${JSON.stringify(report)}\n`,
    exitCode: report.status === 'error' ? 1 : report.status === 'attention' ? 2 : 0,
  };
}
