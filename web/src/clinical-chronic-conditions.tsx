import { useState } from "react";
import { HeartPulse } from "lucide-react";
import { parse, type Row } from "./api";
import { displayLocale } from "./i18n";
import { State, useApp, type useResource } from "./ui";
import Modal from "./modal";

export function ClinicalChronicConditions({
  profile,
  draftProfiles,
  canRead,
}: {
  profile: ReturnType<typeof useResource<Row>>;
  draftProfiles: ReturnType<typeof useResource<Row[]>>;
  canRead: boolean;
}) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const [opened, setOpened] = useState<"signed" | "draft" | null>(null);
  const draft = draftProfiles.data?.find(
    (record) =>
      record.kind === "longitudinal_history" && record.status === "draft",
  );
  const body = parse(profile.data?.body),
    draftBody = parse(draft?.body);
  const signedAssessment = body?.profile || body || {};
  const draftAssessment = draftBody?.profile || draftBody || {};
  const conditions = (assessment: Row): Row[] =>
    Array.isArray(assessment.chronicConditions)
      ? assessment.chronicConditions
      : [];
  const conditionDate = (value?: string) => {
    if (!value) return "—";
    const date = new Date(value.length === 10 ? value + "T12:00:00Z" : value);
    return Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "short",
          timeZone: "Africa/Cairo",
        }).format(date)
      : value;
  };
  const renderEntries = (entries: Row[]) => (
    <div className="clinical-condition-entries">
      {entries.map((condition, index) => (
        <dl className="clinical-condition-entry" key={index}>
          <div>
            <dt>{ar ? "المرض" : "Condition"}</dt>
            <dd>
              <strong>{condition.name || "—"}</strong>
            </dd>
          </div>
          <div>
            <dt>{t("status")}</dt>
            <dd>{t(condition.status || "unknown")}</dd>
          </div>
          <div>
            <dt>{ar ? "تاريخ البداية" : "Since"}</dt>
            <dd>{conditionDate(condition.sinceDate)}</dd>
          </div>
          {condition.notes && (
            <div className="clinical-condition-notes">
              <dt>{t("notes")}</dt>
              <dd>{condition.notes}</dd>
            </div>
          )}
        </dl>
      ))}
    </div>
  );
  const renderAssessment = (assessment: Row, source: "signed" | "draft") => {
    const entries = conditions(assessment);
    return (
      <div className="clinical-condition-assessment">
        {assessment.conditionAssessment === "recorded" && entries.length ? (
          <>
            {renderEntries(entries.slice(0, 2))}
            <button
              type="button"
              className="clinical-overview-link"
              onClick={() => setOpened(source)}
            >
              {ar ? "التفاصيل" : "Details"}
            </button>
          </>
        ) : (
          <span>
            {assessment.conditionAssessment === "none"
              ? ar
                ? "لا توجد أمراض مزمنة حسب التقييم المسجل"
                : "No chronic conditions in the recorded assessment"
              : ar
                ? "الأمراض المزمنة غير معلومة؛ لم يُسجل تقييم."
                : "Chronic-condition status unknown; no assessment recorded."}
          </span>
        )}
      </div>
    );
  };
  return (
    <>
      <section
        className="clinical-chronic-conditions"
        aria-label={
          ar ? "الأمراض المزمنة المسجلة" : "Recorded chronic conditions"
        }
      >
        <strong>
          <HeartPulse size={18} />
          {ar ? "الأمراض المزمنة" : "Chronic conditions"}
        </strong>
        {!canRead ? (
          <span>
            {ar
              ? "عرض السجل غير متاح لهذا الحساب"
              : "Clinical history is not available to this account"}
          </span>
        ) : (
          <div className="clinical-condition-assessments">
            <State resource={profile}>
              {(profile.data || !draft) &&
                renderAssessment(signedAssessment, "signed")}
            </State>
            <State resource={draftProfiles}>
              {draft && renderAssessment(draftAssessment, "draft")}
            </State>
          </div>
        )}
      </section>
      {opened && (
        <Modal
          title={ar ? "الأمراض المزمنة المسجلة" : "Recorded chronic conditions"}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setOpened(null)}
        >
          <p className="muted">
            {opened === "draft"
              ? ar
                ? "مسودة غير موقعة"
                : "Unsigned draft"
              : ar
                ? "تقييم موقع"
                : "Signed assessment"}
          </p>
          {renderEntries(
            conditions(opened === "draft" ? draftAssessment : signedAssessment),
          )}
        </Modal>
      )}
    </>
  );
}
