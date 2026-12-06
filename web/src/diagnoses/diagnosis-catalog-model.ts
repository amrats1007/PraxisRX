import type { Row } from "../shared/api";

export type DiagnosisStatusFilter =
  | "all"
  | "enabled"
  | "disabled"
  | "incomplete"
  | "uncoded"
  | "duplicates";

/** Same rule as the server: whitespace runs collapse and case is ignored. */
export function normalizedDiagnosisName(value: unknown) {
  return String(value ?? "")
    .trim()
    .split(/\s+/)
    .join(" ")
    .toLocaleLowerCase();
}

const arabicScript = /[؀-ۿݐ-ݿࢠ-ࣿ]/;

/**
 * A diagnosis added by a clinician during a visit carries one typed name in
 * both languages. It is flagged until the administration supplies a proper
 * English name, so it can be found and completed.
 */
export function diagnosisNeedsEnglishName(item: Row) {
  const ar = normalizedDiagnosisName(item.nameAr);
  const en = normalizedDiagnosisName(item.nameEn);
  return !en || arabicScript.test(en) || (!!ar && ar === en);
}

export function diagnosisHasCode(item: Row) {
  return !!String(item.code ?? "").trim();
}

/**
 * Ids of entries that share a name (in either language) or a code with
 * another entry, mapped to the ids they collide with.
 */
export function diagnosisDuplicates(items: Row[]) {
  const groups = new Map<string, string[]>();
  const add = (key: string, id: string) => {
    const ids = groups.get(key) || [];
    if (!ids.includes(id)) ids.push(id);
    groups.set(key, ids);
  };
  for (const item of items) {
    if (!item?.id) continue;
    for (const name of [item.nameAr, item.nameEn]) {
      const value = normalizedDiagnosisName(name);
      if (value) add("name:" + value, item.id);
    }
    const code = normalizedDiagnosisName(item.code);
    if (code) add("code:" + code, item.id);
  }
  const out = new Map<string, Set<string>>();
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      const others = out.get(id) || new Set<string>();
      ids.forEach((other) => other !== id && others.add(other));
      out.set(id, others);
    }
  }
  return out;
}

export function diagnosisMatchesStatus(
  item: Row,
  status: DiagnosisStatusFilter,
  duplicates: Map<string, Set<string>>,
) {
  switch (status) {
    case "enabled":
      return !!item.enabled;
    case "disabled":
      return !item.enabled;
    case "incomplete":
      return diagnosisNeedsEnglishName(item);
    case "uncoded":
      return !diagnosisHasCode(item);
    case "duplicates":
      return duplicates.has(item.id);
    default:
      return true;
  }
}

export function diagnosisCatalogSummary(items: Row[]) {
  const ids = new Set(items.map((item) => item.id));
  const duplicates = diagnosisDuplicates(items);
  return {
    total: items.length,
    enabled: items.filter((item) => item.enabled).length,
    main: items.filter((item) => !item.parentId || !ids.has(item.parentId))
      .length,
    incomplete: items.filter(diagnosisNeedsEnglishName).length,
    uncoded: items.filter((item) => !diagnosisHasCode(item)).length,
    duplicates: duplicates.size,
  };
}

/**
 * The direct parent when it is disabled. Clinical pickers drop disabled
 * entries, so an enabled child of a disabled parent appears at the top level.
 */
export function disabledDiagnosisParent(
  item: Row,
  items: Row[],
): Row | undefined {
  if (!item.parentId || item.parentId === item.id) return undefined;
  const parent = items.find((other) => other.id === item.parentId);
  return parent && !parent.enabled ? parent : undefined;
}
