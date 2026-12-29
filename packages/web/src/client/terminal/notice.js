const reload = (label) => ({ label, act: () => location.reload() });

const notices = {
  closed: { text: 'Kitia is closed. You can close this page.' },
  stopped: { text: 'Kitia was stopped in the launch terminal. You can close this page.' },
  updating: { text: 'Kitia is updating. A new session will start in the launch terminal.' },
  failed: { text: 'Kitia stopped because of an error. The launch terminal shows it.' },
  'taken-over': { text: 'Kitia is open in another page.', action: reload('Use it here') },
  lost: {
    text: 'This page lost its connection to Kitia. If it still runs in the launch terminal, try again.',
    action: reload('Try again'),
  },
  private: { text: 'Open the private session URL printed by kitia web.' },
};

// Says over the last screen why it does not answer any more.
export function showNotice(container, reason) {
  const { text, action } = notices[reason];
  const { ownerDocument: document } = container;
  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.setAttribute('role', 'alert');
  const paragraph = document.createElement('p');
  paragraph.textContent = text;
  notice.append(paragraph);
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action.label;
    button.addEventListener('click', action.act);
    notice.append(button);
  }
  container.append(notice);
  notice.querySelector('button')?.focus();
}
