import { setTimeout as delay } from 'node:timers/promises';

// Where a program moves the cursor to, then asks for its place.
const cursorQuestions = /\x1b\[(\d+);(\d+)H\x1b\[6n/g;

// What a terminal sends back once it has shown a text.
export const cursorReports = (text) =>
  Array.from(text.matchAll(cursorQuestions), ([, row, column]) => `\x1b[${row};${column}R`);

const styles = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const dialogTitle = /┌─ .+? ─|RESOURCE REVISIONS/;
const dialogButton = /│ [A-Z]+(?: [A-Z]+)* │/g;
// The title and the buttons of the dialog on the screen: a dialog can ask only once it shows its last button.
function dialogOf(frame) {
  const text = frame.replace(styles, '');
  const [title] = text.match(dialogTitle) ?? [];
  return title && [title, ...(text.match(dialogButton) ?? [])].join();
}
const step = 10;
const limit = 30_000;
// A page that draws nothing for this long, in milliseconds, has no title that moves.
const still = 300;

// Whether the dialog on the screen takes keys. The dashboard asks for the cursor after the first frame of a dialog that
// must be seen before it is answered, or after the next one: when two more frames bring no question, it is another dialog.
function takesKeys({ chunks, unanswered }) {
  if (unanswered) return false;
  const dialog = dialogOf(chunks.findLast((chunk) => chunk.includes('\n')) ?? '');
  if (!dialog) return true;
  let frames = 0;
  let asked = false;
  for (let index = chunks.length - 1; index >= 0 && frames < 3; index -= 1) {
    if (cursorReports(chunks[index]).length) asked = true;
    if (!chunks[index].includes('\n')) continue;
    // A question before the first frame of this dialog was for the previous one.
    if (dialogOf(chunks[index]) !== dialog) return false;
    if (asked) return true;
    frames += 1;
  }
  return true;
}

// Waits until the next key counts, without sending any: `chunks` is what the terminal has shown, and `unanswered` how many
// of the questions about its cursor it still has to answer.
export async function keysCount(io) {
  const start = performance.now();
  let drawn = io.chunks.length;
  let waited = 0;
  while (!takesKeys(io) && (io.unanswered || waited < still)) {
    if (performance.now() - start > limit) throw new Error(`The terminal did not answer the dashboard in ${limit} ms.`);
    await delay(step);
    waited = drawn === io.chunks.length ? waited + step : 0;
    drawn = io.chunks.length;
  }
}
