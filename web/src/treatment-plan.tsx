import { emptyDataText } from "./i18n";
import { useState } from "react";
import { api, parse, type Row } from "./api";
import { Card, CommandForm, Field, State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";

export function TreatmentPlan({
  patientId,
  visitId,
  source,
  showTitle = true,
}: {
  patientId: string;
  visitId?: string;
  source?: Row;
  showTitle?: boolean;
}) {
  const { actor, lang, drafts, changed } = useApp(),
    ar = lang === "ar";
  const read = hasPermission(actor, "clinical.read"),
    write = hasPermission(actor, "clinical.write");
  const records = useResource<Row[]>(
    !source && read
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId || "")}&kind=treatment_plan&limit=25`
      : null,
  );
  const [saved, setSaved] = useState<Row | null>(null),
    listed = source || records.data?.find((r) => r.status !== "superseded");
  const current = !saved
    ? listed
    : !listed
      ? saved
      : listed.id === saved.id
        ? Number(listed.version) > Number(saved.version)
          ? listed
          : saved
        : listed.sourceId === saved.id
          ? listed
          : saved.sourceId === listed.id
            ? saved
            : String(listed.createdAt || "") > String(saved.createdAt || "")
              ? listed
              : saved;
  const body = parse(current?.body) || {},
    key = `${patientId}|${visitId || "history"}|treatment_plan|${current?.id || "new"}`;
  return (
    <Card
      title={showTitle ? (ar ? "خطة العلاج" : "Treatment Plan") : undefined}
      className="clinical-treatment-plan"
    >
      <State resource={records}>
        {(current ? write : hasPermission(actor, "clinical.create")) ? (
          <CommandForm
            key={`${current?.id || "new"}:${current?.version || 0}`}
            editFirst={!!current}
            editKey={`${key}:${current?.version}`}
            reset={false}
            draft={
              drafts.current[key]?.fields || {
                instructions: body.instructions || "",
              }
            }
            onDraft={(fields) => {
              drafts.current[key] = { fields, medicines: [] };
            }}
            onSubmit={async (v) => {
              if (!v.instructions?.trim())
                throw new Error(
                  ar ? "أدخل خطة العلاج" : "Enter the treatment plan",
                );
              const record = await api(
                current ? `/staff/records/${current.id}` : "/staff/records",
                current ? "PUT" : "POST",
                current
                  ? {
                      version: current.version,
                      body: { ...body, instructions: v.instructions },
                      reason: ar ? "تحديث خطة العلاج" : "Update treatment plan",
                    }
                  : {
                      patientId,
                      visitId: visitId || undefined,
                      kind: "treatment_plan",
                      body: { instructions: v.instructions },
                    },
              );
              delete drafts.current[key];
              setSaved(record);
              changed();
            }}
          >
            <Field
              name="instructions"
              label={ar ? "خطة العلاج" : "Treatment Plan"}
              type="textarea"
              required
              defaultValue={body.instructions || ""}
            />
          </CommandForm>
        ) : (
          <p
            className="preserve-lines"
            data-empty-state={!body.instructions || undefined}
          >
            {body.instructions ||
              emptyDataText(ar, "clinicalVisitTreatmentPlan")}
          </p>
        )}
      </State>
    </Card>
  );
}
