import { HeartPulse, ShieldAlert } from "lucide-react";
import { parse, type Row } from "./api";
import { displayLocale, emptyDataText, isEmptyDataText } from "./i18n";
import { State, useApp, type useResource } from "./ui";
import { ClinicalSummaryValue } from "./clinical-summary-value";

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
    const parsed = new Date(value.length === 10 ? value + "T12:00:00Z" : value);
    return Number.isFinite(parsed.getTime())
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "short",
          timeZone: "Africa/Cairo",
        }).format(parsed)
      : value;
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
            details={
              <div className="clinical-history-detail-groups" data-kind={kind}>
                {sources.map((source) => (
                  <section
                    className="clinical-history-detail-group"
                    data-source={source.key}
                    key={source.key}
                  >
                    <header className="clinical-history-detail-heading">
                      <span className="clinical-history-detail-icon">
                        <Icon size={21} aria-hidden="true" />
                      </span>
                      <div>
                        <h3>
                          {allergy
                            ? ar
                              ? "مسببات الحساسية"
                              : "Allergy triggers"
                            : title}
                        </h3>
                        <p>
                          {ar
                            ? `عدد البنود: ${entries(source.assessment).length}`
                            : `${entries(source.assessment).length} recorded entries`}
                        </p>
                      </div>
                    </header>
                    <div className="clinical-history-detail-list">
                      {entries(source.assessment).map((entry, index) => (
                        <article
                          className="clinical-history-detail-card"
                          key={index}
                        >
                          <header>
                            <span className="clinical-history-detail-number">
                              {index + 1}
                            </span>
                            <h4>{entry.name || "—"}</h4>
                            <span
                              className="clinical-history-detail-status"
                              data-severe={
                                allergy &&
                                /severe|شديد/i.test(entry.severity || "")
                              }
                            >
                              {allergy
                                ? entry.severity
                                  ? t(entry.severity)
                                  : "—"
                                : t(entry.status || "unknown")}
                            </span>
                          </header>
                          <dl className="clinical-history-detail-fields">
                            {allergy ? (
                              <>
                                <div>
                                  <dt>{ar ? "التفاعل" : "Reaction"}</dt>
                                  <dd>{entry.reaction || "—"}</dd>
                                </div>
                                <div>
                                  <dt>{ar ? "الشدة" : "Severity"}</dt>
                                  <dd>
                                    {entry.severity ? t(entry.severity) : "—"}
                                  </dd>
                                </div>
                              </>
                            ) : (
                              <>
                                <div>
                                  <dt>{t("status")}</dt>
                                  <dd>{t(entry.status || "unknown")}</dd>
                                </div>
                                <div>
                                  <dt>{ar ? "تاريخ البداية" : "Since"}</dt>
                                  <dd>{date(entry.sinceDate)}</dd>
                                </div>
                                <div className="clinical-history-detail-notes">
                                  <dt>{t("notes")}</dt>
                                  <dd>{entry.notes || "—"}</dd>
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
