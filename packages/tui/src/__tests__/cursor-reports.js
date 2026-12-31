// Where a program moves the cursor to, then asks for its place.
const cursorQuestions = /\x1b\[(\d+);(\d+)H\x1b\[6n/g;

// What a terminal sends back once it has shown a text.
export const cursorReports = (text) =>
  Array.from(text.matchAll(cursorQuestions), ([, row, column]) => `\x1b[${row};${column}R`);
