import { list, type Row } from "../shared/api";
import type { Lang } from "../shared/i18n";
import {
  investigationCategories,
  investigationCategoryLabel,
} from "./investigation-categories";

export type InvestigationDraft = {
  source: Row;
  isNew: boolean;
  nameAr: string;
  nameEn: string;
  category: string;
  otherCategory: string;
  newCategories: string[];
  enabled: boolean;
};
export type InvestigationFilters = {
  search: string;
  category: string;
  status: "all" | "enabled" | "disabled";
};

export function investigationSettingsSnapshot(
  result: unknown,
  lang: Lang,
): { value: Row; version: number } {
  const object = (value: unknown): value is Row =>
    !!value && typeof value === "object" && !Array.isArray(value);
  const invalid = () =>
    new Error(
      lang === "ar"
        ? "تعذر تأكيد الإعدادات الحالية. أعد المحاولة."
        : "The current settings could not be confirmed. Try again.",
    );
  if (!object(result) || !object(result._versions)) throw invalid();
  const hasValue = Object.prototype.hasOwnProperty.call(
    result,
    "clinicalMasterData",
  );
  const hasVersion = Object.prototype.hasOwnProperty.call(
    result._versions,
    "clinicalMasterData",
  );
  if (!hasValue && !hasVersion) return { value: {}, version: 0 };
  const value = result.clinicalMasterData;
  const version = result._versions.clinicalMasterData;
  if (
    !hasValue ||
    !hasVersion ||
    !object(value) ||
    !Number.isSafeInteger(version) ||
    version < 0
  )
    throw invalid();
  for (const key of ["investigations", "investigationCategories"])
    if (
      value[key] !== undefined &&
      value[key] !== null &&
      !Array.isArray(value[key])
    )
      throw invalid();
  return { value, version };
}

const categoryKey = (value: string) => value.trim().toLocaleLowerCase();
const bytes = (value: string) => new TextEncoder().encode(value).length;
const searchKey = (value: unknown) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .toLocaleLowerCase();

export function investigationDraft(row?: Row): InvestigationDraft {
  return {
    source: row || { id: crypto.randomUUID() },
    isNew: !row,
    nameAr: row?.nameAr || "",
    nameEn: row?.nameEn || "",
    category: row?.category || "",
    otherCategory: "",
    newCategories: [],
    enabled: row ? !!row.enabled : true,
  };
}

export function investigationValue(
  draft: InvestigationDraft,
  catalog: Row,
  lang: Lang,
): Row {
  const ar = lang === "ar";
  const nameAr = draft.nameAr.trim(),
    nameEn = draft.nameEn.trim();
  if (!nameAr || !nameEn)
    throw new Error(
      ar
        ? "أدخل اسم الفحص بالعربية والإنجليزية."
        : "Enter the investigation name in Arabic and English.",
    );
  if (bytes(nameAr) > 300 || bytes(nameEn) > 300)
    throw new Error(
      ar
        ? "اسم الفحص طويل جدًا. اختصره ثم أعد المحاولة."
        : "The investigation name is too long. Shorten it and try again.",
    );
  const requested =
    draft.category === "other" && draft.otherCategory.trim()
      ? draft.otherCategory.trim()
      : draft.category;
  if (bytes(requested) > 200)
    throw new Error(
      ar
        ? "اسم الفئة طويل جدًا. اختصره ثم أعد المحاولة."
        : "The category name is too long. Shorten it and try again.",
    );
  const known = investigationCategories({
    ...catalog,
    investigationCategories: [
      ...(catalog.investigationCategories || []),
      ...draft.newCategories.map((value) => value.trim()),
    ],
  });
  const category =
    known.find((value) => categoryKey(value) === categoryKey(requested)) ||
    requested;
  return { ...draft.source, nameAr, nameEn, category, enabled: draft.enabled };
}

export function catalogWithInvestigation(
  catalog: Row,
  draft: InvestigationDraft,
  lang: Lang,
): Row {
  const row = investigationValue(draft, catalog, lang);
  const items = list(catalog.investigations);
  const existing = items.some((item) => item.id === row.id);
  if (!existing && items.length >= 2000)
    throw new Error(
      lang === "ar"
        ? "وصلت قائمة الفحوص إلى الحد الأقصى."
        : "The investigation catalog has reached its limit.",
    );
  const categories: string[] = [...(catalog.investigationCategories || [])];
  for (const value of draft.newCategories) {
    const name = value.trim();
    if (!name || bytes(name) > 200)
      throw new Error(
        lang === "ar" ? "أدخل اسم فئة صحيحًا." : "Enter a valid category name.",
      );
    if (!categories.some((saved) => categoryKey(saved) === categoryKey(name)))
      categories.push(name);
  }
  if (categories.length > 200)
    throw new Error(
      lang === "ar"
        ? "وصلت قائمة الفئات إلى الحد الأقصى."
        : "The category list has reached its limit.",
    );
  return {
    ...catalog,
    ...(draft.newCategories.length
      ? { investigationCategories: categories }
      : {}),
    investigations: existing
      ? items.map((item) => (item.id === row.id ? row : item))
      : [...items, row],
  };
}

export function catalogWithoutInvestigation(catalog: Row, id: string): Row {
  return {
    ...catalog,
    investigations: list(catalog.investigations).filter(
      (item) => item.id !== id,
    ),
  };
}

export function filteredInvestigations(
  catalog: Row,
  filters: InvestigationFilters,
): Row[] {
  const tokens = searchKey(filters.search).trim().split(/\s+/).filter(Boolean);
  return list(catalog.investigations).filter((item) => {
    if (
      filters.status !== "all" &&
      !!item.enabled !== (filters.status === "enabled")
    )
      return false;
    if (filters.category === "uncategorized" && item.category?.trim())
      return false;
    if (
      filters.category.startsWith("category:") &&
      categoryKey(item.category || "") !==
        categoryKey(filters.category.slice(9))
    )
      return false;
    const haystack = searchKey(
      [
        item.nameAr,
        item.nameEn,
        item.category,
        investigationCategoryLabel(item.category || "", true),
        investigationCategoryLabel(item.category || "", false),
      ].join(" "),
    );
    return tokens.every((token) => haystack.includes(token));
  });
}
