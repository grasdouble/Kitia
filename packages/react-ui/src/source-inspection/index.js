import { createElement } from 'react';

function revisionLabel(revision) {
  return `${revision.ref} · ${revision.message}`;
}

export function createSourceInspectionPanel(primitives) {
  const { Section, Heading, Text, Action, File, Finding, List } = primitives;

  return function SourceInspectionPanel({ title, ref, files, audit, revisions, onRevisionSelect, onBack }) {
    return createElement(
      Section,
      null,
      createElement(Heading, { children: title }),
      createElement(Text, null, `Revision: ${ref}`),
      createElement(Text, null, audit.complete ? 'Audit complete' : 'Audit incomplete'),
      createElement(Heading, { children: 'Audit findings' }),
      createElement(
        List,
        null,
        audit.findings.map((finding) => createElement(Finding, { key: finding.code, ...finding })),
      ),
      files.map((file) => createElement(File, { key: file.path, ...file })),
      createElement(Heading, { children: 'Revision history' }),
      createElement(
        List,
        null,
        revisions.map((revision) =>
          createElement(Action, {
            key: revision.ref,
            label: revisionLabel(revision),
            onSelect: () => onRevisionSelect(revision.ref),
          }),
        ),
      ),
      createElement(Action, { label: 'Back', onSelect: onBack }),
    );
  };
}
