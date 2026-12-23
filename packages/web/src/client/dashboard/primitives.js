import { createElement as h, useId } from 'react';

export function Enabled({ active, children }) {
  return h('div', { inert: !active }, children);
}

export function Box({ row, label, className, children }) {
  const classes = [row ? 'toolbar' : 'section', className].filter(Boolean).join(' ');
  return h('div', { className: classes, 'aria-label': label }, children);
}

export function Workspace({ children }) {
  return h('div', { className: 'dashboard-workspace' }, children);
}

export function DetailsPane({ children, className, label }) {
  return h('section', { className, 'aria-label': label ?? 'Details' }, children);
}

export function ResourceRow({ name, kind, status, selected, onActivate }) {
  return h(
    'button',
    {
      type: 'button',
      className: 'dashboard-resource-row',
      'aria-label': `${name} · ${kind} · ${status}`,
      onClick: onActivate,
      'aria-pressed': selected,
    },
    h('span', { className: 'dashboard-resource-name' }, name),
    h('span', { className: 'dashboard-resource-meta' }, `${kind} · ${status}`),
  );
}

export function Text({ role, children }) {
  return h('p', { role }, children);
}

export function Busy({ children }) {
  return h(
    'div',
    { className: 'dashboard-busy', role: 'status' },
    h('pre', { 'aria-hidden': true }, ' /\\_/\\\n( -.- ) zZ\n (___)'),
    h('p', null, children),
  );
}

export function Heading({ children }) {
  return h('h2', null, children);
}

export function Action({ label, onActivate, disabled, selected, className }) {
  return h('button', { type: 'button', className, onClick: onActivate, disabled, 'aria-pressed': selected }, label);
}

export function Field({ label, value, onChange }) {
  return h(
    'label',
    null,
    label,
    h('input', { type: 'search', value, onChange: (event) => onChange(event.target.value) }),
  );
}

export function Select({ label, options, value, onChange }) {
  return h(
    'label',
    null,
    label,
    h(
      'select',
      { 'aria-label': label, value, onChange: (event) => onChange(event.target.value) },
      options.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
    ),
  );
}

export function Dialog({ title, subtitle, closeLabel = 'Cancel', onClose, children }) {
  const heading = useId();
  return h(
    'div',
    { className: 'overlay' },
    h(
      'section',
      {
        className: 'dialog',
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': heading,
        onKeyDown: (event) => {
          if (event.key === 'Escape') onClose?.();
        },
      },
      h('h2', { id: heading }, title),
      subtitle ? h(Text, null, subtitle) : null,
      children,
      onClose ? h(Action, { label: closeLabel, onActivate: onClose }) : null,
    ),
  );
}
