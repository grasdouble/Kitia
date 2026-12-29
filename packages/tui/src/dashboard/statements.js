import { createContext } from 'react';

// What the dashboard says that its host does to keep a change safe. A host that does something else supplies its own.
export const HostStatements = createContext({
  installAudit:
    'Kitia audits the pinned source before every dashboard install; findings or incomplete coverage block it.',
  installSafeguards: 'Normal CLI safeguards apply; --force is not used.',
  readingPlugin: 'Verifying plugin sources…',
});
