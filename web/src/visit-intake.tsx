import { list, parse, type Row } from "./api";
import { Field, useApp, useResource } from "./ui";
import { PreparationForm, usePreparationDraft } from "./visit-preparation-form";
export function VisitIntake({
  visitId,
  draftKey,
  formId,
  submitTarget,
}: {
  visitId: string;
  draftKey: string;
  formId?: string;
  submitTarget?: HTMLElement | null;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar";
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
  const definitionsChanged =
    JSON.stringify(fields) !== JSON.stringify(currentFields);
  const initial: Row = {
    __definitions: currentFields,
    __observations: observations,
    chiefComplaint: intake.chiefComplaint || "",
    reason: "",
    ...Object.fromEntries(
      fields.flatMap((f) => [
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
  return (
    <section>
      <h3>{ar ? "الشكوى والقياسات" : "Complaint and measurements"}</h3>
      {definitionsChanged && (
        <p role="alert">
          {ar
            ? "تغير تعريف القياس؛ تحتفظ المسودة بالوحدات الأصلية حتى مراجعتها."
            : "Measurement definitions changed; this draft keeps its original units until reviewed."}
        </p>
      )}
      <p>
        {ar
          ? "احفظ ما تم إدخاله ثم أكمل المطلوب قبل الدخول."
          : "Save partial intake, then complete required fields before room entry."}
      </p>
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
          label={ar ? "حفظ التجهيز" : "Save intake"}
          onSaved={() => r.reload()}
          adopt={{
            id: visitId,
            version: intake.version,
            onAdopt: () => r.reload(),
          }}
          body={(v) => ({
            version: v.__version,
            chiefComplaint: v.chiefComplaint || "",
            reason: v.reason || "",
            observations: {
              ...Object.fromEntries(
                Object.entries(v.__observations || {}).filter(
                  ([k]) => !fields.some((f) => f.key === k),
                ),
              ),
              ...Object.fromEntries(
                fields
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
                        v[f.key + "Time"] === oldLocal &&
                        (f.key !== "height" || v.posture === old.posture)
                      )
                        return old;
                      return {
                        value: Number(v[f.key]),
                        unit: f.unit,
                        measuredAt: v[f.key + "Time"]
                          ? new Date(v[f.key + "Time"]).toISOString()
                          : new Date().toISOString(),
                        ...(f.key === "height" ? { posture: v.posture } : {}),
                      };
                    })(),
                  ]),
              ),
            },
          })}
        >
          <Field
            name="chiefComplaint"
            label={ar ? "الشكوى الرئيسية" : "Chief complaint"}
            type="textarea"
            help={
              required.includes("chiefComplaint" as any)
                ? ar
                  ? "مطلوب للدخول"
                  : "Required for entry"
                : undefined
            }
          />
          {fields.map((f) => (
            <div key={f.key}>
              <Field
                name={f.key}
                label={(f[ar ? "nameAr" : "nameEn"] || f.key) + " · " + f.unit}
                type="number"
                step="any"
                min={0}
                help={
                  required.includes(f.key)
                    ? ar
                      ? "مطلوب للدخول"
                      : "Required for entry"
                    : ar
                      ? "اختياري"
                      : "Optional"
                }
              />
              <Field
                name={f.key + "Time"}
                label={
                  (ar ? "وقت القياس " : "Measured at ") +
                  (f[ar ? "nameAr" : "nameEn"] || f.key)
                }
                type="datetime-local"
              />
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
          <Field
            name="reason"
            label={ar ? "سبب التعديل" : "Correction reason"}
            required={
              !!intake.chiefComplaint || Object.keys(observations).length > 0
            }
          />
        </PreparationForm>
      ) : (
        <p>{intake.chiefComplaint}</p>
      )}
      <details>
        <summary>
          {ar
            ? "مصدر الشكوى وسجل التعديل"
            : "Complaint source and amendment history"}
        </summary>
        <p>
          {ar ? "هوية الزيارة الأصلية" : "Original visit identity"}:{" "}
          {r.data?.visit.patientId}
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
    </section>
  );
}
