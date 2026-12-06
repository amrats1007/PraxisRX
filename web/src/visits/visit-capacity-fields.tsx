import { useId } from "react";
import { list, type Row } from "../shared/api";
import { weekdayLabel, type WorkingDay } from "../clinic-settings/clinic-setup-fields";
import type { Lang } from "../shared/i18n";
import { useApp } from "../shared/ui";
import "./visit-capacity-fields.css";

export type VisitTypeCapacityDraft = {
  visitType: string;
  normal: string;
  urgent: string;
};
export type VisitCapacityDraft = {
  day: number;
  normal: string;
  urgent: string;
  visitTypes: VisitTypeCapacityDraft[];
};
type CapacityLimit = { normal?: number; urgent?: number };
export type DailyVisitLimit = CapacityLimit & {
  day: number;
  visitTypes?: (CapacityLimit & { visitType: string })[];
};

export function visitCapacityDrafts(current: Row = {}): VisitCapacityDraft[] {
  return Array.from({ length: 7 }, (_, day) => {
    const limit = list(current.dailyLimits).find((row) => row.day === day);
    return {
      day,
      normal: String(limit?.normal ?? ""),
      urgent: String(limit?.urgent ?? ""),
      visitTypes: list(limit?.visitTypes).map((type) => ({
        visitType: String(type.visitType),
        normal: String(type.normal ?? ""),
        urgent: String(type.urgent ?? ""),
      })),
    };
  });
}

export function visitCapacityValue(
  drafts: VisitCapacityDraft[],
  days: WorkingDay[],
  visitTypes: Row[],
  lang: Lang,
): DailyVisitLimit[] {
  const value = (draft: string, label: string): number | undefined => {
    if (!draft.trim()) return undefined;
    const count = Number(draft);
    if (!Number.isSafeInteger(count) || count < 0)
      throw new Error(
        lang === "ar"
          ? `أدخل عدداً صحيحاً غير سالب للحد ${label}، أو اترك الحقل فارغاً ليكون بلا حد`
          : `Enter a non-negative whole number for ${label}, or leave it blank for no limit`,
      );
    return count;
  };
  const limits = (draft: { normal: string; urgent: string }, label: string) => {
    const normal = value(draft.normal, label);
    const urgent = value(draft.urgent, label);
    return {
      ...(normal === undefined ? {} : { normal }),
      ...(urgent === undefined ? {} : { urgent }),
    };
  };
  return days
    .map(({ day }): DailyVisitLimit | undefined => {
      const draft = drafts.find((row) => row.day === day);
      if (!draft) return undefined;
      const name = weekdayLabel(day, lang);
      const total = limits(draft, name);
      const typeLimits = visitTypes.flatMap((type) => {
        const typeDraft = draft.visitTypes.find(
          (row) => row.visitType === type.id,
        );
        if (!typeDraft) return [];
        const limit = limits(
          typeDraft,
          `${name} / ${lang === "ar" ? type.nameAr : type.nameEn}`,
        );
        return Object.keys(limit).length
          ? [{ visitType: String(type.id), ...limit }]
          : [];
      });
      if (!Object.keys(total).length && !typeLimits.length) return undefined;
      return {
        day,
        ...total,
        ...(typeLimits.length ? { visitTypes: typeLimits } : {}),
      };
    })
    .filter((limit): limit is DailyVisitLimit => limit !== undefined)
    .sort((a, b) => a.day - b.day);
}

export function WeeklyVisitCapacityEditor({
  days,
  visitTypes,
  capacities,
  onChange,
}: {
  days: WorkingDay[];
  visitTypes: Row[];
  capacities: VisitCapacityDraft[];
  onChange: (capacities: VisitCapacityDraft[]) => void;
}) {
  const { lang } = useApp();
  const helpId = useId();
  const update = (
    day: number,
    priority: "normal" | "urgent",
    value: string,
    visitType?: string,
  ) =>
    onChange(
      capacities.map((row) => {
        if (row.day !== day) return row;
        if (!visitType) return { ...row, [priority]: value };
        const existing = row.visitTypes.find(
          (type) => type.visitType === visitType,
        );
        return {
          ...row,
          visitTypes: existing
            ? row.visitTypes.map((type) =>
                type.visitType === visitType
                  ? { ...type, [priority]: value }
                  : type,
              )
            : [
                ...row.visitTypes,
                { visitType, normal: "", urgent: "", [priority]: value },
              ],
        };
      }),
    );
  const field = (
    day: number,
    priority: "normal" | "urgent",
    value: string,
    label: string,
    visitType?: string,
  ) => (
    <label className="field">
      <span>
        {priority === "normal"
          ? lang === "ar"
            ? "زيارات عادية / يوم"
            : "Normal Visits / Day"
          : lang === "ar"
            ? "زيارات عاجلة / يوم"
            : "Urgent Visits / Day"}
      </span>
      <input
        type="number"
        lang="en"
        min={0}
        step={1}
        value={value}
        placeholder={lang === "ar" ? "بلا حد" : "No limit"}
        aria-label={label}
        aria-describedby={helpId}
        onChange={(event) =>
          update(day, priority, event.target.value, visitType)
        }
      />
    </label>
  );
  return (
    <div
      className="wide visit-capacity-editor"
      role="group"
      aria-label={lang === "ar" ? "حدود الحجز اليومية" : "Daily Booking Limits"}
    >
      <h3>{lang === "ar" ? "حدود الحجز اليومية" : "Daily Booking Limits"}</h3>
      <p className="muted small" id={helpId}>
        {lang === "ar"
          ? "حدود يومية للزيارات العادية والعاجلة، إجمالاً ولكل نوع زيارة. الحقل الفارغ بلا حد؛ الصفر يوقف حجز بوابة المريض لهذه الفئة. يظل الحجز بواسطة الموظفين متاحاً. يُطبّق إجمالي اليوم وحد نوع الزيارة معاً."
          : "Daily limits for normal and urgent visits, in total and for each visit type. Blank means no limit; zero stops patient-portal booking for that category. Staff booking remains available. Daily totals and visit-type limits both apply."}
      </p>
      {!days.some((day) => day.enabled) && (
        <p className="muted small">
          {lang === "ar"
            ? "اختر أيام العمل لإدخال حدود الحجز لكل يوم."
            : "Select working days to enter each day's booking limits."}
        </p>
      )}
      <div className="visit-capacity-days">
        {days
          .filter((day) => day.enabled)
          .map((row) => {
            const name = weekdayLabel(row.day, lang);
            const draft = capacities.find((limit) => limit.day === row.day);
            return (
              <section
                className="visit-capacity-day"
                key={row.day}
                aria-label={name}
              >
                <h4>{name}</h4>
                <div className="visit-capacity-total">
                  <strong>
                    {lang === "ar" ? "إجمالي اليوم" : "Daily Total"}
                  </strong>
                  {field(
                    row.day,
                    "normal",
                    draft?.normal || "",
                    lang === "ar"
                      ? `الحد اليومي للزيارات العادية يوم ${name}`
                      : `${name} daily normal limit`,
                  )}
                  {field(
                    row.day,
                    "urgent",
                    draft?.urgent || "",
                    lang === "ar"
                      ? `الحد اليومي للزيارات العاجلة يوم ${name}`
                      : `${name} daily urgent limit`,
                  )}
                </div>
                {visitTypes
                  .filter((type) => type.enabled !== false)
                  .map((type) => {
                    const typeName = String(
                      (lang === "ar" ? type.nameAr : type.nameEn) ||
                        (lang === "ar" ? "نوع زيارة جديد" : "New Visit Type"),
                    );
                    const typeDraft = draft?.visitTypes.find(
                      (limit) => limit.visitType === type.id,
                    );
                    return (
                      <div className="visit-capacity-type" key={type.id}>
                        <strong>{typeName}</strong>
                        {field(
                          row.day,
                          "normal",
                          typeDraft?.normal || "",
                          lang === "ar"
                            ? `الحد اليومي للزيارات العادية لنوع الزيارة ${typeName} يوم ${name}`
                            : `${name} normal limit: ${typeName}`,
                          type.id,
                        )}
                        {field(
                          row.day,
                          "urgent",
                          typeDraft?.urgent || "",
                          lang === "ar"
                            ? `الحد اليومي للزيارات العاجلة لنوع الزيارة ${typeName} يوم ${name}`
                            : `${name} urgent limit: ${typeName}`,
                          type.id,
                        )}
                      </div>
                    );
                  })}
              </section>
            );
          })}
      </div>
    </div>
  );
}
