import { createSourceInspectionPanel } from '@grasdouble/kitia-react-ui/source-inspection';
import { createElement, useState } from 'react';

function sourceFileIcon(path, kind, expanded) {
  if (kind === 'directory') return expanded ? 'Folder open' : 'Folder closed';
  if (kind !== 'file') return 'Action';
  const extension = path.split('.').at(-1).toLowerCase();
  return { md: 'Markdown', json: 'JSON', yml: 'YAML', yaml: 'YAML', txt: 'Text' }[extension] ?? 'File';
}

export async function loadInstalledInspection(id, scope, fetcher = globalThis.fetch) {
  const query = new URLSearchParams({ id, scope });
  const response = await fetcher(`/api/source-inspection/installed?${query}`);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `Installed inspection failed: ${response.status}`);
  return result;
}

const SourceInspectionPanel = createSourceInspectionPanel({
  Section: 'section',
  Heading: 'h2',
  Text: 'p',
  Search: ({ label, value, onChange }) =>
    createElement(
      'label',
      null,
      label,
      createElement('input', { type: 'search', value, onChange: (event) => onChange(event.target.value) }),
    ),
  Action: ({ label, onSelect, selected, path, kind, expanded }) =>
    createElement(
      'button',
      {
        type: 'button',
        'aria-pressed': kind === 'file' ? selected : undefined,
        'aria-expanded': kind === 'directory' ? expanded : undefined,
        onClick: onSelect,
      },
      createElement('span', { 'aria-hidden': true }, `${sourceFileIcon(path, kind, expanded)} · `),
      label,
    ),
  File: ({ path, contents }) => createElement('pre', { 'aria-label': `${path} source` }, `${path}\n${contents}`),
  Finding: ({ code }) => createElement('li', null, code),
  List: ({ children }) => createElement('ul', null, children),
});

function InspectionScreen(props) {
  const [fileSearch, setFileSearch] = useState(props.fileSearch ?? '');
  const [selectedFile, setSelectedFile] = useState(props.selectedFile);

  return createElement(SourceInspectionPanel, {
    ...props,
    fileSearch,
    selectedFile,
    onFileSearchChange: (value) => {
      setFileSearch(value);
      props.onFileSearchChange?.(value);
    },
    onFileSelect: (path) => {
      setSelectedFile(path);
      props.onFileSelect?.(path);
    },
  });
}

export function renderSourceInspection(props) {
  return createElement(InspectionScreen, props);
}
