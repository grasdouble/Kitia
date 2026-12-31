const cursorReport = 6;

/**
 * Reports the place of the cursor, when the dashboard asks for it, only once the page shows what came before. The
 * dashboard takes no answer to a question until then. xterm.js would report as soon as it has read the output, which it
 * draws in the next animation frame. A page that is hidden has none, so it reports when the user comes back to it.
 */
export function reportCursorOnceShown(terminal, nextFrame = (callback) => requestAnimationFrame(callback)) {
  return terminal.parser.registerCsiHandler({ final: 'n' }, ([asked]) => {
    if (asked !== cursorReport) return false;
    const { cursorX, cursorY } = terminal.buffer.active;
    const report = `\x1b[${cursorY + 1};${cursorX + 1}R`;
    // The frame that xterm.js draws in is painted before the callbacks of the next one.
    nextFrame(() => nextFrame(() => terminal.input(report, false)));
    return true;
  });
}
