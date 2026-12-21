import { createChoiceList } from '@grasdouble/kitia-react-ui/choices';
import { createElement } from 'react';

const ChoiceList = createChoiceList({
  Section: 'section',
  Heading: ({ children, id }) => createElement('h2', { id }, children),
  Filter: ({ id, value, onChange }) =>
    createElement(
      'label',
      { htmlFor: id },
      'Filter',
      createElement('input', {
        id,
        value,
        onChange: (event) => onChange(event.target.value),
      }),
    ),
  List: 'ul',
  Option: ({ label, selected, onSelect }) =>
    createElement(
      'li',
      null,
      createElement('button', { type: 'button', 'aria-pressed': selected, onClick: onSelect }, label),
    ),
});

export function renderChoiceList(props) {
  return createElement(ChoiceList, props);
}
