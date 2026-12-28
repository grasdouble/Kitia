import { createElement as h, useEffect, useState } from 'react';

import { Busy } from '../dashboard/dialog.js';
import { bulkFailure, bulkMessage, noUpdateMessage } from './texts.js';
import { reviewed } from './workflow.js';

// Each skill has its own review: one that was changed locally, or that its audit blocks, is left as it is.
async function updateSkill({ actions, resource, scope, report }) {
  const { key, sourceKey: id } = resource;
  const change = { operation: 'update', resource, payload: { operation: 'update', id, installedId: key, scope } };
  try {
    const review = await reviewed({ actions, change, report });
    await actions.apply({ token: review.token, confirmed: true }, report);
    return review.unchanged ? {} : { message: `${scope}: ${bulkMessage(resource)}` };
  } catch (error) {
    return { failure: `${scope}: ${bulkFailure(resource, error)}` };
  }
}

async function updateSkills({ resources, ...run }) {
  const messages = [];
  const failures = [];
  for (const resource of resources) {
    const { message, failure } = await updateSkill({ ...run, resource });
    if (message) messages.push(message);
    if (failure) failures.push(failure);
  }
  if (!messages.length && !failures.length) messages.push(`${run.scope}: ${noUpdateMessage}`);
  return { messages, failures };
}

// Updates the skills at once, as in the legacy TUI: the page tells the result.
export function BulkUpdate({ actions, resources, scope, onStart, onDone }) {
  const [message, report] = useState('Updating eligible skills...');
  useEffect(() => {
    onStart();
    void updateSkills({ actions, resources, scope, report }).then(onDone);
  }, []);
  return h(Busy, null, message);
}
