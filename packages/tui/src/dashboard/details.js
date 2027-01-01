import { Text } from 'ink';
import { createContext, createElement as h, Fragment, useContext } from 'react';

import { fitText, wrapText } from './layout.js';
import { safeText } from './safe-text.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic } = DASHBOARD_THEME;

// Columns for the text of a details pane.
export const DetailWidth = createContext(80);

const blank = (key) => h(Text, { key }, ' ');

// Terminals that know it open the address of a link on a click.
const link = (href, text) => `\u001b]8;;${href}\u001b\\${text}\u001b]8;;\u001b\\`;

export function DetailText({ color = semantic.muted, href, children }) {
  const width = useContext(DetailWidth);
  const lines = wrapText(safeText(children), width);
  return lines.map((line, index) => h(Text, { key: index, color }, href ? link(safeText(href), line) : line || ' '));
}

// A field with several values has a line for each.
export function DetailField({ label, value, color, href }) {
  return h(
    Fragment,
    null,
    h(Text, { bold: true, color: semantic.label }, label),
    [value].flat().map((text, index) => h(DetailText, { key: index, color, href }, text)),
  );
}

// `fields` holds the label, the value and, where they have a meaning, the color and the link of each field that has a value. `gap` is the
// number of blank rows before it, one by default.
function DetailFields({ fields, joined }) {
  return fields.map(({ label, value, color, href, gap = 1 }, index) =>
    h(
      Fragment,
      { key: label },
      index && !joined ? Array.from({ length: gap }, (_value, row) => blank(row)) : null,
      h(DetailField, { label, value, color, href }),
    ),
  );
}

// What a list selects, as every details pane shows it: kind, name, description, then its fields. `joined` leaves out
// the blank rows between the fields. `leading` fields come before the description.
export function SelectionDetails({
  kind,
  kindColor = semantic.kind[kind],
  name,
  leading = [],
  description,
  fields = [],
  joined,
}) {
  const width = useContext(DetailWidth);
  const shown = fields.filter(({ value }) => value);
  return h(
    Fragment,
    null,
    h(Text, { color: kindColor }, kind),
    blank('kind-gap'),
    h(Text, { bold: true }, fitText(safeText(name), width)),
    blank('name-gap'),
    h(DetailFields, { fields: leading, joined: true }),
    description ? h(DetailText, null, description) : null,
    shown.length ? blank('description-gap') : null,
    h(DetailFields, { fields: shown, joined }),
  );
}
