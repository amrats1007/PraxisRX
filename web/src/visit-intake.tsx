import { useState } from "react";
import { list, parse, type Row } from "./api";
import { Field, useApp, useResource } from "./ui";
import { receptionPatientReference } from "./reception-model";
import { PreparationForm, usePreparationDraft } from "./visit-preparation-form";
export function VisitIntake({
  visitId,
  draftKey,
  formId,
  submitTarget,
  measurementsOnly = false,
}: {
  visitId: string;
  draftKey: string;
  formId?: string;
  submitTarget?: HTMLElement | null;
  measurementsOnly?: boolean;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar";
  const [validationError, setValidationError] = useState("");
  const [saved, setSaved] = useState(false);
  const can = (p: string) =>
    actor?.permissions.some((x) => x === "*" || x === p);
  const permitted =
    !receptionAccessPending && (can("visits.intake") || can("clinical.read"));
  const r = useResource<Row>(
    permitted
      ? "/staff/reception/visits/" +
          encodeURIComponent(visitId) +
          "/preparation"
      : null,
  );
  const draft = usePreparationDraft(draftKey);
  if (!permitted) return null;
  const intake = r.data?.intake;
  if (!intake)
    return (
      <p role={r.error ? "alert" : undefined}>
        {r.error || (ar ? "تحميل البيانات" : "Loading intake")}
      </p>
    );
  const observations = parse(intake.observations) || {},
    required = list(parse(intake.requirements));
  const currentFields = list(intake.fields)
    .map((f): Row => ({ ...f, unit: observations[f.key]?.unit || f.unit }))
    .filter((f) => f.key !== "chiefComplaint");
  const fields: Row[] = draft.sections.intake?.__definitions || currentFields;
  const editableFields: Row[] = measurementsOnly
    ? [
        { key: "weight", nameAr: "الوزن", nameEn: "Weight", unit: "kg" },
        { key: "height", nameAr: "الطول", nameEn: "Height", unit: "cm" },
        {
          key: "temperature",
          nameAr: "درجة الحرارة",
          nameEn: "Temperature",
          unit: "°C",
        },
      ].map((field) => ({
        ...field,
        ...fields.find((existing) => existing.key === field.key),
        unit:
          observations[field.key]?.unit ||
          fields.find((existing) => existing.key === field.key)?.unit ||
          field.unit,
      }))
    : fields;
  const definitionsChanged =
    JSON.stringify(fields) !== JSON.stringify(currentFields);
  const initial: Row = {
    __definitions: currentFields,
    __observations: observations,
    chiefComplaint: intake.chiefComplaint || "",
    reason: "",
    ...Object.fromEntries(
      [
        ...fields,
        ...editableFields.filter(
          (f) => !fields.some((existing) => existing.key === f.key),
        ),
      ].flatMap((f) => [
        [f.key, observations[f.key]?.value ?? ""],
        [
          f.key + "Time",
          observations[f.key]?.measuredAt
            ? new Date(
                Date.parse(observations[f.key].measuredAt) -
                  new Date(observations[f.key].measuredAt).getTimezoneOffset() *
                    60000,
              )
                .toISOString()
                .slice(0, 16)
            : "",
        ],
      ]),
    ),
    posture: observations.height?.posture || "standing",
  };
  if (measurementsOnly && draft.sections.intake) {
    for (const field of editableFields) {
      if (draft.sections.intake[field.key] === undefined)
        draft.sections.intake[field.key] =
          draft.sections.intake.__observations?.[field.key]?.value ?? "";
    }
  }
  const ranges: Record<string, { min: number; max: number; unit: string }> = {
    weight: { min: 0, max: 300, unit: "kg" },
    height: { min: 0, max: 250, unit: "cm" },
    temperature: { min: 25, max: 45, unit: "°C" },
  };
  const measurementErrors: Record<string, string> = {
    weight: ar
      ? "أدخل وزنًا أكبر من 0 وحتى 300 kg."
      : "Weight must be greater than 0 and at most 300 kg.",
    height: ar
      ? "أدخل طولًا أكبر من 0 وحتى 250 cm."
      : "Height must be greater than 0 and at most 250 cm.",
    temperature: ar
      ? "أدخل درجة حرارة من 25 إلى 45 °C."
      : "Temperature must be between 25 and 45 °C.",
  };
  const invalidMeasurement = (key: string) => measurementErrors[key];
  return (
    <section
      onInvalidCapture={(event) => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || !ranges[input.name]) return;
        const message = invalidMeasurement(input.name);
        input.setCustomValidity(message);
        setValidationError(message);
        setSaved(false);
      }}
      onChangeCapture={(event) => {
        if (event.target instanceof HTMLInputElement)
          event.target.setCustomValidity("");
        setValidationError("");
        setSaved(false);
      }}
    >
      {!measurementsOnly && (
        <h3>{ar ? "الشكوى والقياسات" : "Complaint and measurements"}</h3>
      )}
      {definitionsChanged && (
        <p role="alert">
          {ar
            ? "تغير تعريف القياس؛ تحتفظ المسودة بالوحدات الأصلية حتى مراجعتها."
            : "Measurement definitions changed; this draft keeps its original units until reviewed."}
        </p>
      )}
      {!measurementsOnly && (
        <p>
          {ar
            ? "احفظ ما تم إدخاله ثم أكمل المطلوب قبل الدخول."
            : "Save partial intake, then complete required fields before room entry."}
        </p>
      )}
      {can("visits.intake") || can("clinical.write") ? (
        <PreparationForm
          formId={formId}
          submitTarget={submitTarget}
          submitClassName="primary"
          draftKey={draftKey}
          stage="visit.intake"
          section="intake"
          initial={initial}
          version={intake.version}
          path={"/staff/visits/" + visitId + "/observations"}
          label={
            measurementsOnly
              ? ar
                ? "حفظ"
                : "Save"
              : ar
                ? "حفظ التجهيز"
                : "Save intake"
          }
          onSaved={() => {
            setSaved(true);
            setValidationError("");
            r.reload();
          }}
          adopt={{
            id: visitId,
            version: intake.version,
            onAdopt: () => r.reload(),
          }}
          body={(v) => {
            for (const field of editableFields) {
              const range = ranges[field.key];
              const raw = v[field.key];
              if (!range || raw === "" || raw === undefined) continue;
              const value = Number(raw);
              if (
                !Number.isFinite(value) ||
                value > range.max ||
                value < range.min ||
                (field.key !== "temperature" && value === 0) ||
                field.unit !== range.unit
              )
                throw new Error(invalidMeasurement(field.key));
            }
            return {
              version: v.__version,
              chiefComplaint: v.chiefComplaint || "",
              reason:
                v.reason ||
                (measurementsOnly
                  ? ar
                    ? "تحديث من نافذة القياسات"
                    : "Updated from measurements window"
                  : ""),
              observations: {
                ...Object.fromEntries(
                  Object.entries(v.__observations || {}).filter(
                    ([k]) => !editableFields.some((f) => f.key === k),
                  ),
                ),
                ...Object.fromEntries(
                  editableFields
                    .filter((f) => v[f.key] !== "" && v[f.key] !== undefined)
                    .map((f) => [
                      f.key,
                      (() => {
                        const old = v.__observations?.[f.key];
                        const oldLocal = old?.measuredAt
                          ? new Date(
                              Date.parse(old.measuredAt) -
                                new Date(old.measuredAt).getTimezoneOffset() *
                                  60000,
                            )
                              .toISOString()
                              .slice(0, 16)
                          : "";
                        if (
                          old &&
                          Number(v[f.key]) === old.value &&
                          (measurementsOnly ||
                            v[f.key + "Time"] === oldLocal) &&
                          (f.key !== "height" || v.posture === old.posture)
                        )
                          return old;
                        return {
                          value: Number(v[f.key]),
                          unit: f.unit,
                          measuredAt:
                            !measurementsOnly && v[f.key + "Time"]
                              ? new Date(v[f.key + "Time"]).toISOString()
                              : new Date().toISOString(),
                          ...(f.key === "height" ? { posture: v.posture } : {}),
                        };
                      })(),
                    ]),
                ),
              },
            };
          }}
        >
          <Field
            name="chiefComplaint"
            label={ar ? "الشكوى الرئيسية" : "Chief complaint"}
            type="textarea"
            help={
              !measurementsOnly && required.includes("chiefComplaint" as any)
                ? ar
                  ? "مطلوب للدخول"
                  : "Required for entry"
                : undefined
            }
          />
          {editableFields.map((f) => (
            <div key={f.key}>
              <Field
                name={f.key}
                label={(f[ar ? "nameAr" : "nameEn"] || f.key) + " · " + f.unit}
                type="number"
                step="any"
                min={ranges[f.key]?.min ?? 0}
                max={ranges[f.key]?.max}
                help={
                  measurementsOnly
                    ? undefined
                    : required.includes(f.key)
                      ? ar
                        ? "مطلوب للدخول"
                        : "Required for entry"
                      : ar
                        ? "اختياري"
                        : "Optional"
                }
              />
              {!measurementsOnly && (
                <Field
                  name={f.key + "Time"}
                  label={
                    (ar ? "وقت القياس " : "Measured at ") +
                    (f[ar ? "nameAr" : "nameEn"] || f.key)
                  }
                  type="datetime-local"
                />
              )}
            </div>
          ))}
          <Field
            name="posture"
            label={ar ? "وضع قياس الطول" : "Height posture"}
            options={[
              { value: "standing", label: ar ? "واقف" : "Standing" },
              { value: "recumbent", label: ar ? "مستلقي" : "Recumbent" },
            ]}
          />
          {!measurementsOnly && (
            <Field
              name="reason"
              label={ar ? "سبب التعديل" : "Correction reason"}
              required={
                !!intake.chiefComplaint || Object.keys(observations).length > 0
              }
            />
          )}
        </PreparationForm>
      ) : (
        <p>{intake.chiefComplaint}</p>
      )}
      {validationError && <p role="alert">{validationError}</p>}
      {saved && (
        <p role="status">
          {ar
            ? "تم حفظ الشكوى والقياسات."
            : "Complaint and measurements saved."}
        </p>
      )}
      {!measurementsOnly && (
        <details>
          <summary>
            {ar
              ? "مصدر الشكوى وسجل التعديل"
              : "Complaint source and amendment history"}
          </summary>
          <p>
            {ar ? "هوية الزيارة الأصلية" : "Original visit identity"}:{" "}
            {receptionPatientReference(r.data?.visit)}
          </p>
          {list(parse(intake.observationHistory)).map((h, i) => (
            <div key={i}>
              <p>
                {h.chiefComplaint} · {h.reason} · {h.createdAt} · {h.actorId}
              </p>
              <pre>{JSON.stringify(h.observations, null, 2)}</pre>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
