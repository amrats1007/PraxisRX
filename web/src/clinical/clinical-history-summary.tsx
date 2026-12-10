import { Fragment } from "react";
import { HeartPulse, ShieldAlert } from "lucide-react";
import { type Row } from "../shared/api";
import { emptyDataText, isEmptyDataText } from "../shared/i18n";
import { fileDate } from "../patients/patient-file-date";
import { Rows, State, useApp, type useResource } from "../shared/ui";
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
    ? names.join(" · ")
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
              subtitle: ar
                ? `عدد العناصر المسجلة: ${count}`
                : `Recorded items: ${count}`,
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
                    {entries(source.assessment).length ? (
                      <Rows
                        emptyContext={
                          allergy
                            ? "clinicalAllergyEntries"
                            : "clinicalChronicConditionEntries"
                        }
                        rows={entries(source.assessment)}
                        columns={
                          allergy
                            ? [
                                {
                                  key: "name",
                                  title: ar ? "المسبب" : "Allergen",
                                  render: (entry) => (
                                    <bdi dir="auto">{entry.name || "—"}</bdi>
                                  ),
                                },
                                {
                                  key: "reaction",
                                  title: ar ? "التفاعل" : "Reaction",
                                  render: (entry) => (
                                    <bdi dir="auto">
                                      {entry.reaction || "—"}
                                    </bdi>
                                  ),
                                },
                                {
                                  key: "severity",
                                  title: ar ? "الشدة" : "Severity",
                                  render: (entry) => (
                                    <bdi
                                      dir="auto"
                                      className="clinical-history-allergy-severity"
                                      data-severe={/severe|شديد/i.test(
                                        entry.severity || "",
                                      )}
                                    >
                                      {entry.severity ? t(entry.severity) : "—"}
                                    </bdi>
                                  ),
                                },
                              ]
                            : [
                                {
                                  key: "name",
                                  title: ar ? "المرض" : "Condition",
                                  render: (entry) => (
                                    <bdi dir="auto">{entry.name || "—"}</bdi>
                                  ),
                                },
                                {
                                  key: "status",
                                  title: t("status"),
                                  render: (entry) => (
                                    <bdi
                                      dir="auto"
                                      className="clinical-history-condition-status"
                                      data-status={entry.status || "unknown"}
                                    >
                                      {t(entry.status || "unknown")}
                                    </bdi>
                                  ),
                                },
                                {
                                  key: "sinceDate",
                                  title: t("date"),
                                  render: (entry) => (
                                    <bdi
                                      dir="ltr"
                                      className="clinical-history-detail-date"
                                    >
                                      {date(entry.sinceDate)}
                                    </bdi>
                                  ),
                                },
                                {
                                  key: "notes",
                                  title: t("notes"),
                                  render: (entry) => (
                                    <span
                                      className="clinical-history-detail-notes"
                                      dir={entry.notes ? "auto" : undefined}
                                    >
                                      {entry.notes || "—"}
                                    </span>
                                  ),
                                },
                              ]
                        }
                      />
                    ) : (
                      <p
                        className="muted"
                        data-empty-state={
                          isEmptyDataText(empty(source.assessment)) || undefined
                        }
                      >
                        {empty(source.assessment)}
                      </p>
                    )}
                  </section>
                ))}
              </div>
            }
          >
            {names.length > 0
              ? names.map((name, index) => (
                  <Fragment key={name}>
                    {index > 0 && " · "}
                    <bdi dir="auto">{name}</bdi>
                  </Fragment>
                ))
              : undefined}
          </ClinicalSummaryValue>
          <State resource={resource}>{null}</State>
        </div>
      )}
    </section>
  );
}
