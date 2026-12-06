import type { Row } from "../shared/api";

// The server sends the configured names with each record, including types
// that were disabled after booking; the clinic's list only holds active ones.
export function visitTypeName(record: Row, clinic: Row, ar: boolean) {
  const configured = (clinic.visitTypes || []).find(
    (type: Row) => type.id === record.visitType,
  );
  return (
    (ar ? record.visitTypeNameAr : record.visitTypeNameEn) ||
    configured?.[ar ? "nameAr" : "nameEn"] ||
    (ar ? record.visitTypeNameEn : record.visitTypeNameAr) ||
    configured?.[ar ? "nameEn" : "nameAr"] ||
    record.visitType
  );
}
