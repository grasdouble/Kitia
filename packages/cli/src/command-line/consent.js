/** Whether a change may be applied: `--yes` accepts it, and otherwise someone has to answer in a terminal. */
export async function consents({ yes }, { stdin, stdout, confirm }, question) {
  if (yes) return true;
  if (!stdin.isTTY || !stdout.isTTY)
    throw new Error(
      'Confirmation needs an interactive terminal. Nothing was changed; rerun with --yes to accept the change without being asked.',
    );
  return confirm(question);
}
