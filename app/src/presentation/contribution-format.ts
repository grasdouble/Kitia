import type { ContributionReview } from '../application/contribution.js';

export function safeContributionTerminalText(value: string): string {
  return value.replace(
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g,
    (character) => `\\x${character.charCodeAt(0).toString(16).padStart(2, '0')}`,
  );
}

export function contributionReviewLines(review: ContributionReview): string[] {
  const safe = safeContributionTerminalText;
  const {
    repository,
    baseBranch,
    baseCommit,
    pushRepository,
    visibility,
    createFork,
    files,
    blocked,
    excluded,
    problem,
  } = review;
  const output = [
    `Published resource: ${repository}:${safe(review.id)}`,
    `Base: ${baseBranch} @ ${baseCommit}`,
    `Push repository: ${pushRepository} (${visibility}; ${createFork ? 'create a fork' : repository === pushRepository ? 'use catalog repository' : 'use existing fork'})`,
    'Files:',
  ];
  for (const file of files) {
    output.push(
      `  ${file.change ? `${file.change.toUpperCase()} ` : ''}${safe(file.source)} -> ${safe(file.path)}${file.change === 'delete' ? '' : ` (${file.size} bytes, sha256 ${file.sha256}${file.executable ? ', executable' : ''})`}`,
    );
    const preview = file.patch ?? file.text;
    if (preview === null) output.push('    [binary or blocked content; see size and hash]');
    else output.push(`    ${safe(preview).replaceAll('\n', '\n    ')}`);
  }
  if (excluded.length) output.push(`Excluded: ${excluded.map(safe).join(', ')}`);
  if (blocked.length)
    output.push(`Blocked (detected secrets; must be resolved before submission): ${blocked.map(safe).join(', ')}`);
  if (problem) output.push(`Blocked (catalog validation): ${safe(problem)}`);
  return output;
}
