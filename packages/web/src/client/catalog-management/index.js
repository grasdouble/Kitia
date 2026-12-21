import { createCatalogManager } from '@grasdouble/kitia-react-ui/catalog-management';
import { createElement, useState } from 'react';

const CatalogManager = createCatalogManager({
  Section: 'section',
  Heading: 'h1',
  Search: ({ value, onChange }) =>
    createElement(
      'label',
      null,
      'Search catalogs',
      createElement('input', { type: 'search', value, onChange: (event) => onChange?.(event.target.value) }),
    ),
  Sort: ({ value, options, onChange }) =>
    createElement(
      'label',
      null,
      'Sort by',
      createElement(
        'select',
        { value, onChange: (event) => onChange?.(event.target.value) },
        options.map((option) => createElement('option', { key: option, value: option }, option)),
      ),
    ),
  Actions: ({ children }) => createElement('div', { 'aria-label': 'Catalog actions' }, children),
  List: ({ children }) => createElement('ul', null, children),
  Option: ({ id, label, selected, onSelect, actions }) =>
    createElement(
      'li',
      { key: id },
      createElement('button', { type: 'button', 'aria-pressed': selected, onClick: onSelect }, label),
      actions.map(({ label: actionLabel, onAction }) =>
        createElement('button', { key: actionLabel, type: 'button', onClick: onAction }, actionLabel),
      ),
    ),
  Details: ({ title, children }) =>
    createElement('section', { 'aria-label': title }, createElement('h2', null, title), children),
  Detail: ({ label, value }) => createElement('p', null, createElement('strong', null, `${label}: `), String(value)),
  Action: ({ label, onAction }) => createElement('button', { type: 'button', onClick: onAction }, label),
});

function emptyDraft() {
  return { id: '', name: '', url: '', setup: 'basic', skill: '', agent: '', instruction: '' };
}

function mappingValue(value) {
  const paths = value
    .split(',')
    .map((path) => path.trim())
    .filter(Boolean);
  return paths.length > 1 ? paths : (paths[0] ?? '');
}

function importOutcome(result, selectedCount) {
  const imported = Array.isArray(result?.imported) ? result.imported.length : selectedCount;
  const ignored = Array.isArray(result?.conflicts) ? result.conflicts.length : 0;
  const warnings = Array.isArray(result?.warnings) ? result.warnings : [];
  return `Imported ${imported}, ignored ${ignored}.${warnings.length ? ` Warnings: ${warnings.join('; ')}` : ''}`;
}

function setupDefinition(draft) {
  return {
    id: draft.id.trim(),
    name: draft.name.trim(),
    url: draft.url.trim(),
    setup: draft.setup,
    ...(draft.setup === 'custom'
      ? {
          mappings: {
            skill: mappingValue(draft.skill),
            agent: mappingValue(draft.agent),
            instruction: mappingValue(draft.instruction),
          },
        }
      : {}),
  };
}

function mappingText(value) {
  return Array.isArray(value) ? value.join(', ') : String(value ?? '');
}

function TextField({ label, value, onChange, type = 'text' }) {
  return createElement(
    'label',
    null,
    label,
    createElement('input', {
      type,
      required: !label.endsWith('paths'),
      placeholder: label.endsWith('paths') ? 'Comma-separated repository-relative paths' : undefined,
      value,
      onChange: (event) => onChange(event.target.value),
    }),
  );
}

function SetupForm({ draft, onChange, onSubmit, onCancel, error, editing }) {
  const update = (field) => (value) => onChange({ ...draft, [field]: value });
  return createElement(
    'form',
    {
      'aria-label': 'Catalog setup',
      onSubmit: (event) => {
        event.preventDefault();
        onSubmit();
      },
    },
    createElement('h2', null, editing ? 'Edit catalog setup' : 'Add catalog setup'),
    createElement(TextField, { label: 'Catalog ID', value: draft.id, onChange: update('id') }),
    createElement(TextField, { label: 'Catalog name', value: draft.name, onChange: update('name') }),
    createElement(TextField, { label: 'Repository URL', type: 'url', value: draft.url, onChange: update('url') }),
    createElement(
      'label',
      null,
      'Setup',
      createElement(
        'select',
        { value: draft.setup, onChange: (event) => update('setup')(event.target.value) },
        createElement('option', { value: 'basic' }, 'Basic'),
        createElement('option', { value: 'custom' }, 'Custom'),
      ),
    ),
    draft.setup === 'custom'
      ? ['skill', 'agent', 'instruction'].map((kind) =>
          createElement(TextField, {
            key: kind,
            label: `${kind[0].toLocaleUpperCase()}${kind.slice(1)} paths`,
            value: draft[kind],
            onChange: update(kind),
          }),
        )
      : createElement('p', null, 'Basic discovers standard skill, agent, and instruction locations.'),
    error ? createElement('p', { role: 'alert' }, error) : null,
    createElement('button', { type: 'submit' }, editing ? 'Save changes' : 'Save catalog'),
    createElement('button', { type: 'button', onClick: onCancel }, 'Cancel'),
  );
}

function PresetForm({ presets, selected, onSelect, onSubmit, onCancel }) {
  return createElement(
    'section',
    { 'aria-label': 'Add from preset' },
    createElement(
      'label',
      null,
      'Catalog preset',
      createElement(
        'select',
        {
          'aria-label': 'Catalog preset',
          value: selected,
          onChange: (event) => onSelect(event.target.value),
        },
        presets.map((preset) => createElement('option', { key: preset.id, value: preset.id }, preset.name)),
      ),
    ),
    createElement('button', { type: 'button', disabled: !selected, onClick: onSubmit }, 'Use preset'),
    createElement('button', { type: 'button', onClick: onCancel }, 'Cancel'),
  );
}

function normalizedUrl(url) {
  return String(url ?? '')
    .trim()
    .toLocaleLowerCase()
    .replace(/\/+$/u, '')
    .replace(/\.git$/u, '');
}

function hasConflict(candidate, catalogs) {
  return catalogs.some(
    (catalog) =>
      catalog.id === candidate.id ||
      catalog.name.trim().toLocaleLowerCase() ===
        String(candidate.name ?? '')
          .trim()
          .toLocaleLowerCase() ||
      normalizedUrl(catalog.url) === normalizedUrl(candidate.url),
  );
}

function ImportForm({ existingCatalogs, onImport, onCancel }) {
  const [text, setText] = useState('');
  const [configuration, setConfiguration] = useState();
  const [selected, setSelected] = useState(new Set());
  const [error, setError] = useState('');
  function review() {
    try {
      const parsed = JSON.parse(text);
      if (parsed.version !== 1 || !Array.isArray(parsed.catalogs))
        throw new Error('Expected version 1 catalog configuration.');
      setConfiguration(parsed);
      setSelected(
        new Set(
          parsed.catalogs.flatMap((candidate, index) => (hasConflict(candidate, existingCatalogs) ? [] : [index])),
        ),
      );
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Invalid catalog configuration.');
    }
  }
  async function loadFile(file) {
    if (!file) return;
    try {
      setText(await file.text());
      setConfiguration(undefined);
      setSelected(new Set());
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not read the selected file.');
    }
  }
  return createElement(
    'section',
    { 'aria-label': 'Import catalog configuration' },
    createElement(
      'label',
      null,
      'JSON file',
      createElement('input', {
        type: 'file',
        accept: '.json,application/json',
        onChange: (event) => void loadFile(event.target.files?.[0]),
      }),
    ),
    createElement(
      'label',
      null,
      'Catalog configuration JSON',
      createElement('textarea', { value: text, rows: 8, onChange: (event) => setText(event.target.value) }),
    ),
    error ? createElement('p', { role: 'alert' }, error) : null,
    configuration
      ? createElement(
          'div',
          null,
          createElement('p', { role: 'status' }, `Review ${configuration.catalogs.length} catalog definitions.`),
          configuration.catalogs.map((catalog, index) => {
            const conflict = hasConflict(catalog, existingCatalogs);
            return createElement(
              'label',
              { key: `${catalog.id ?? index}-${index}` },
              createElement('input', {
                type: 'checkbox',
                checked: selected.has(index),
                disabled: conflict,
                onChange: (event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(index);
                  else next.delete(index);
                  setSelected(next);
                },
              }),
              `${catalog.name ?? catalog.id ?? `Catalog ${index + 1}`} · ${catalog.url ?? ''}${conflict ? ' · Already configured' : ''}`,
            );
          }),
          createElement(
            'button',
            {
              type: 'button',
              disabled: !selected.size,
              onClick: () =>
                onImport({
                  ...configuration,
                  catalogs: configuration.catalogs.filter((_, index) => selected.has(index)),
                }),
            },
            'Import selected catalogs',
          ),
        )
      : createElement('button', { type: 'button', disabled: !text.trim(), onClick: review }, 'Review import'),
    createElement('button', { type: 'button', onClick: onCancel }, 'Cancel'),
  );
}

function ExportView({ text, onCancel }) {
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const href = `data:application/json;charset=utf-8,${encodeURIComponent(text)}`;
  async function copy() {
    setError('');
    setCopied(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError('Clipboard unavailable. Download the file or copy the text manually.');
    }
  }
  return createElement(
    'section',
    { 'aria-label': 'Export catalog configuration' },
    createElement('textarea', { 'aria-label': 'Exported catalog JSON', readOnly: true, rows: 8, value: text }),
    createElement('a', { href, download: 'catalog-configuration.json' }, 'Download configuration'),
    createElement('button', { type: 'button', onClick: () => void copy() }, 'Copy JSON'),
    error ? createElement('p', { role: 'alert' }, error) : null,
    copied ? createElement('p', { role: 'status' }, 'Catalog configuration copied.') : null,
    createElement('button', { type: 'button', onClick: onCancel }, 'Close'),
  );
}

function CatalogManagerScreen(props) {
  const [query, setQuery] = useState(props.query ?? '');
  const [sort, setSort] = useState(props.sort ?? 'name');
  const [dialog, setDialog] = useState(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [editingId, setEditingId] = useState(null);
  const [presetOptions, setPresetOptions] = useState(props.presets ?? []);
  const [error, setError] = useState('');
  const [presetId, setPresetId] = useState(props.presets?.[0]?.id ?? '');

  function save() {
    const definition = setupDefinition(draft);
    if (
      !definition.id ||
      !definition.name ||
      !definition.url ||
      (definition.setup === 'custom' &&
        !Object.values(definition.mappings).some((value) => (Array.isArray(value) ? value.length : value)))
    ) {
      setError('Enter catalog ID, name, repository URL, and at least one Custom mapping.');
      return;
    }
    const saveDefinition = editingId ? props.onEdit?.(editingId, definition) : props.onAdd?.(definition);
    Promise.resolve(saveDefinition).then(
      () => setDialog({ kind: 'result', message: `Catalog ${definition.name} ${editingId ? 'updated' : 'added'}.` }),
      (failure) => setError(failure instanceof Error ? failure.message : 'Catalog could not be added.'),
    );
  }

  function addPreset() {
    const preset = presetOptions.find(({ id }) => id === presetId);
    if (preset)
      Promise.resolve(props.onAddPreset?.(preset.id)).then(
        () => setDialog({ kind: 'result', message: `Preset ${preset.name} added.` }),
        (failure) => setError(failure instanceof Error ? failure.message : 'Preset could not be added.'),
      );
  }

  async function openPresets() {
    setError('');
    setDialog({ kind: 'loading', message: 'Loading catalog presets…' });
    try {
      const presets = presetOptions.length ? presetOptions : await catalogManagementApi.listPresets();
      setPresetOptions(presets);
      setPresetId(presets[0]?.id ?? '');
      setDialog({ kind: 'preset' });
    } catch (failure) {
      setDialog(null);
      setError(failure instanceof Error ? failure.message : 'Could not load catalog presets.');
    }
  }

  function exportConfiguration() {
    Promise.resolve(props.onExportConfiguration?.()).then(
      (configuration) => {
        if (configuration) setDialog({ kind: 'export', text: `${JSON.stringify(configuration, null, 2)}\n` });
        else setError('Catalog configuration is unavailable.');
      },
      (failure) => setError(failure instanceof Error ? failure.message : 'Could not export catalogs.'),
    );
    setDialog({ kind: 'loading', message: 'Loading catalog configuration…' });
  }

  function importConfiguration(configuration) {
    Promise.resolve(props.onImportConfiguration?.(configuration)).then(
      (result) => setDialog({ kind: 'result', message: importOutcome(result, configuration.catalogs.length) }),
      (failure) => setError(failure instanceof Error ? failure.message : 'Could not import catalog configuration.'),
    );
    setDialog({ kind: 'loading', message: 'Importing catalog configuration…' });
  }

  function renderDialog() {
    if (!dialog) return null;
    if (dialog.kind === 'setup')
      return createElement(SetupForm, {
        draft,
        onChange: setDraft,
        onSubmit: save,
        onCancel: () => setDialog(null),
        error,
        editing: Boolean(editingId),
      });
    if (dialog.kind === 'preset')
      return createElement(PresetForm, {
        presets: presetOptions,
        selected: presetId,
        onSelect: setPresetId,
        onSubmit: addPreset,
        onCancel: () => setDialog(null),
      });
    if (dialog.kind === 'import')
      return createElement(ImportForm, {
        existingCatalogs: props.catalogs ?? [],
        onImport: importConfiguration,
        onCancel: () => setDialog(null),
      });
    if (dialog.kind === 'export')
      return createElement(ExportView, { text: dialog.text, onCancel: () => setDialog(null) });
    return createElement('p', { role: dialog.kind === 'result' ? 'status' : 'status' }, dialog.message);
  }

  return createElement(
    'div',
    null,
    createElement(CatalogManager, {
      ...props,
      query,
      sort,
      onAdd: () => {
        setDraft(emptyDraft());
        setEditingId(null);
        setError('');
        setDialog({ kind: 'setup' });
      },
      onEdit: (idOrCatalog) => {
        const catalog =
          typeof idOrCatalog === 'string' ? props.catalogs?.find((item) => item.id === idOrCatalog) : idOrCatalog;
        if (!catalog) return props.onEdit?.(idOrCatalog);
        const mappings = catalog.mappings ?? {};
        setDraft({
          id: catalog.id,
          name: catalog.name,
          url: catalog.url,
          setup: catalog.setup ?? 'basic',
          skill: mappingText(mappings.skill),
          agent: mappingText(mappings.agent),
          instruction: mappingText(mappings.instruction),
        });
        setEditingId(catalog.id);
        setError('');
        setDialog({ kind: 'setup' });
      },
      onAddPreset: openPresets,
      onImportConfiguration: () => setDialog({ kind: 'import' }),
      onExportConfiguration: exportConfiguration,
      onQueryChange: (value) => {
        setQuery(value);
        props.onQueryChange?.(value);
      },
      onSortChange: (value) => {
        setSort(value);
        props.onSortChange?.(value);
      },
    }),
    dialog ? createElement('div', { role: 'dialog', 'aria-label': 'Catalog management dialog' }, renderDialog()) : null,
  );
}

export function renderCatalogManager(props) {
  return createElement(CatalogManagerScreen, props);
}

async function request(path, method = 'GET', body) {
  const response = await fetch(path, {
    method,
    ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `Catalog request failed (${response.status})`);
  return result;
}

export const catalogManagementApi = {
  list: (query = '') => request(`/api/catalog-management?q=${encodeURIComponent(query)}`),
  listPresets: () => request('/api/catalog-management/presets'),
  add: (definition) => request('/api/catalog-management', 'POST', definition),
  edit: (id, changes) => request('/api/catalog-management', 'PATCH', { id, changes }),
  remove: (id) => request('/api/catalog-management', 'DELETE', { id }),
  refresh: (id) => request('/api/catalog-management/refresh', 'POST', { id }),
  refreshAll: () => request('/api/catalog-management/refresh-all', 'POST', {}),
  addFromPreset: (id) => request('/api/catalog-management/preset', 'POST', { id }),
  exportConfiguration: () => request('/api/catalog-management/configuration'),
  importConfiguration: (configuration) => request('/api/catalog-management/configuration', 'POST', configuration),
};
