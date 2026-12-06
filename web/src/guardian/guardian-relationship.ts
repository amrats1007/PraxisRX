import { field, type Row } from "../shared/api";
import type { Lang } from "../shared/i18n";

const relationships: Record<string, [string, string]> = {
  parent: ["أحد الوالدين", "Parent"],
  mother: ["الأم", "Mother"],
  father: ["الأب", "Father"],
  guardian: ["ولي الأمر", "Guardian"],
  grandparent: ["أحد الأجداد", "Grandparent"],
};

/** The guardian's relationship to a linked patient, as the guardian reads it. */
export function guardianRelationship(
  row: Row,
  lang: Lang,
  t: (key: string) => string,
) {
  const known = relationships[row.relationship];
  if (known) return known[lang === "ar" ? 0 : 1];
  return t(field(row, "relationship", "—"));
}
