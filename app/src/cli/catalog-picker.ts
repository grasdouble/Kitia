import readline from 'node:readline';

import { CatalogError, type CatalogResource } from '../core/resources/model.js';
import { matchesSearchText } from '../core/resources/search.js';
import {
  catalogColumnWidths,
  formatCatalogHeader,
  formatCatalogRow,
  supportsColor,
} from '../presentation/resource-tables.js';

interface Keypress {
  name?: string;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
}

type TerminalInput = NodeJS.ReadStream & { isRaw?: boolean };
type TerminalOutput = NodeJS.WriteStream;

function selectCatalogResource(
  resources: CatalogResource[],
  input: TerminalInput = process.stdin,
  output: TerminalOutput = process.stdout,
): Promise<CatalogResource | null> {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== 'function') {
    const choices = resources.map((resource) => `${resource.kind}:${resource.id} [${resource.catalog}]`).join(', ');
    return Promise.reject(
      new CatalogError(`Resource id '${resources[0]?.id || ''}' is ambiguous; specify a kind (${choices})`),
    );
  }
  const previousRawMode = Boolean(input.isRaw);
  readline.emitKeypressEvents(input);
  input.setRawMode(true);
  input.resume();

  return new Promise((resolve) => {
    let query = '';
    let selectedIndex = 0;
    let finished = false;
    const matches = () => {
      return resources.filter((resource) => {
        return matchesSearchText(query, [
          resource.catalog,
          resource.kind,
          resource.id,
          resource.status || '',
          resource.description,
        ]);
      });
    };
    const render = () => {
      const visible = matches();
      selectedIndex = visible.length ? Math.min(selectedIndex, visible.length - 1) : 0;
      const viewport = Math.max(1, (output.rows || 24) - 5);
      const first = Math.max(0, Math.min(selectedIndex - viewport + 1, visible.length - viewport));
      const page = visible.slice(first, first + viewport);
      const columns = catalogColumnWidths(visible, output.columns || 100, 2);
      const color = supportsColor(output);
      const lines = [
        'Select a catalog entry (Esc to cancel):',
        `Filter: ${query}`,
        formatCatalogHeader(columns, 2, color),
        ...(page.length
          ? page.map((resource, index) =>
              formatCatalogRow(resource, columns, first + index === selectedIndex ? '> ' : '  ', color),
            )
          : ['No matching resources.']),
        `${visible.length ? `${first + 1}-${first + page.length} of ${visible.length}` : '0 results'} | Enter: select`,
      ];
      output.write(`\u001b[H\u001b[2J${lines.join('\n')}`);
    };
    const finish = (selected: CatalogResource | null) => {
      if (finished) {
        return;
      }
      finished = true;
      input.removeListener('keypress', onKeypress);
      input.setRawMode(previousRawMode);
      input.pause();
      output.write('\u001b[?25h\u001b[?1049l');
      resolve(selected);
    };
    const onKeypress = (character: string, key: Keypress = {}) => {
      if (key.name === 'escape' || (key.ctrl && key.name === 'c')) {
        finish(null);
        return;
      }
      const visible = matches();
      if (key.name === 'up') {
        selectedIndex = visible.length ? (selectedIndex - 1 + visible.length) % visible.length : 0;
      } else if (key.name === 'down') {
        selectedIndex = visible.length ? (selectedIndex + 1) % visible.length : 0;
      } else if (key.name === 'return' || key.name === 'enter') {
        finish(visible[selectedIndex] || null);
        return;
      } else if (key.name === 'backspace') {
        query = Array.from(query).slice(0, -1).join('');
        selectedIndex = 0;
      } else if (character && !key.ctrl && !key.meta && character >= ' ') {
        query += character;
        selectedIndex = 0;
      }
      render();
    };

    input.on('keypress', onKeypress);
    output.write('\u001b[?1049h\u001b[?25l');
    render();
  });
}

export { selectCatalogResource };
