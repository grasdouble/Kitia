import { Fragment, useMemo } from 'react';

import type { PreviewFile } from '../../core/inspection/model.js';
import { highlightSource } from '../../presentation/source-highlighting.mjs';
import { SOURCE_SYNTAX_COLORS } from '../../presentation/source-preview-colors.js';

export function SourceCode({ path, content }: PreviewFile) {
  const lines = useMemo(() => highlightSource(path, content.split('\n')), [path, content]);
  return (
    <pre className="highlighted-code">
      <code>
        {lines.map((line, index) => (
          <Fragment key={index}>
            {index > 0 ? '\n' : null}
            {line.map(({ text, role }, offset) =>
              role ? (
                <span key={offset} style={{ color: SOURCE_SYNTAX_COLORS[role] }}>
                  {text}
                </span>
              ) : (
                <Fragment key={offset}>{text}</Fragment>
              ),
            )}
          </Fragment>
        ))}
      </code>
    </pre>
  );
}
