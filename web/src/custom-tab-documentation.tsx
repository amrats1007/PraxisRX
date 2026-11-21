import { useState } from "react";
import { NotebookPen, type LucideIcon } from "lucide-react";
import { parse, type Row } from "./api";
import { Card, State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { EncounterRecordBody } from "./encounter-record-body";
import { ConfiguredExamination } from "./configured-examination";
import { useDataLock, DataLockControl } from "./data-lock";
import { FormActionControlsProvider } from "./form-action-controls";
import { FormRecordStateProvider } from "./form-record-state";
import { customTabRecordTitle } from "./clinical-tabs-model";
import "./encounter-documentation.css";
import "./examination-settings.css";

function freshest(listed: Row | undefined, saved: Row | null) {
  if (!saved) return listed;
  if (!listed) return saved;
  if (listed.id === saved.id)
    return Number(listed.version) > Number(saved.version) ? listed : saved;
  if (listed.sourceId === saved.id) return listed;
  if (saved.sourceId === listed.id) return saved;
  return String(listed.createdAt || "") > String(saved.createdAt || "")
    ? listed
    : saved;
}

/**
 * Documents one administrator-added examination tab for a visit. Answers are
 * saved as a `custom_tab:<id>` record that snapshots the tab's field labels.
 */
export function CustomTabDocumentation({
  kind,
  patientId,
  visitId,
  source,
  title,
  icon: Icon = NotebookPen,
  fields,
}: {
  kind: string;
  patientId: string;
  visitId?: string;
  source?: Row;
  title?: string;
  icon?: LucideIcon;
  fields?: Row[];
}) {
  const { lang, actor, drafts } = useApp(),
    ar = lang === "ar";
  const mayRead = hasPermission(actor, "clinical.read"),
    mayWrite = hasPermission(actor, "clinical.write"),
    mayCreate = hasPermission(actor, "clinical.create");
  const records = useResource<Row[]>(
    !source && mayRead
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId || "")}&kind=${encodeURIComponent(kind)}&limit=25`
      : null,
  );
  const [saved, setSaved] = useState<Row | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const current = freshest(
    source || records.data?.find((r) => r.status !== "superseded"),
    saved,
  );
  const heading =
    title ||
    (current && customTabRecordTitle(current, ar)) ||
    (ar ? "بيانات التابة" : "Tab Details");
  const lock = useDataLock(
    current
      ? {
          applicationId: "clinical",
          resourceType: "record",
          resourceId: current.id,
        }
      : null,
  );
  const key = `${patientId}|${visitId || "history"}|${kind}|${source?.id || "encounter"}`;
  // Amending keeps the saved definitions; a new record uses the live layout.
  const savedFields = Array.isArray(parse(current?.body)?.fields);
  const editable = current ? mayWrite : mayCreate;
  return (
    <Card className="encounter-card custom-tab-card">
      <h3 className="clinical-intake-section-title">
        <Icon size={18} aria-hidden="true" />
        <span dir="auto">{heading}</span>
      </h3>
      <FormRecordStateProvider
        value={{
          saved: !!current,
          closed: !!lock.state?.closed,
          cancel: () => {
            delete drafts.current[key];
            setEditorEpoch((value) => value + 1);
          },
        }}
      >
        <FormActionControlsProvider
          value={current && <DataLockControl lock={lock} />}
        >
          <State resource={records}>
            <fieldset className="data-lock-fields" disabled={!lock.writable}>
              {editable && (savedFields || fields?.length) ? (
                <ConfiguredExamination
                  actionsTarget={actionsTarget}
                  disabled={!lock.writable}
                  key={`${current?.id || "new"}:${current?.version || 0}:${editorEpoch}`}
                  patientId={patientId}
                  visitId={visitId}
                  current={current}
                  draftKey={key}
                  kind={kind}
                  configuredFields={fields || []}
                  onSaved={setSaved}
                />
              ) : current ? (
                <EncounterRecordBody record={current} />
              ) : (
                <p data-empty-state="true" className="empty">
                  {ar
                    ? "لا توجد بيانات مسجلة فى هذه التابة لهذه الزيارة."
                    : "Nothing is recorded in this tab for this visit."}
                </p>
              )}
            </fieldset>
            <div className="record-action-row" ref={setActionsTarget} />
          </State>
        </FormActionControlsProvider>
      </FormRecordStateProvider>
    </Card>
  );
}
