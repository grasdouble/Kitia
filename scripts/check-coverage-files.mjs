import { existsSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

// c8 passes --check-coverage when its pattern matches no file, so each coverage script runs this after c8.
// It also runs this with --reset before c8, so that the summary of an earlier run is never checked.
const summary = resolve('coverage/coverage-summary.json');

function measuredFiles() {
  const { total, ...files } = JSON.parse(readFileSync(summary, 'utf8'));
  return Object.keys(files).length;
}

function check() {
  if (!existsSync(summary)) return `c8 wrote no coverage summary at ${summary}. Check "reporter" in .c8rc.json.`;
  const measured = measuredFiles();
  if (measured === 0) {
    return `Coverage measured no source file in ${process.cwd()}. Check "include" in .c8rc.json.`;
  }
  console.log(`Source files measured: ${measured}.`);
  return null;
}

if (process.argv[2] === '--reset') {
  rmSync(summary, { force: true });
} else {
  const error = check();
  if (error) {
    console.error(`ERROR: ${error}`);
    process.exitCode = 1;
  }
}
