import { useState } from "react";
import { api, parse, type Row } from "./api";
import { CommandForm, State, useApp, useResource } from "./ui";
import { ExaminationInput, examinationLabel } from "./examination-fields";

export function ConfiguredExamination({
  patientId,
  visitId,
  current,
  draftKey,
  onSaved,
  onReload,
}: {
  patientId: string;
  visitId?: string;
  current?: Row;
  draftKey: string;
  onSaved: (r: Row) => void;
  onReload: () => void;
}) {
  const { lang, drafts } = useApp(),
    ar = lang === "ar",
    body = parse(current?.body) || {};
  const catalog = useResource<Row>("/staff/clinical-master-data");
  const [answers, setAnswers] = useState<Row>(
    () =>
      parse(drafts.current[draftKey]?.fields.examinationAnswers) ||
      body.answers ||
      {},
  );
  const [error, setError] = useState("");
  const fields: Row[] = Array.isArray(body.fields)
    ? body.fields
    : (catalog.data?.value?.examinationFields || []).filter(
        (f: Row) => f.enabled,
      );
  const update = (id: string, value: any) =>
    setAnswers((previous) => {
      const next = { ...previous, [id]: value };
      drafts.current[draftKey] = {
        fields: { examinationAnswers: JSON.stringify(next) },
        medicines: [],
        task: false,
      };
      return next;
    });
  const render = (
    <>
      {!fields.length ? (
        <p className="muted">
          {ar
            ? "أضف بنود الفحص وفعّلها من إعدادات النظام ← بنود الفحص الطبى."
            : "Add and enable examination fields in system settings → Medical examination fields."}
        </p>
      ) : (
        <CommandForm
          className="encounter-form configured-examination-form"
          editFirst={!!current}
          editKey={draftKey + ":" + current?.id + ":" + current?.version}
          reset={false}
          onSubmit={async () => {
            setError("");
            const clean: Row = {};
            for (const field of fields) {
              let value = answers[field.id];
              const empty =
                value === undefined ||
                value === null ||
                value === "" ||
                (typeof value === "string" && !value.trim()) ||
                (Array.isArray(value) && !value.length);
              if (
                field.required &&
                (empty || (field.type === "checkbox" && value !== true))
              )
                throw Error(
                  (ar ? "أكمل البند المطلوب: " : "Complete required field: ") +
                    examinationLabel(field, ar),
                );
              if (!empty) {
                if (field.type === "number") value = Number(value);
                clean[field.id] = value;
              }
            }
            try {
              const nextBody = { answers: clean };
              const result = current
                ? await api(
                    `/staff/records/${current.id}${current.status === "draft" ? "" : "/amend"}`,
                    current.status === "draft" ? "PUT" : "POST",
                    {
                      version: current.version,
                      body: nextBody,
                      reason: ar
                        ? "تحديث الفحص الطبى"
                        : "Update medical examination",
                    },
                  )
                : await api("/staff/records", "POST", {
                    patientId,
                    visitId,
                    kind: "medical_examination",
                    body: nextBody,
                  });
              delete drafts.current[draftKey];
              onSaved(result);
            } catch (e) {
              setError((e as Error).message);
              throw e;
            }
          }}
        >
          <div className="wide examination-fields-grid">
            {fields.map((field) => (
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
  return (
    <>
      {error && (
        <div role="alert" className="callout">
          {error}
          <button
            type="button"
            onClick={() => {
              catalog.reload();
              onReload();
            }}
          >
            {ar ? "تحديث البنود والسجل" : "Refresh fields and record"}
          </button>
        </div>
      )}
      {Array.isArray(body.fields) ? (
        render
      ) : (
        <State resource={catalog}>{render}</State>
      )}
    </>
  );
}
