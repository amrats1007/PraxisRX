import { HeartPulse, ShieldAlert } from "lucide-react";
import { type Row } from "./api";
import { emptyDataText, isEmptyDataText } from "./i18n";
import { fileDate } from "./patient-file-date";
import { State, useApp, type useResource } from "./ui";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import { clinicalHistoryAssessment } from "./clinical-history-summary-model";
import "./clinical-history-summary.css";

export function ClinicalHistorySummary({
  kind,
  profile,
  history,
  canRead,
}: {
  kind: "allergy" | "condition";
  profile: ReturnType<typeof useResource<Row>>;
  history: ReturnType<typeof useResource<Row[]>>;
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
      : "Chronic Conditions";
  const Icon = allergy ? ShieldAlert : HeartPulse;
  const resource = {
    ...history,
    loading: profile.loading || history.loading,
    error: profile.error || history.error,
    reload: () => {
      profile.reload();
      history.reload();
    },
  };
  const sources =
    !resource.loading && !resource.error
      ? [
          {
            key: "saved",
            assessment: clinicalHistoryAssessment(
              [
                ...(history.data || []),
                ...(profile.data
                  ? [{ ...profile.data, kind: "longitudinal_history" }]
                  : []),
              ],
              kind,
            ),
          },
        ]
      : [];
  const entries = (current: Row): Row[] =>
    current[assessmentKey] === "recorded" && Array.isArray(current[entriesKey])
      ? current[entriesKey]
      : [];
  const count = sources.reduce(
    (total, source) => total + entries(source.assessment).length,
    0,
  );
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
    : resource.error || resource.loading
      ? ""
      : empty(sources.at(-1)?.assessment || {});
  const date = (value?: string) => {
    if (!value) return "—";
    const formatted = fileDate(
      value.length === 10 ? value + "T12:00:00Z" : value,
      lang,
    );
    return formatted === "—" ? value : formatted;
  };
  return (
    <section
      className={allergy ? "clinical-allergies" : "clinical-chronic-conditions"}
      data-recorded={names.length > 0}
      aria-label={
        allergy ? (ar ? "الحساسية المسجلة" : "Recorded Allergies") : title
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
            hasData={count > 0}
            text={text}
            title={title}
            forceDetails={names.length > 0}
            detailsLabel={ar ? "التفاصيل" : "Details"}
            detailsDialog={{
              titleIcon: <Icon size={22} aria-hidden="true" />,
              titleBadge: (
                <span className="clinical-history-detail-count">
                  <bdi dir="ltr">{count}</bdi>
                </span>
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
                          className={`clinical-history-detail-card ${allergy ? "clinical-history-allergy-row" : "clinical-history-condition-card"}`}
                          key={index}
                        >
                          {allergy ? (
                            <>
                              <span className="clinical-history-detail-number">
                                {index + 1}
                              </span>
                              <dl className="clinical-history-allergy-fields">
                                <div>
                                  <dt>{ar ? "المسبب:" : "Allergen:"}</dt>
                                  <dd>
                                    <bdi dir="auto">{entry.name || "—"}</bdi>
                                  </dd>
                                </div>
                                <div>
                                  <dt>{t("severity")}:</dt>
                                  <dd
                                    className="clinical-history-allergy-severity"
                                    data-severe={/severe|شديد/i.test(
                                      entry.severity || "",
                                    )}
                                  >
                                    <bdi dir="auto">
                                      {entry.severity ? t(entry.severity) : "—"}
                                    </bdi>
                                  </dd>
                                </div>
                                <div>
                                  <dt>{ar ? "التفاعل:" : "Reaction:"}</dt>
                                  <dd>
                                    <bdi dir="auto">
                                      {entry.reaction || "—"}
                                    </bdi>
                                  </dd>
                                </div>
                              </dl>
                            </>
                          ) : (
                            <>
                              <span className="clinical-history-detail-number">
                                {index + 1}
                              </span>
                              <header>
                                <dl className="clinical-history-condition-fields">
                                  <div>
                                    <dt>{ar ? "المرض:" : "Condition:"}</dt>
                                    <dd>
                                      <bdi dir="auto">{entry.name || "—"}</bdi>
                                    </dd>
                                  </div>
                                  <div>
                                    <dt>{t("status")}:</dt>
                                    <dd
                                      className="clinical-history-condition-status"
                                      data-status={entry.status || "unknown"}
                                    >
                                      <bdi dir="auto">
                                        {t(entry.status || "unknown")}
                                      </bdi>
                                    </dd>
                                  </div>
                                  <div className="clinical-history-detail-date">
                                    <dt>
                                      {ar ? "تاريخ البداية:" : "Start Date:"}
                                    </dt>
                                    <dd>
                                      <bdi dir="ltr">
                                        {date(entry.sinceDate)}
                                      </bdi>
                                    </dd>
                                  </div>
                                </dl>
                              </header>
                              <dl className="clinical-history-condition-fields clinical-history-condition-secondary">
                                <div className="clinical-history-detail-notes">
                                  <dt>{t("notes")}:</dt>
                                  <dd dir={entry.notes ? "auto" : undefined}>
                                    {entry.notes || "—"}
                                  </dd>
                                </div>
                              </dl>
                            </>
                          )}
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
          <State resource={resource}>{null}</State>
        </div>
      )}
    </section>
  );
}
