function findingLine({ severity = 'warning', path, line, code, message, reason }) {
  const place = path ? ` ${path}${line ? `:${line}` : ''}` : '';
  return `${severity.toUpperCase()}${place} [${code}] ${message ?? reason ?? ''}`.trim();
}

/** What an audit found, with the rule, the file, the line and the message, then what it left out. Not escaped. */
export function auditLines({ findings = [], skipped = [] }) {
  return [...findings.map(findingLine), ...skipped.map(({ path, reason }) => `Skipped ${path}: ${reason}`)];
}
