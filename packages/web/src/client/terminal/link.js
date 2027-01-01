// Asks before it opens the address of a link, which can come from a repository. A URL writes any character that could
// hide or reorder a part of it in ASCII, and the question starts with the host, whatever comes before it in the address.
// A link of the page opens it: a browser can block a page that opens on its own once the user has taken time to read.
export function askToOpen(address, { document } = globalThis) {
  const { href, host, protocol } = new URL(address);
  if (protocol !== 'https:' && protocol !== 'http:') return;
  const dialog = document.createElement('dialog');
  const add = (tag, properties) => dialog.appendChild(Object.assign(document.createElement(tag), properties));
  const close = () => dialog.close();
  dialog.className = 'link';
  dialog.setAttribute('aria-label', 'Open a link');
  add('p', { textContent: `Open this page on ${host}?` });
  add('p', { textContent: href, className: 'address' });
  add('a', { textContent: 'Open', href, target: '_blank', rel: 'noopener noreferrer', onclick: close });
  const cancel = add('button', { textContent: 'Cancel', type: 'button', onclick: close });
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  cancel.focus();
}
