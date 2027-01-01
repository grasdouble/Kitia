// The smallest dashboard, as the terminal dashboard defines it.
const smallest = { columns: 140, rows: 50 };
// Font sizes, in pixels.
const usual = 14;
const legible = 8;

const fits = (size) => size.cols >= smallest.columns && size.rows >= smallest.rows;

// Fills the window with the largest font that leaves room for the dashboard. `measure` returns the columns and rows
// that the window holds with the current font. In a window that is too small for any, the dashboard says so, in a font
// that can be read.
export function fitTerminal(terminal, measure) {
  for (let font = usual; font >= legible; font -= 1) {
    terminal.options.fontSize = font;
    const size = measure();
    if (!size) return;
    if (fits(size)) return terminal.resize(size.cols, size.rows);
  }
  terminal.options.fontSize = usual;
  const { cols, rows } = measure();
  terminal.resize(cols, rows);
}
