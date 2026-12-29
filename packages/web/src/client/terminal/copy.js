const isControl = ({ type, key, ctrlKey, shiftKey, altKey, metaKey }, letter) =>
  type === 'keydown' && key.toLowerCase() === letter && ctrlKey && !shiftKey && !altKey && !metaKey;

// Ctrl+C copies the selected text, as elsewhere in a browser. Without a selection it goes to the dashboard, which it
// closes. The text is no longer selected afterwards, so the next Ctrl+C does what it does in a terminal. Ctrl+V is not
// for the dashboard either: the browser pastes with it, except on macOS, unless the terminal takes it.
export function handleClipboardKeys(terminal, clipboard = navigator.clipboard) {
  terminal.attachCustomKeyEventHandler((event) => {
    if (isControl(event, 'v')) return false;
    if (!isControl(event, 'c') || !terminal.hasSelection()) return true;
    event.preventDefault();
    clipboard.writeText(terminal.getSelection()).then(
      () => terminal.clearSelection(),
      () => {},
    );
    return false;
  });
}
