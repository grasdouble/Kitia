import { createElement, useId } from 'react';

export function createChoiceList(primitives) {
  const { Section, Heading, Filter, List, Option } = primitives;

  return function ChoiceList({ title, filter, onFilterChange, options, onSelect }) {
    const instanceId = useId();
    const headingId = `${instanceId}-heading`;
    const filterId = `${instanceId}-filter`;
    const filteredOptions = options.filter(({ label }) => label.toLowerCase().includes(filter.toLowerCase()));

    return createElement(
      Section,
      { 'aria-labelledby': headingId },
      createElement(Heading, { id: headingId, children: title }),
      createElement(Filter, { id: filterId, value: filter, onChange: onFilterChange }),
      createElement(
        List,
        null,
        filteredOptions.map(({ id, label, selected }) =>
          createElement(Option, {
            key: id,
            label,
            selected,
            onSelect: () => onSelect(id),
          }),
        ),
      ),
    );
  };
}
