#!/usr/bin/env node
'use strict';

import('./runtime/entry.mjs')
  .then(({ main }) => main())
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    process.stderr.write(`kitia: ${String(error.message).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')}\n`);
    process.exitCode = 1;
  });
