import assert from 'node:assert/strict';
import test from 'node:test';

process.env.FORCE_COLOR = '1';
const { click, enter, escape, ignoresAlt, lastFrame, openAdd, openDashboard, press, right, screen, send, waitFor } =
  await import('../../__tests__/dashboard-harness.js');

const remove = '\x1b[3~';
const rowOf = (io, text) => screen(io).findIndex((line) => line.includes(text));
const styled = ({ chunks }) => chunks.findLast((chunk) => chunk.includes('\n'));

async function confirming(t) {
  const io = await openDashboard(t, 160, 50, { userSkills: ['local-01'] });
  await waitFor(io, /› {2}local-01/);
  await send(io, remove);
  await waitFor(io, /CONFIRM REMOVE/);
  return io;
}

test('a confirmation is a yellow frame under the page controls, with its keys in a panel below', async (t) => {
  const io = await confirming(t);
  const title = rowOf(io, '┌─ CONFIRM REMOVE ─');
  // The header, the summary, the filters, the buttons and the scope stay in view.
  assert.equal(title, 23);
  const lines = screen(io).map((line) => line.slice(48, 112));
  assert.match(lines[title], /^┌─ CONFIRM REMOVE ─+┐$/);
  const buttons = rowOf(io, '│ CANCEL │');
  assert.match(lines[buttons], /^│ │ CANCEL │ │ [A-Z ]+ │ +│$/);
  assert.match(lines[buttons + 2], /^└─{62}┘$/);
  assert.match(lines[buttons + 3], /^ {64}$/);
  assert.match(lines[buttons + 5], /^│ SHORTCUTS +│$/);
  assert.match(lines[buttons + 6], /^│ ─{60} │$/);
  assert.match(lines[buttons + 7], /^│ Actions +│$/);
  assert.match(lines[buttons + 8], /^│ ENTER CONFIRM · Y\/N SHORTCUTS +│$/);
  assert.match(lines[buttons + 9], /^│ Navigation +│$/);
  assert.match(lines[buttons + 10], /^│ ←\/→ CHOOSE +│$/);
  assert.match(styled(io), /\x1b\[33m[^\n]*┌─ CONFIRM REMOVE/, 'the frame is yellow');
});

test('Enter on a new confirmation cancels it, and an arrow first chooses the action', async (t) => {
  const io = await confirming(t);
  await send(io, enter);
  assert.doesNotMatch(lastFrame(io), /CONFIRM REMOVE/);
  assert.match(lastFrame(io), /› {2}local-01/);
  await send(io, remove);
  await waitFor(io, /CONFIRM REMOVE/);
  await press(io, right);
  await send(io, enter);
  await waitFor(io, /CONFIRM PERMANENT REMOVAL/);
  // Each question starts from Cancel again.
  await send(io, enter);
  assert.match(lastFrame(io), /› {2}local-01/);
});

test('a dialog button is chosen with a click', async (t) => {
  const io = await confirming(t);
  await click(io, 'CANCEL');
  await waitFor(io, /^(?![\s\S]*CONFIRM REMOVE)/);
});

test('the install options have their buttons on the right, and Add keeps its controls less covered', async (t) => {
  const io = await openAdd(t, 160, 50);
  await send(io, enter);
  await waitFor(io, /┌─ INSTALL OPTIONS ─/);
  assert.match(lastFrame(io), /│ +│ VALIDATE │ │ CANCEL │ │/);
  assert.ok(rowOf(io, 'INSTALL OPTIONS') >= 15);
});

test('the shortcuts of a page have a rule and no blank line above them', async (t) => {
  for (const open of [openDashboard, openAdd]) {
    const io = await open(t, 160, 50, {});
    const title = rowOf(io, '│ SHORTCUTS');
    assert.match(screen(io)[title - 2], /^ └/);
    assert.match(screen(io)[title + 1], /^ │ ─+ │$/);
  }
});

test('a key with Alt answers no question, whichever button is chosen, and Escape twice still closes it', async (t) => {
  const io = await confirming(t);
  await ignoresAlt(io);
  await press(io, right);
  await ignoresAlt(io);
  await send(io, 'y');
  await waitFor(io, /CONFIRM PERMANENT REMOVAL/);
  await ignoresAlt(io);
  await send(io, `${escape}${escape}`);
  await waitFor(io, /^(?![\s\S]*CONFIRM PERMANENT)[\s\S]*› {2}local-01/);
});

test('a key with Alt changes nothing in the install options', async (t) => {
  const io = await openAdd(t, 160, 50);
  await send(io, enter);
  await waitFor(io, /┌─ INSTALL OPTIONS ─/);
  // The scope, the closed destinations, the open ones, then the button.
  await ignoresAlt(io);
  await send(io, '\t');
  await ignoresAlt(io);
  await send(io, enter);
  await ignoresAlt(io);
  await press(io, '\t');
  await waitFor(io, /│ VALIDATE │/);
  await ignoresAlt(io);
  await send(io, enter);
  await waitFor(io, /CONFIRM INSTALL/);
});
