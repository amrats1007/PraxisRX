import type { Row } from "../shared/api";

const POLICY_KINDS = ["terms", "privacy", "refund"];

/**
 * The policies a guardian must accept: one current version of each kind the
 * clinic requires at sign-up, all in one language (the interface language
 * when every required kind is published in it). Mirrors requiredPolicyKinds
 * in internal/auth/policies.go: a kind stays required unless a published
 * version says otherwise, so an unpublished required kind leaves the
 * selection incomplete.
 */
export function policySelection(
  policies: Row[],
  preferred: string,
): { policies: Row[]; complete: boolean } {
  const kinds = POLICY_KINDS.filter(
    (kind) =>
      !policies.some(
        (policy) => policy.kind === kind && policy.required === false,
      ),
  );
  for (const language of [
    preferred,
    ...["ar", "en"].filter((value) => value !== preferred),
  ]) {
    const selected = kinds
      .map((kind) =>
        policies.find(
          (policy) => policy.kind === kind && policy.language === language,
        ),
      )
      .filter(Boolean) as Row[];
    if (selected.length === kinds.length)
      return { policies: selected, complete: true };
  }
  return {
    policies: policies.filter(
      (policy) => policy.language === preferred && kinds.includes(policy.kind),
    ),
    complete: false,
  };
}
