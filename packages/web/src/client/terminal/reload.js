const reloads = ({ key, ctrlKey, shiftKey, altKey, metaKey }) =>
  !shiftKey && !altKey && !metaKey && (ctrlKey ? key.toLowerCase() === 'r' : key === 'F5');

// F5 and Ctrl+R load the page again, on every system, and never reach the dashboard, which uses neither. The page takes
// them before xterm.js does.
export function handleReloadKeys(page = window, reload = () => page.location.reload()) {
  page.addEventListener(
    'keydown',
    (event) => {
      if (!reloads(event)) return;
      event.preventDefault();
      event.stopPropagation();
      reload();
    },
    { capture: true },
  );
}
