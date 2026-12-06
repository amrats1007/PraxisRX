import type { Row } from "../shared/api";

export interface DiagnosisTreeEntry {
  item: Row;
  /** Position of the entry in the stored (flat) catalog list. */
  index: number;
  /** Zero for a main diagnosis, one for its direct sub-diagnoses, … */
  depth: number;
  /** Outline number such as "2.1.3". */
  number: string;
  /** Ids of the ancestors, nearest last. */
  ancestors: string[];
  childCount: number;
}

/**
 * Orders a flat diagnosis list as a depth-first tree. Siblings keep their
 * stored order. An entry whose parent is absent (for example a disabled parent
 * filtered out of a clinical list) or that belongs to a cycle is shown as a
 * main diagnosis, so every entry stays reachable.
 */
export function diagnosisTree(items: Row[]): DiagnosisTreeEntry[] {
  const ids = new Set(items.map((item) => item.id));
  const children = new Map<string, number[]>();
  const roots: number[] = [];
  const parentOf = (item: Row) =>
    item.parentId && item.parentId !== item.id && ids.has(item.parentId)
      ? String(item.parentId)
      : "";
  items.forEach((item, index) => {
    const parent = parentOf(item);
    if (!parent) roots.push(index);
    else children.set(parent, [...(children.get(parent) || []), index]);
  });
  const out: DiagnosisTreeEntry[] = [];
  const placed = new Set<number>();
  const visit = (
    index: number,
    depth: number,
    number: string,
    ancestors: string[],
  ) => {
    if (placed.has(index)) return;
    placed.add(index);
    const item = items[index];
    const kids = (children.get(item.id) || []).filter((i) => !placed.has(i));
    out.push({
      item,
      index,
      depth,
      number,
      ancestors,
      childCount: kids.length,
    });
    kids.forEach((child, position) =>
      visit(child, depth + 1, `${number}.${position + 1}`, [
        ...ancestors,
        item.id,
      ]),
    );
  };
  roots.forEach((index, position) => visit(index, 0, String(position + 1), []));
  // Entries caught in a parent cycle have no root; surface them at the top level.
  let next = roots.length;
  items.forEach((_, index) => {
    if (!placed.has(index)) visit(index, 0, String(++next), []);
  });
  return out;
}

export function diagnosisName(item: Row, ar: boolean) {
  return String(
    (ar ? item.nameAr : item.nameEn) || item.nameAr || item.nameEn || "",
  ).trim();
}

/**
 * Indents an option label by its level. Em spaces survive inside native
 * <option> text, unlike ordinary spaces which browsers collapse.
 */
/**
 * Option text matching the Diagnosis Catalog side tree: "2.1. · code · name",
 * indented by level. Each part is a Unicode isolate (the plain-text form of
 * <bdi>), so numbers, codes and mixed-script names keep their order in both
 * directions inside a native <option>.
 */
export function diagnosisTreeOptionLabel(
  entry: DiagnosisTreeEntry,
  name: string,
) {
  const isolate = (text: string) => `⁨${text}⁩`;
  const code = String(entry.item.code ?? "").trim();
  const label = [`${entry.number}.`, code, name]
    .filter(Boolean)
    .map(isolate)
    .join(" · ");
  return " ".repeat(entry.depth * 2) + label;
}

export function diagnosisOptionLabel(entry: DiagnosisTreeEntry, label: string) {
  // A direction-neutral bullet reads the same in Arabic and English.
  return entry.depth ? `${" ".repeat(entry.depth)}• ${label}` : label;
}
