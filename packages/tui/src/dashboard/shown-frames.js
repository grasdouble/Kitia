import { createContext } from 'react';

// Tells when the user can see a frame, which can be long after it is written: over a slow link, or in a browser. The
// terminal is asked where the cursor is, right after the frame. It answers in the order of what it sends, so that
// everything typed or clicked before it showed the frame comes before its report.

// The question moves the cursor to a column that numbers it, and back, so that a report always tells which question it
// answers. No key sends the sequence of a report for this row; for the first one, F3 does. Every size of the dashboard
// has the row and the columns.
const row = 44;
const columns = 99;
const cursorQuestion = (column) => `\x1b7\x1b[${row};${column}H\x1b[6n\x1b8`;

export const cursorReport = new RegExp(`\\x1b\\[${row};(\\d{1,3})R`);
// The start of a report whose end has not come yet.
export const partialReport = /^\x1b\[4(?:4(?:;\d{0,3})?)?$/;

// A report can be lost, such as when the page of `kitia web` is loaded again: it is asked for again until it comes. Only a
// terminal that has never reported can have none to give. After a few attempts, what it is sent counts as shown.
const patience = 1000;
const attempts = 5;
// How long the reports of a slow terminal are waited for when the dashboard is left, in milliseconds.
const farewell = 1000;

// `next` calls back once, when the user can see the next frame drawn, and returns what forgets it. `received` runs an
// action once the input received so far has acted. `reports` is whether the terminal is known to report, and `onShown` is
// told right before each call.
export function createShownFrames({ write, received, reports: known = false, onShown = () => {} }) {
  const undrawn = new Set();
  const asked = new Set();
  let column = 0;
  let reports = known;
  let mute = false;
  // The last question that has no report yet: they come in order.
  let unreported;
  let leave = () => {};

  function show(request) {
    clearTimeout(request.timer);
    if (!asked.delete(request)) return;
    onShown();
    request.callback();
  }

  function ask(request) {
    mute ||= !reports && request.columns.length === attempts;
    column = (column % columns) + 1;
    request.columns.push(column);
    unreported = column;
    write(cursorQuestion(column));
    // It was still asked: a slow terminal can begin to report.
    if (mute) return received(() => show(request));
    request.timer = setTimeout(ask, patience, request);
  }

  return {
    drawn() {
      for (const request of undrawn) {
        asked.add(request);
        // Ink can write the frame a moment after it tells that it is drawn, with a timer of its own.
        request.timer = setTimeout(ask, 0, request);
      }
      undrawn.clear();
    },
    reported(reportedColumn) {
      reports = true;
      mute = false;
      if (reportedColumn === unreported) {
        unreported = undefined;
        leave();
      }
      for (const request of asked) if (request.columns.includes(reportedColumn)) show(request);
    },
    next(callback) {
      const request = { callback, columns: [] };
      undrawn.add(request);
      return () => {
        clearTimeout(request.timer);
        undrawn.delete(request);
        asked.delete(request);
      };
    },
    // Resolves once the terminal has nothing left to report: the next program would read it as keys. `hold` keeps what
    // comes meanwhile from the screen, until it is called again with false.
    async close(hold) {
      for (const { timer } of asked) clearTimeout(timer);
      asked.clear();
      if (unreported === undefined || mute) return;
      hold(true);
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, farewell);
        leave = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      hold(false);
    },
  };
}

// Without a terminal that is asked, the next turn of the event loop stands for one.
export const ShownFrames = createContext({
  next(callback) {
    const turn = setImmediate(callback);
    return () => clearImmediate(turn);
  },
});
