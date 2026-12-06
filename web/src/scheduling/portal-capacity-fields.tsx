import { useId } from "react";
import { list, type Row } from "../shared/api";
import type { Lang } from "../shared/i18n";
import { useApp } from "../shared/ui";
import "./portal-capacity-fields.css";

export type PortalCapacityDraft = {
  daily: string;
  total: string;
  visitTypes: { visitType: string; daily: string }[];
};

export type PortalLimits = {
  daily?: number;
  total?: number;
  visitTypes?: { visitType: string; daily?: number }[];
};

export function portalCapacityDrafts(current: Row = {}): PortalCapacityDraft {
  const limits = current.portalLimits;
  return {
    daily: String(limits?.daily ?? ""),
    total: String(limits?.total ?? ""),
    visitTypes: list(limits?.visitTypes).map((type) => ({
      visitType: String(type.visitType),
      daily: String(type.daily ?? ""),
    })),
  };
}

export function portalCapacityValue(
  draft: PortalCapacityDraft,
  visitTypes: Row[],
  lang: Lang,
): PortalLimits {
  const value = (count: string, label: string): number | undefined => {
    if (!count.trim()) return undefined;
    const parsed = Number(count);
    if (!Number.isSafeInteger(parsed) || parsed < 0)
      throw new Error(
        lang === "ar"
          ? `أدخل عدداً صحيحاً غير سالب للحد ${label}، أو اترك الحقل فارغاً ليكون بلا حد`
          : `Enter a non-negative whole number for ${label}, or leave it blank for no limit`,
      );
    return parsed;
  };
  const daily = value(
    draft.daily,
    lang === "ar" ? "اليومي لحجوزات البوابة" : "daily portal bookings",
  );
  const total = value(
    draft.total,
    lang === "ar" ? "الإجمالي لحجوزات البوابة" : "total portal bookings",
  );
  const typeLimits = visitTypes.flatMap((type) => {
    const typeDraft = draft.visitTypes.find((row) => row.visitType === type.id);
    if (!typeDraft) return [];
    const daily = value(
      typeDraft.daily,
      lang === "ar"
        ? `اليومي لحجوزات البوابة لنوع الزيارة ${type.nameAr}`
        : `daily portal bookings for ${type.nameEn}`,
    );
    return daily === undefined ? [] : [{ visitType: String(type.id), daily }];
  });
  return {
    ...(daily === undefined ? {} : { daily }),
    ...(total === undefined ? {} : { total }),
    ...(typeLimits.length ? { visitTypes: typeLimits } : {}),
  };
}

export function PortalCapacityEditor({
  draft,
  onChange,
  visitTypes,
  showHeading = true,
}: {
  draft: PortalCapacityDraft;
  onChange: (draft: PortalCapacityDraft) => void;
  visitTypes: Row[];
  showHeading?: boolean;
}) {
  const { lang } = useApp();
  const helpId = useId();
  const field = (
    label: string,
    value: string,
    update: (value: string) => void,
    help?: string,
  ) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        lang="en"
        min={0}
        step={1}
        value={value}
        placeholder={lang === "ar" ? "بلا حد" : "No limit"}
        aria-label={label}
        aria-describedby={helpId}
        onChange={(event) => update(event.target.value)}
      />
      {help && <small>{help}</small>}
    </label>
  );
  const updateType = (visitType: string, daily: string) => {
    const existing = draft.visitTypes.some(
      (row) => row.visitType === visitType,
    );
    onChange({
      ...draft,
      visitTypes: existing
        ? draft.visitTypes.map((row) =>
            row.visitType === visitType ? { ...row, daily } : row,
          )
        : [...draft.visitTypes, { visitType, daily }],
    });
  };
  return (
    <div
      className="wide portal-capacity-editor"
      role="group"
      aria-label={
        lang === "ar"
          ? "حدود الحجز عبر بوابة المرضى"
          : "Patient Portal Booking Limits"
      }
    >
      <div className="portal-capacity-heading">
        {showHeading && (
          <h3>
            {lang === "ar"
              ? "حدود الحجز عبر بوابة المرضى"
              : "Patient Portal Booking Limits"}
          </h3>
        )}
        <p className="muted small" id={helpId}>
          {lang === "ar" ? (
            <>
              تحتسب هذه الحدود حجوزات أولياء الأمور عبر البوابة فقط، وتشمل
              الزيارات العادية والعاجلة معاً.
              <br />
              تُطبّق جميع الحدود معاً؛ الحقل الفارغ بلا حد، والصفر يمنع الحجز
              عبر البوابة للفئة المحددة.
            </>
          ) : (
            "These limits count bookings made by guardians through the portal, with normal and urgent visits counted together. All limits apply together; blank means no limit, and zero prevents portal bookings for that category."
          )}
        </p>
      </div>
      <div className="portal-capacity-overall">
        {field(
          lang === "ar"
            ? "الحد اليومي لجميع حجوزات البوابة"
            : "Daily Limit for All Portal Bookings",
          draft.daily,
          (daily) => onChange({ ...draft, daily }),
          lang === "ar"
            ? "إجمالي الحجوزات عبر البوابة لكل تاريخ زيارة، لجميع أنواع الزيارات."
            : "Total portal bookings for each visit date, across all visit types.",
        )}
        {field(
          lang === "ar"
            ? "الحد الإجمالي لحجوزات البوابة القادمة"
            : "Total Limit for Upcoming Portal Bookings",
          draft.total,
          (total) => onChange({ ...draft, total }),
          lang === "ar"
            ? "جميع الحجوزات عبر البوابة غير الملغاة التي لم ينته موعدها بعد، عبر جميع التواريخ."
            : "All non-cancelled portal bookings whose appointment has not ended yet, across all dates.",
        )}
      </div>
      {visitTypes.some((type) => type.enabled !== false) && (
        <div className="portal-capacity-types">
          <h4>
            {lang === "ar"
              ? "حد يومي للحجز عبر البوابة حسب نوع الزيارة"
              : "Daily Portal Limit by Visit Type"}
          </h4>
          <div className="portal-capacity-type-grid">
            {visitTypes
              .filter((type) => type.enabled !== false)
              .map((type) => {
                const typeName = String(
                  (lang === "ar" ? type.nameAr : type.nameEn) ||
                    (lang === "ar" ? "نوع زيارة جديد" : "New Visit Type"),
                );
                return (
                  <div className="portal-capacity-type" key={type.id}>
                    {field(
                      typeName,
                      draft.visitTypes.find((row) => row.visitType === type.id)
                        ?.daily || "",
                      (daily) => updateType(String(type.id), daily),
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}
