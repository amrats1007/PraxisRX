import { loadingDataText } from "../shared/i18n";
import { ResourceLoadingText } from "../shared/resource-loading-boundary";
import {
  orderedMeasurementFields,
  orderedMeasurementEntries,
} from "../measurements/measurement-order";
import { useState, type ReactNode } from "react";
import { MessageSquareText, Ruler } from "lucide-react";
import { list, parse, type Row } from "../shared/api";
import { clinicDateTimeInputValue } from "../shared/date-time";
import { Field, useApp, useResource } from "../shared/ui";
import { receptionPatientReference } from "../reception/reception-model";
import { PreparationForm, usePreparationDraft } from "./visit-preparation-form";
import {
  formattedMeasurementResult,
  assertMeasurementAccess,
  bmiMismatch,
  bmiMismatchText,
  hasMeasurementValue,
  initialLinkedMeasurementValues,
  linkedMeasurementName,
  measurementAccess,
  measurementLinkedDetails,
  measurementRanges,
  measurementLabel,
  registrationMeasurements,
} from "../measurements/intake-measurements";
import {
  MeasurementFieldInput,
  MeasurementInputGroup,
} from "../measurements/measurement-input-group";
import { measurementUnitLabel } from "../measurements/measurement-units";

function ClinicalIntakeLayout({
  complaint,
  measurements,
  readOnly = false,
  hideMeasurementsHeading = false,
}: {
  complaint: ReactNode;
  measurements: ReactNode[];
  readOnly?: boolean;
  hideMeasurementsHeading?: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const Grid = readOnly ? "dl" : "div";
  return (
    <div
      className="clinical-intake-layout"
      data-has-complaint={!!complaint}
      data-has-measurements={measurements.length > 0}
    >
      {complaint && (
        <section className="clinical-intake-complaint">
          <h3 className="clinical-intake-section-title">
            <MessageSquareText size={18} aria-hidden="true" />
            {ar ? "الشكوى الرئيسية" : "Chief Complaint"}
          </h3>
          {complaint}
        </section>
      )}
      {measurements.length > 0 && (
        <section className="clinical-intake-measurements">
          {!hideMeasurementsHeading && (
            <h3 className="clinical-intake-section-title">
              <Ruler size={18} aria-hidden="true" />
              {ar ? "القياسات" : "Measurements"}
            </h3>
          )}
          <Grid className="clinical-intake-measurement-grid">
            {measurements}
          </Grid>
        </section>
      )}
    </div>
  );
}

export function VisitIntake({
  visitId,
  draftKey,
  formId,
  submitTarget,
  measurementsOnly = false,
  clinical = false,
  clinicalSection = "all",
  preparation,
  trailingAction,
  onSaved,
}: {
  visitId: string;
  draftKey: string;
  formId?: string;
  submitTarget?: HTMLElement | null;
  measurementsOnly?: boolean;
  clinical?: boolean;
  clinicalSection?: "all" | "complaint" | "measurements";
  preparation?: ReturnType<typeof useResource<Row>>;
  trailingAction?: ReactNode;
  onSaved?: () => void;
}) {
  const { actor, lang, t, receptionAccessPending, notify } = useApp(),
    ar = lang === "ar";
  const [, renderValues] = useState(0);
  const can = (p: string) =>
    !!actor?.permissions.some((x) => x === "*" || x === p);
  const permitted =
    !receptionAccessPending &&
    [
      "visits.intake",
      "visits.intake.read",
      "visits.intake.create",
      "visits.intake.delete",
      "clinical.read",
    ].some(can);
  const ownPreparation = useResource<Row>(
    permitted && !preparation
      ? "/staff/reception/visits/" +
          encodeURIComponent(visitId) +
          "/preparation"
      : null,
  );
  const r = preparation || ownPreparation;
  const draft = usePreparationDraft(draftKey);
  if (!permitted) return null;
  const intake = r.data?.intake;
  if (!intake)
    return (
      <>
        <p role={r.error ? "alert" : undefined} aria-busy={!r.error || undefined}>
          {r.error || (
            <ResourceLoadingText>{loadingDataText(ar)}</ResourceLoadingText>
          )}
        </p>
        {r.error && trailingAction && (
          <div className="form-actions">{trailingAction}</div>
        )}
      </>
    );
  const observations = parse(intake.observations) || {},
    required = list(parse(intake.requirements));
  const correction =
    clinical ||
    intake.clinicalCorrectionRequired ||
    ["in_room", "post_consultation", "completed"].includes(
      r.data?.visit?.status,
    );
  const access = measurementAccess(can, !!correction);
  const canMutate =
    access.create || access.edit || (!measurementsOnly && access.delete);
  const configuredFields: Row[] = list(intake.fields)
    .map((f): Row => ({ ...f, unit: observations[f.key]?.unit || f.unit }))
    .filter((f) => f.key !== "chiefComplaint");
  if (clinical)
    for (const [key, observation] of Object.entries<Row>(observations))
      if (!configuredFields.some((field) => field.key === key))
        configuredFields.push({
          key,
          nameAr: t(key),
          nameEn: t(key),
          unit: observation.unit,
          type:
            typeof observation.value === "number"
              ? "number"
              : typeof observation.value === "boolean"
                ? "boolean"
                : "text",
        });
  const currentFields = orderedMeasurementFields(configuredFields);
  const keepDefinitions =
    draft.versions["dirty:intake"] ||
    (draft.attempts["visit.intake"] &&
      draft.attempts["visit.intake"].status !== "confirmed");
  const fields: Row[] = orderedMeasurementFields(
    keepDefinitions
      ? draft.sections.intake?.__definitions || currentFields
      : currentFields,
  );
  const editableFields = fields;
  const automaticMetadata = clinical || measurementsOnly;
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
            ? clinicDateTimeInputValue(observations[f.key].measuredAt)
            : "",
        ],
      ]),
    ),
    posture: observations.height
      ? observations.height.posture || ""
      : fields.find((f) => f.key === "height")?.defaultPosture || "standing",
    ...Object.assign(
      {},
      ...fields.map((field) =>
        initialLinkedMeasurementValues(
          field,
          observations[field.key],
          access.create,
        ),
      ),
    ),
  };
  if (measurementsOnly && draft.sections.intake) {
    for (const field of editableFields) {
      if (draft.sections.intake[field.key] === undefined)
        draft.sections.intake[field.key] =
          draft.sections.intake.__observations?.[field.key]?.value ?? "";
      for (const [name, value] of Object.entries(
        initialLinkedMeasurementValues(
          field,
          draft.sections.intake.__observations?.[field.key],
          access.create,
        ),
      ))
        if (draft.sections.intake[name] === undefined)
          draft.sections.intake[name] = value;
    }
  }
  const ranges = measurementRanges;
  const measurementErrors: Record<string, string> = {
    weight: ar
      ? "أدخل وزنًا أكبر من 0 وحتى 300 kg."
      : "Weight must be greater than 0 and at most 300 kg.",
    height: ar
      ? "أدخل طولًا أكبر من 0 وحتى 250 cm."
      : "Height must be greater than 0 and at most 250 cm.",
    headCircumference: ar
      ? "أدخل محيط رأس أكبر من 0 وحتى 100 cm."
      : "Head circumference must be greater than 0 and at most 100 cm.",
    bmi: ar
      ? "أدخل مؤشر كتلة جسم أكبر من 0 وحتى 100 kg/m²."
      : "BMI must be greater than 0 and at most 100 kg/m².",
    temperature: ar
      ? "أدخل درجة حرارة من 25 إلى 45 °C."
      : "Temperature must be between 25 and 45 °C.",
  };
  const invalidMeasurement = (key: string) => measurementErrors[key];
  const currentValues = keepDefinitions
    ? draft.sections.intake || initial
    : initial;
  const updateValue = (name: string, value: string) => {
    draft.sections.intake = { ...currentValues, [name]: value };
    draft.versions["dirty:intake"] = 1;
    renderValues((revision) => revision + 1);
  };
  const canWriteValue = (saved: unknown) =>
    hasMeasurementValue(saved) ? access.edit : access.create;
  // Nothing typed over an empty intake: there is nothing to save. Clearing
  // previously saved values is still a change and stays allowed.
  const nothingToSave =
    !String(currentValues.chiefComplaint || "").trim() &&
    !editableFields.some((field) =>
      hasMeasurementValue(String(currentValues[field.key] ?? "").trim()),
    ) &&
    !intake.chiefComplaint &&
    Object.keys(observations).length === 0;
  const nothingToSaveReason = ar
    ? "أدخل الشكوى أو قياسًا واحدًا على الأقل قبل الحفظ"
    : "Enter the complaint or at least one measurement before saving";
  const complaintInput = (
    <div className="measurement-complaint-control">
      <MeasurementFieldInput
        field={{
          key: "chiefComplaint",
          nameAr: "الشكوى الرئيسية",
          nameEn: "Chief Complaint",
          type: "textarea",
        }}
        value={currentValues.chiefComplaint}
        disabled={!canWriteValue(intake.chiefComplaint)}
        onValueChange={(value) => updateValue("chiefComplaint", value)}
        requiredIndicator={
          !clinical && required.includes("chiefComplaint" as any)
        }
        help={
          !clinical && required.includes("chiefComplaint" as any)
            ? ar
              ? "مطلوب للدخول"
              : "Required for entry"
            : undefined
        }
      />
      {!measurementsOnly &&
        !clinical &&
        access.delete &&
        intake.chiefComplaint &&
        currentValues.chiefComplaint && (
          <button
            data-action="delete"
            type="button"
            className="measurement-clear"
            onClick={() => updateValue("chiefComplaint", "")}
          >
            {ar ? "حذف الشكوى الرئيسية" : "Delete Chief Complaint"}
          </button>
        )}
    </div>
  );
  // Edited fields use the typed value (an emptied field counts as absent);
  // other measurements of the visit count only in their canonical unit.
  const intakeValue = (key: string) =>
    editableFields.some((field) => field.key === key)
      ? currentValues[key]
      : observations[key]?.unit === measurementRanges[key]?.unit
        ? observations[key]?.value
        : undefined;
  const expectedBmi = bmiMismatch(
    intakeValue("weight"),
    intakeValue("height"),
    intakeValue("bmi"),
  );
  const bmiWarning =
    expectedBmi === null ? undefined : bmiMismatchText(expectedBmi, lang);
  const measurementInputs = editableFields.map((f) => (
    <div
      key={f.key}
      className={
        clinical
          ? "clinical-intake-metric"
          : measurementsOnly
            ? "reception-intake-metric"
            : undefined
      }
      data-measurement={clinical || measurementsOnly ? f.key : undefined}
    >
      <MeasurementInputGroup
        measurement={f}
        defaultPosture={observations.height?.posture}
        posture={currentValues.posture}
        onPostureChange={(value) => updateValue("posture", value)}
        postureRequired={
          hasMeasurementValue(currentValues.height) &&
          (!observations.height ||
            String(currentValues.height) !== String(observations.height.value))
        }
        postureDisabled={!canWriteValue(observations.height?.posture)}
        linkedValues={currentValues}
        onLinkedValueChange={updateValue}
        linkedDisabled={(linked) =>
          !canWriteValue(observations[f.key]?.linkedValues?.[linked.key])
        }
        canClearLinked={(linked) =>
          !measurementsOnly &&
          access.delete &&
          !linked.required &&
          hasMeasurementValue(
            observations[f.key]?.linkedValues?.[linked.key],
          ) &&
          hasMeasurementValue(
            currentValues[linkedMeasurementName(f.key, linked.key)],
          )
        }
        onClearLinked={(name) => updateValue(name, "")}
      >
        <MeasurementFieldInput
          field={f}
          requiredIndicator={!clinical && required.includes(f.key)}
          value={currentValues[f.key]}
          onValueChange={(value) => updateValue(f.key, value)}
          warning={f.key === "bmi" ? bmiWarning : undefined}
          disabled={!canWriteValue(observations[f.key]?.value)}
          label={
            measurementLabel(f, lang) +
            (f.unit ? " · " + measurementUnitLabel(f.unit, lang) : "")
          }
          help={
            clinical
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
      </MeasurementInputGroup>
      {!measurementsOnly &&
        !clinical &&
        access.delete &&
        observations[f.key] &&
        hasMeasurementValue(currentValues[f.key]) && (
          <button
            data-action="delete"
            type="button"
            className="measurement-clear"
            onClick={() => updateValue(f.key, "")}
          >
            {ar ? "حذف" : "Delete"} · {measurementLabel(f, lang)}
          </button>
        )}
      {!automaticMetadata && (
        <Field
          name={f.key + "Time"}
          disabled={!canWriteValue(observations[f.key]?.value)}
          label={
            (ar ? "وقت القياس " : "Measured at ") +
            (f[ar ? "nameAr" : "nameEn"] || f.key)
          }
          type="datetime-local"
        />
      )}
    </div>
  ));
  return (
    <section
      className={measurementsOnly ? "reception-intake-form" : undefined}
      onInvalidCapture={(event) => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || !ranges[input.name]) return;
        const message = invalidMeasurement(input.name);
        // The application-wide validation toast announces this message.
        input.setCustomValidity(message);
      }}
      onChangeCapture={(event) => {
        if (event.target instanceof HTMLInputElement)
          event.target.setCustomValidity("");
      }}
    >
      {!measurementsOnly && !clinical && (
        <h3>{ar ? "الشكوى والقياسات" : "Complaint and Measurements"}</h3>
      )}
      {definitionsChanged && (
        <p role="alert">
          {ar
            ? "تغير تعريف القياس؛ تحتفظ المسودة بالوحدات الأصلية حتى مراجعتها."
            : "Measurement definitions changed; this draft keeps its original units until reviewed."}
        </p>
      )}
      {!clinical && !measurementsOnly && (
        <p>
          {ar
            ? "احفظ ما تم إدخاله ثم أكمل المطلوب قبل الدخول."
            : "Save partial intake, then complete required fields before room entry."}
        </p>
      )}
      {canMutate ? (
        <>
          <PreparationForm
            submitAction="save"
            newAttemptDisabled={nothingToSave}
            newAttemptDisabledReason={nothingToSaveReason}
            onCancel={() => renderValues((value) => value + 1)}
            editFirst={
              !!intake.chiefComplaint || Object.keys(observations).length > 0
            }
            formId={formId}
            submitTarget={submitTarget}
            trailingAction={trailingAction}
            submitClassName="primary"
            draftKey={draftKey}
            stage="visit.intake"
            section="intake"
            initial={initial}
            version={intake.version}
            path={"/staff/visits/" + visitId + "/observations"}
            label={
              measurementsOnly || clinical
                ? ar
                  ? "حفظ"
                  : "Save"
                : ar
                  ? "حفظ التجهيز"
                  : "Save Intake"
            }
            onSaved={() => {
              notify(
                ar
                  ? "تم حفظ القياسات والعلامات الحيوية."
                  : "Measurements and vital signs saved.",
              );
              r.reload();
              onSaved?.();
            }}
            adopt={{
              id: visitId,
              version: intake.version,
              onAdopt: () => r.reload(),
            }}
            body={(v) => {
              if (
                !String(v.chiefComplaint || "").trim() &&
                !editableFields.some((field) =>
                  hasMeasurementValue(String(v[field.key] ?? "").trim()),
                ) &&
                !intake.chiefComplaint &&
                Object.keys(observations).length === 0
              )
                throw new Error(nothingToSaveReason);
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
              const nextObservations = {
                ...Object.fromEntries(
                  Object.entries(v.__observations || {}).filter(
                    ([key]) =>
                      !editableFields.some((field) => field.key === key),
                  ),
                ),
                ...registrationMeasurements(editableFields, v, {
                  previous: v.__observations,
                  automaticMetadata,
                  lang,
                }),
              };
              assertMeasurementAccess(
                v.__observations || {},
                nextObservations,
                intake.chiefComplaint || "",
                v.chiefComplaint || "",
                access,
                lang,
              );
              return {
                version: v.__version,
                chiefComplaint: v.chiefComplaint || "",
                reason: clinical
                  ? ar
                    ? "تحديث الشكوى والقياسات بواسطة الطبيب"
                    : "Physician updated complaint and measurements"
                  : v.reason ||
                    (measurementsOnly
                      ? ar
                        ? "تحديث من نافذة القياسات"
                        : "Updated from measurements window"
                      : ""),
                observations: nextObservations,
              };
            }}
          >
            {clinical ? (
              <ClinicalIntakeLayout
                hideMeasurementsHeading={clinicalSection === "measurements"}
                complaint={
                  clinicalSection === "measurements" ? null : complaintInput
                }
                measurements={
                  clinicalSection === "complaint" ? [] : measurementInputs
                }
              />
            ) : (
              <>
                {complaintInput}
                {measurementInputs}
              </>
            )}
            {!automaticMetadata && (
              <Field
                name="reason"
                label={ar ? "سبب التعديل" : "Correction Reason"}
                required={
                  clinical ||
                  !!intake.chiefComplaint ||
                  Object.keys(observations).length > 0
                }
              />
            )}
          </PreparationForm>
        </>
      ) : (
        <ClinicalIntakeLayout
          readOnly
          hideMeasurementsHeading={
            clinical && clinicalSection === "measurements"
          }
          complaint={
            clinical && clinicalSection === "measurements" ? null : (
              <p className="clinical-intake-complaint-value">
                {intake.chiefComplaint || "—"}
              </p>
            )
          }
          measurements={(clinical && clinicalSection === "complaint"
            ? []
            : fields
          ).map((field) => {
            const observation = observations[field.key];
            return (
              <div
                className="clinical-intake-metric clinical-intake-value"
                key={field.key}
                data-measurement={field.key}
              >
                <dt>{measurementLabel(field, lang)}</dt>
                <dd>
                  {observation ? (
                    <bdi>
                      {formattedMeasurementResult(
                        field,
                        observation.value,
                        observation.unit,
                        lang,
                      )}
                    </bdi>
                  ) : (
                    "—"
                  )}
                  {field.key === "height" && observation?.posture && (
                    <span className="muted">
                      {" "}
                      ·{" "}
                      {observation.posture === "recumbent"
                        ? ar
                          ? "مستلقي"
                          : "Recumbent"
                        : ar
                          ? "واقف"
                          : "Standing"}
                    </span>
                  )}
                  {observation &&
                    measurementLinkedDetails(field, observation, lang).map(
                      (detail, index) => (
                        <span className="measurement-linked-value" key={index}>
                          {detail}
                        </span>
                      ),
                    )}
                </dd>
              </div>
            );
          })}
        />
      )}
      {!canMutate && trailingAction && (
        <div className="form-actions">{trailingAction}</div>
      )}
      {!measurementsOnly && !clinical && (
        <details>
          <summary>
            {ar
              ? "مصدر الشكوى وسجل التعديل"
              : "Complaint Source and Amendment History"}
          </summary>
          <p>
            {ar ? "هوية الزيارة الأصلية" : "Original Visit Identity"}:{" "}
            {receptionPatientReference(r.data?.visit)}
          </p>
          {list(parse(intake.observationHistory)).map((h, i) => (
            <div key={i}>
              <p>
                {h.chiefComplaint} · {h.reason} · {h.createdAt} · {h.actorId}
              </p>
              <pre>
                {JSON.stringify(
                  Object.fromEntries(
                    orderedMeasurementEntries(
                      Object.entries(parse(h.observations) || {}),
                      fields,
                    ),
                  ),
                  null,
                  2,
                )}
              </pre>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
