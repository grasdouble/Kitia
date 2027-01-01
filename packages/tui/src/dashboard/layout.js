// Sizes and text of the dashboard, in terminal columns. No rendering here.

function collapsed(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

// One line, ending with three dots where it is cut.
export function fitText(value, width) {
  const characters = [...collapsed(value)];
  if (characters.length <= width) return characters.join('');
  return `${characters.slice(0, Math.max(0, width - 3)).join('')}...`;
}

function fitColumn(value, width) {
  const text = fitText(value, width);
  return text + ' '.repeat(Math.max(0, width - [...text].length));
}

export function tableLine(values, widths) {
  return values.map((value, index) => fitColumn(value, widths[index])).join(' ');
}

// The pieces of a word wider than the line. A path breaks after a slash, or a backslash on Windows.
function brokenWord(word, width) {
  const pieces = [];
  let rest = word;
  while (rest.length > width) {
    const slash = Math.max(...['/', '\\'].map((separator) => rest.lastIndexOf(separator, width - 1)));
    const end = slash > 0 ? slash + 1 : width;
    pieces.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return [...pieces, rest];
}

export function wrapText(value, width) {
  const lines = [];
  for (const word of collapsed(value).split(' ')) {
    const [first, ...others] = brokenWord(word, Math.max(1, width));
    const current = lines.at(-1);
    const joined = `${current} ${first}`;
    // A word that has to be broken starts its own line.
    if (current !== undefined && !others.length && joined.length <= width) lines[lines.length - 1] = joined;
    else lines.push(first, ...others);
  }
  return lines;
}

// Hands out `amount` columns by weight, no more than the room of each.
function shared(amount, rooms, weights) {
  const given = rooms.map(() => 0);
  const weight = (index) => (given[index] < rooms[index] ? weights[index] : 0);
  let left = amount;
  while (left > 0) {
    const total = rooms.reduce((sum, _room, index) => sum + weight(index), 0);
    if (!total) break;
    for (const index of rooms.keys()) {
      const share = weight(index) && Math.max(1, Math.floor((left * weight(index)) / total));
      const taken = Math.min(share, rooms[index] - given[index], left);
      given[index] += taken;
      left -= taken;
    }
  }
  return given;
}

// The widths of table columns one space apart. A rule gives the width of the content, the limits, and how much of the
// spare room (`grow`) or of the missing room (`shrink`) the column takes.
export function columnWidths(total, rules) {
  const available = Math.max(0, total - Math.max(0, rules.length - 1));
  const wanted = rules.map(({ content, min = content }) => Math.max(min, content));
  const difference = available - wanted.reduce((sum, width) => sum + width, 0);
  if (difference >= 0) {
    const rooms = rules.map(({ max = available }, index) => Math.max(0, Math.min(available, max) - wanted[index]));
    const extra = shared(
      difference,
      rooms,
      rules.map(({ grow = 0 }) => grow),
    );
    return wanted.map((width, index) => width + extra[index]);
  }
  const rooms = rules.map(({ content, min = content }, index) => wanted[index] - min);
  const less = shared(
    -difference,
    rooms,
    rules.map(({ shrink = 1 }) => shrink),
  );
  return wanted.map((width, index) => width - less[index]);
}

// The panes that share this width with the divider between them.
export function paneWidths(width) {
  const inner = Math.max(1, width - 1);
  const list = Math.max(1, Math.floor(inner * 0.76));
  return { list, details: Math.max(1, inner - list) };
}

// A filter shows its value and an arrow in a frame.
export function controlWidth(label, value) {
  return Math.max(8, label.length, Math.min(22, value.length + 5));
}

export function sortWidth(value, columns, alone) {
  return alone ? Math.max(16, Math.floor((columns - 1) / 3)) : Math.max(16, value.length + 4);
}

// The lines of the actions of a details pane, as indexes: the actions of a group, usually a pair, share a line where
// all of them fit.
export function actionLines(labels, width, padding, size = 2) {
  const lines = [];
  for (let index = 0; index < labels.length; index += size) {
    const group = labels.slice(index, index + size);
    const needed = group.reduce((sum, label) => sum + label.length + padding, group.length - 1);
    const places = group.map((_label, offset) => index + offset);
    if (needed <= width) lines.push(places);
    else lines.push(...places.map((place) => [place]));
  }
  return lines;
}
