import { createSourceInspectionPanel } from '@grasdouble/kitia-react-ui/source-inspection';
import { createElement } from 'react';

const SourceInspectionPanel = createSourceInspectionPanel({
  Section: 'section',
  Heading: 'h2',
  Text: 'p',
  Action: ({ label, onSelect }) => createElement('button', { type: 'button', onClick: onSelect }, label),
  File: ({ path, contents }) => createElement('pre', null, `${path}\n${contents}`),
  Finding: ({ code }) => createElement('li', null, code),
  List: ({ children }) => createElement('ul', null, children),
});

export function renderSourceInspection(props) {
  return createElement(SourceInspectionPanel, props);
}
