import { emptyDataText } from "./i18n";
import { useState } from "react";
import { api, parse, type Row } from "./api";
import { CommandForm, State, useApp, useResource } from "./ui";
import { ExaminationInput, examinationLabel } from "./examination-fields";
import {
  activeExaminationFields,
  visibleExaminationFields,
} from "./examination-values";

function isEmptyAnswer(value: unknown) {
  return (
    value == null ||
    (typeof value === "string" && !value.trim()) ||
    (Array.isArray(value) && !value.length)
  );
}

function hasRequiredAnswer(field: Row, value: unknown) {
  return field.type === "checkbox" ? value === true : !isEmptyAnswer(value);
}

export function ConfiguredExamination({
  patientId,
  visitId,
  current,
  draftKey,
  onSaved,
  actionsTarget,
  disabled = false,
  kind = "medical_examination",
  configuredFields,
  showRequiredProgress = false,
}: {
  patientId: string;
  visitId?: string;
  current?: Row;
  draftKey: string;
  onSaved: (r: Row) => void;
  actionsTarget?: HTMLElement | null;
  disabled?: boolean;
  kind?: string;
  configuredFields?: Row[];
  showRequiredProgress?: boolean;
}) {
  const { lang, drafts } = useApp(),
    ar = lang === "ar",
    body = parse(current?.body) || {};
  const catalog = useResource<Row>(
    configuredFields ? null : "/staff/clinical-master-data",
  );
  const [answers, setAnswers] = useState<Row>(
    () =>
      parse(drafts.current[draftKey]?.fields.examinationAnswers) ||
      body.answers ||
      {},
  );
  const fields: Row[] = Array.isArray(body.fields)
    ? body.fields
    : activeExaminationFields(
        configuredFields || catalog.data?.value?.examinationFields || [],
      );
  // Linked fields appear only after the answer that opens them. Answers typed
  // into a field that closes again are kept while editing but never saved.
  const shown = visibleExaminationFields(fields, answers);
  const required = showRequiredProgress ? shown.filter((f) => f.required) : [];
  const answered = required.filter((f) => hasRequiredAnswer(f, answers[f.id]));
  const update = (id: string, value: any) =>
    setAnswers((previous) => {
      const next = { ...previous, [id]: value };
      drafts.current[draftKey] = {
        fields: { examinationAnswers: JSON.stringify(next) },
        medicines: [],
      };
      return next;
    });
  const render = (
    <>
      {!fields.length ? (
        <p data-empty-state="true" className="muted">
          {emptyDataText(ar, "clinicalExaminationFieldsUnavailable")}
        </p>
      ) : (
        <CommandForm
          actionsTarget={actionsTarget}
          disabled={disabled}
          className="encounter-form configured-examination-form"
          editFirst={!!current}
          editKey={draftKey + ":" + current?.id + ":" + current?.version}
          reset={false}
          onSubmit={async () => {
            const clean: Row = {};
            for (const field of shown) {
              let value = answers[field.id];
              if (field.required && !hasRequiredAnswer(field, value))
                throw Error(
                  (ar ? "أكمل البند المطلوب: " : "Complete required field: ") +
                    examinationLabel(field, ar),
                );
              if (!isEmptyAnswer(value)) {
                if (field.type === "number") value = Number(value);
                clean[field.id] = value;
              }
            }
            const nextBody = { answers: clean };
            const result = current
              ? await api(`/staff/records/${current.id}`, "PUT", {
                  version: current.version,
                  body: nextBody,
                  reason:
                    kind === "medical_examination"
                      ? ar
                        ? "تحديث الفحص الطبى"
                        : "Update medical examination"
                      : ar
                        ? "تحديث بيانات التابة"
                        : "Update tab details",
                })
              : await api("/staff/records", "POST", {
                  patientId,
                  visitId,
                  kind,
                  body: nextBody,
                });
            delete drafts.current[draftKey];
            onSaved(result);
          }}
        >
          {required.length > 0 && (
            <div className="wide medical-examination-progress" role="status">
              <span>{ar ? "البنود المطلوبة" : "Required fields"}</span>
              <progress
                aria-hidden="true"
                value={answered.length}
                max={required.length}
              />
              <span>
                {ar
                  ? `تم إدخال ${answered.length} من ${required.length}`
                  : `${answered.length} of ${required.length} filled`}
              </span>
            </div>
          )}
          <div className="wide examination-fields-grid">
            {shown.map((field) => (
              <ExaminationInput
                key={field.id}
                field={field}
                value={answers[field.id]}
                onChange={(value) => update(field.id, value)}
              />
            ))}
          </div>
        </CommandForm>
      )}
    </>
  );
  return Array.isArray(body.fields) || configuredFields ? (
    render
  ) : (
    <State resource={catalog}>{render}</State>
  );
}
