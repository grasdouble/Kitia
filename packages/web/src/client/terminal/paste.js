// The escape sequences of a copied text, which would act as keys or end the paste for the dashboard, and the other control
// characters, except tabs and line breaks.
const controls = /\x1b\[[0-?]*[ -/]*[@-~]|[^\P{Cc}\t\n\r]/gu;

/** Pastes a text without its control characters, before xterm.js takes it. Returns a function that stops it. */
export function handlePastes(container, terminal) {
  const paste = (event) => {
    // Such as a paste in a notice over the terminal.
    if (!terminal.element?.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    const text = event.clipboardData?.getData('text/plain').replace(controls, '');
    if (text) terminal.paste(text);
  };
  container.addEventListener('paste', paste, { capture: true });
  return () => container.removeEventListener('paste', paste, { capture: true });
}
