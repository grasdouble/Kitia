/**
 * Reads and, on first launch, saves the shared onboarding marker before the host presents the guide.
 * @param {{ onboarding: { hasSeenOnboarding(): Promise<boolean>, markOnboardingComplete(): Promise<void> } }} ports
 * @returns {Promise<boolean>} Whether this launch should present the guide automatically.
 */
export async function prepareFirstRunGuide({ onboarding }) {
  if (await onboarding.hasSeenOnboarding()) return false;
  await onboarding.markOnboardingComplete();
  return true;
}
