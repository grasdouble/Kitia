import { createDiagnosticsReport } from '@grasdouble/kitia-domain/diagnostics';

/**
 * @param {{ command?: 'doctor' | 'validate', network?: boolean, scope?: 'project' | 'user', target?: string }} request
 * @param {{ catalogs: { validateAll(): Promise<Array<object>> }, environment: { inspect(options: object): Promise<Array<object>> }, installations: { inspect(options: object): Promise<Array<object>> } }} ports
 */
export async function diagnoseEnvironment(request, { catalogs, environment, installations }) {
  const checks = [
    ...(await catalogs.validateAll()),
    ...(request.command === 'validate' ? [] : await environment.inspect({ network: request.network === true })),
    ...(request.command === 'validate'
      ? []
      : await installations.inspect({ scope: request.scope, target: request.target })),
  ];
  return createDiagnosticsReport({
    command: request.command ?? 'doctor',
    checks,
    ...(request.scope === undefined ? {} : { scope: request.scope }),
    ...(request.target === undefined ? {} : { target: request.target }),
  });
}
