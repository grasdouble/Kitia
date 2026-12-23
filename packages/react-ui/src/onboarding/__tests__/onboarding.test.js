import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import * as onboarding from '../index.js';

function guide(primitives) {
  assert.equal(
    typeof onboarding.createGettingStartedGuide,
    'function',
    'shared React UI exports the host-primitive guide',
  );
  return onboarding.createGettingStartedGuide(primitives);
}

test('getting-started guide renders first-run and reopened steps through host primitives', () => {
  const actions = [];
  const Guide = guide({
    Section: ({ title, subtitle, closeLabel, onClose, children }) =>
      createElement('section', { 'aria-label': subtitle, title, 'data-close-label': closeLabel, onClose }, children),
    Text: 'p',
    Action: (props) => {
      actions.push(props);
      return createElement('button', { type: 'button', onClick: props.onActivate }, props.label);
    },
  });

  const firstRun = renderToStaticMarkup(createElement(Guide, { step: 0, onStep: () => {}, onClose: () => {} }));
  assert.match(firstRun, /Inventory/);
  assert.match(firstRun, /Getting started · 1 of 3/);
  assert.match(firstRun, /Inspect project and user installations/);
  assert.match(firstRun, /Next/);
  assert.doesNotMatch(firstRun, />Back</);

  actions.length = 0;
  const reopened = renderToStaticMarkup(createElement(Guide, { step: 1, onStep: () => {}, onClose: () => {} }));
  assert.match(reopened, /Browse resources/);
  assert.match(reopened, /Getting started · 2 of 3/);
  assert.ok(actions.some(({ label }) => label === 'Back'));
  assert.ok(actions.some(({ label }) => label === 'Next'));
});

test('guide actions request adjacent steps and close without a persistence callback', () => {
  let componentProps;
  const actions = [];
  const requestedSteps = [];
  let closed = false;
  const Guide = guide({
    Section: (props) => {
      componentProps = props;
      return createElement('div', null, props.children);
    },
    Text: 'p',
    Action: (props) => {
      actions.push(props);
      return createElement('button', null, props.label);
    },
  });
  renderToStaticMarkup(
    createElement(Guide, { step: 2, onStep: (step) => requestedSteps.push(step), onClose: () => (closed = true) }),
  );

  actions.find(({ label }) => label === 'Back').onActivate();
  actions.find(({ label }) => label === 'Finish guide').onActivate();
  componentProps.onClose();
  assert.deepEqual(requestedSteps, [1]);
  assert.equal(closed, true);
  assert.equal(componentProps.title, 'Catalogs');
  assert.equal(componentProps.closeLabel, 'Close guide');
  assert.equal('onComplete' in componentProps, false);
});
