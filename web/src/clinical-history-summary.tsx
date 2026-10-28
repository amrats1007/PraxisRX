import { HeartPulse, ShieldAlert } from "lucide-react";
import { parse, type Row } from "./api";
import { emptyDataText, isEmptyDataText } from "./i18n";
import { fileDate } from "./patient-file-date";
import { State, useApp, type useResource } from "./ui";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import "./clinical-history-summary.css";

export function ClinicalHistorySummary({
  kind,
  profile,
  canRead,
}: {
  kind: "allergy" | "condition";
  profile: ReturnType<typeof useResource<Row>>;
  canRead: boolean;
}) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const allergy = kind === "allergy";
  const assessmentKey = allergy ? "allergyAssessment" : "conditionAssessment";
  const entriesKey = allergy ? "allergies" : "chronicConditions";
  const title = allergy
    ? ar
      ? "الحساسية"
      : "Allergies"
    : ar
      ? "الأمراض المزمنة"
      : "Chronic conditions";
  const detailTitle = allergy
    ? ar
      ? "الحساسية المسجلة ومسبباتها"
      : "Recorded allergies and triggers"
    : ar
      ? "الأمراض المزمنة المسجلة"
      : "Recorded chronic conditions";
  const Icon = allergy ? ShieldAlert : HeartPulse;
  const body = parse(profile.data?.body);
  const sources =
    !profile.loading && !profile.error
      ? [
          {
            key: "saved",
            assessment: body?.profile || body || {},
            recorded: !!profile.data,
          },
        ]
      : [];
  const entries = (current: Row): Row[] =>
    current[assessmentKey] === "recorded" && Array.isArray(current[entriesKey])
      ? current[entriesKey]
      : [];
  const names = [
    ...new Set(
      sources.flatMap((source) =>
        entries(source.assessment).map((entry) =>
          String(entry.name || "—").trim(),
        ),
      ),
    ),
  ];
  const entryCount = sources.reduce(
    (total, source) => total + entries(source.assessment).length,
    0,
  );
  const empty = (current: Row) =>
    current[assessmentKey] === "none"
      ? allergy
        ? ar
          ? "لا توجد حساسية حسب التقييم المسجل"
          : "No allergies in the recorded assessment"
        : ar
          ? "لا توجد أمراض مزمنة حسب التقييم المسجل"
          : "No chronic conditions in the recorded assessment"
      : emptyDataText(
          ar,
          allergy
            ? "clinicalAllergyDetails"
            : "clinicalChronicConditionDetails",
        );
  const text = names.length
    ? names.join(" | ")
    : profile.error || profile.loading
      ? ""
      : empty(sources.at(-1)?.assessment || {});
  const date = (value?: string) => {
    if (!value) return "—";
    const formatted = fileDate(
      value.length === 10 ? value + "T12:00:00Z" : value,
    );
    return formatted === "—" ? value : formatted;
  };
  return (
    <section
      className={allergy ? "clinical-allergies" : "clinical-chronic-conditions"}
      data-recorded={names.length > 0}
      aria-label={
        allergy ? (ar ? "الحساسية المسجلة" : "Recorded allergies") : detailTitle
      }
    >
      <strong>
        <Icon size={18} aria-hidden="true" />
        {title}
      </strong>
      {!canRead ? (
        <span>
          {ar
            ? "عرض السجل غير متاح لهذا الحساب"
            : "Clinical history is not available to this account"}
        </span>
      ) : (
        <div className="clinical-history-summary-content">
          <ClinicalSummaryValue
            text={text}
            title={detailTitle}
            forceDetails={names.length > 0}
            detailsLabel={ar ? "التفاصيل" : "Details"}
            detailsDialog={{
              titleIcon: <Icon size={22} aria-hidden="true" />,
              subtitle: (
                <>
                  <span>
                    {allergy
                      ? ar
                        ? "عدد مسببات الحساسية"
                        : "Recorded allergy triggers"
                      : ar
                        ? "عدد الأمراض المزمنة"
                        : "Recorded chronic conditions"}
                  </span>
                  <span className="clinical-history-detail-count">
                    {entryCount}
                  </span>
                </>
              ),
              className: `clinical-history-summary-dialog clinical-history-summary-dialog-${kind}`,
              closeAction: true,
            }}
            details={
              <div className="clinical-history-detail-groups" data-kind={kind}>
                {sources.map((source) => (
                  <section
                    className="clinical-history-detail-group"
                    data-source={source.key}
                    key={source.key}
                  >
                    <div className="clinical-history-detail-list">
                      {entries(source.assessment).map((entry, index) => (
                        <article
                          className="clinical-history-detail-card"
                          key={index}
                        >
                          <header>
                            <span
                              className="clinical-history-detail-number"
                              aria-hidden="true"
                            >
                              {index + 1}
                            </span>
                            <h3>
                              <bdi dir="auto">{entry.name || "—"}</bdi>
                            </h3>
                            <span
                              className="clinical-history-detail-status"
                              data-severe={
                                allergy &&
                                /severe|شديد/i.test(entry.severity || "")
                              }
                              data-status={
                                allergy ? undefined : entry.status || "unknown"
                              }
                            >
                              <span>
                                {allergy ? t("severity") : t("status")}
                              </span>
                              <bdi dir="auto">
                                {allergy
                                  ? entry.severity
                                    ? t(entry.severity)
                                    : "—"
                                  : t(entry.status || "unknown")}
                              </bdi>
                            </span>
                          </header>
                          <dl className="clinical-history-detail-fields">
                            {allergy ? (
                              <>
                                <div>
                                  <dt>{ar ? "التفاعل" : "Reaction"}</dt>
                                  <dd dir={entry.reaction ? "auto" : undefined}>
                                    {entry.reaction || "—"}
                                  </dd>
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="clinical-history-detail-date">
                                  <dt>{ar ? "تاريخ البداية" : "Since"}</dt>
                                  <dd>
                                    <bdi dir="ltr">{date(entry.sinceDate)}</bdi>
                                  </dd>
                                </div>
                                <div className="clinical-history-detail-notes">
                                  <dt>{t("notes")}</dt>
                                  <dd dir={entry.notes ? "auto" : undefined}>
                                    {entry.notes || "—"}
                                  </dd>
                                </div>
                              </>
                            )}
                          </dl>
                        </article>
                      ))}
                      {!entries(source.assessment).length && (
                        <p
                          className="muted"
                          data-empty-state={
                            isEmptyDataText(empty(source.assessment)) ||
                            undefined
                          }
                        >
                          {empty(source.assessment)}
                        </p>
                      )}
                    </div>
                  </section>
                ))}
              </div>
            }
          />
          <State resource={profile}>{null}</State>
        </div>
      )}
    </section>
  );
}
