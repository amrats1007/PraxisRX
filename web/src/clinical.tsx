import { useState, useEffect } from "react";
import { GrowthPlot } from "./growth";
import { ClinicalDatalists } from "./clinical-master";
import { Attachments } from "./communication";
import {
  ClinicalProfile,
  VaccineDocumentation,
  ProfileSummary,
  VaccineRevision,
} from "./clinical-history";
import { api, download, field, list, children, parse, type Row } from "./api";
import {
  Action,
  Badge,
  Card,
  CommandForm,
  date,
  Empty,
  Field,
  More,
  Rows,
  SelectPatient,
  State,
  useApp,
  useResource,
} from "./ui";
export function Results() {
  const { t } = useApp();
  const [patientId, setPatient] = useState("");
  const patients = useResource<Row[]>("/staff/patients?search=");
  const tests = useResource<Row[]>(
    patientId ? "/staff/test-orders?patientId=" + patientId : null,
  );
  return (
    <>
      <ClinicalDatalists />
      <div className="toolbar">
        <SelectPatient
          patients={patients.data || []}
          value={patientId}
          onChange={setPatient}
        />
      </div>
      {patientId ? (
        <Tests
          guardian={false}
          patientId={patientId}
          visitId=""
          resource={tests}
        />
      ) : (
        <Card title={t("results")}>
          <Empty />
        </Card>
      )}
    </>
  );
}
export function Clinical({ guardian = false }: { guardian?: boolean }) {
  const { t, lang, clinicalContext, actor } = useApp();
  const can = (permission: string) =>
    actor?.permissions.some((p) => p === "*" || p === permission);
  const [patientId, setPatient] = useState("");
  const [visitId, setVisit] = useState("");
  const [tab, setTab] = useState("records");
  useEffect(() => {
    if (
      !guardian &&
      !can("clinical.write") &&
      ["clinicalNote", "prescription", "vaccine", "followup"].includes(tab)
    )
      setTab("records");
  }, [guardian, actor?.permissions.join("|"), tab]);
  useEffect(() => {
    if (!guardian && clinicalContext?.patientId) {
      setPatient(clinicalContext.patientId);
      setVisit(clinicalContext.visitId);
    }
  }, [guardian, clinicalContext?.patientId, clinicalContext?.visitId]);
  const prefix = guardian ? "/guardian" : "/staff";
  const patients = useResource<any>(
    prefix + (guardian ? "/children" : "/patients?search="),
  );
  const selectedPatient = useResource<Row>(
    !guardian &&
      patientId &&
      !children(patients.data).some((patient) => patient.id === patientId)
      ? "/staff/patients/" + patientId
      : null,
  );
  const patientOptions = [...children(patients.data)];
  if (
    !guardian &&
    patientId &&
    !patientOptions.some((patient) => patient.id === patientId) &&
    (selectedPatient.data || clinicalContext?.patientId === patientId)
  )
    patientOptions.push(
      selectedPatient.data || {
        id: patientId,
        name: clinicalContext?.patientName,
      },
    );
  const visitHistory = useResource<Row[]>(
    !guardian && patientId ? "/staff/visits?patientId=" + patientId : null,
  );
  const selectedVisit = useResource<Row[]>(
    !guardian && visitId
      ? "/staff/visits?id=" + encodeURIComponent(visitId)
      : null,
  );
  const visits = [...(visitHistory.data || [])];
  const exactVisit = selectedVisit.data?.find((visit) => visit.id === visitId);
  if (exactVisit && !visits.some((visit) => visit.id === visitId))
    visits.unshift(exactVisit);
  const records = useResource<Row[]>(
    patientId ? prefix + "/records?patientId=" + patientId + "&limit=25" : null,
  );
  const issued = useResource<Row[]>(
    patientId ? prefix + "/print-artifacts?patientId=" + patientId : null,
  );
  const tests = useResource<Row[]>(
    patientId
      ? prefix + "/test-orders?patientId=" + patientId + "&limit=25"
      : null,
  );
  const growth = useResource<Row>(
    !guardian && can("clinical.read") && patientId
      ? "/staff/patients/" + patientId + "/growth"
      : null,
  );
  return (
    <>
      <div className="toolbar">
        <SelectPatient
          patients={patientOptions}
          value={patientId}
          onChange={(v) => {
            setPatient(v);
            setVisit("");
          }}
        />
        {!guardian && (
          <label className="field">
            <span>{t("clinical")}</span>
            <select
              aria-label={t("clinical")}
              value={visitId}
              onChange={(e) => setVisit(e.target.value)}
            >
              <option value="">
                {lang === "ar" ? "سجل بدون زيارة" : "Record without visit"}
              </option>
              {visits.map((v) => (
                <option key={v.id} value={v.id}>
                  {field(v, "patientName")} ·{" "}
                  {date(field(v, "arrivedAt"), lang)}
                </option>
              ))}
            </select>
          </label>
        )}
        {!guardian && (
          <More
            resource={visitHistory}
            label={lang === "ar" ? "تحميل زيارات أقدم" : "Load older visits"}
          />
        )}
        {guardian && (
          <More
            resource={patients}
            label={lang === "ar" ? "تحميل أطفال إضافيين" : "Load more children"}
          />
        )}
      </div>
      {!guardian && <ClinicalDatalists />}
      {!guardian && patientId && (
        <div className="callout clinical-context" aria-live="polite">
          <strong>
            {patientOptions.find((p) => p.id === patientId)?.name ||
              (clinicalContext?.patientId === patientId
                ? clinicalContext.patientName
                : "")}
          </strong>
          <span>
            {visitId
              ? `${lang === "ar" ? "الزيارة" : "Visit"}: ${visitId}`
              : lang === "ar"
                ? "سجل تاريخي دون زيارة"
                : "Historical record without a visit"}
          </span>
          <small>
            {lang === "ar"
              ? "المسودة مرتبطة بهذا الطفل وهذه الزيارة."
              : "Drafts are bound to this child and visit."}
          </small>
        </div>
      )}
      {guardian && <p className="callout">{t("signedOnly")}</p>}
      {!patientId ? (
        <Card>
          <Empty />
        </Card>
      ) : (
        <>
          <nav className="tabs">
            {[
              "records",
              "clinicalProfile",
              "test",
              ...(!guardian
                ? [
                    ...(can("clinical.write")
                      ? ["clinicalNote", "prescription", "vaccine", "followup"]
                      : []),
                    ...(can("clinical.read") ? ["growth"] : []),
                  ]
                : []),
            ].map((k) => (
              <button
                className={tab === k ? "active" : ""}
                key={k}
                onClick={() => setTab(k)}
              >
                {k === "clinicalProfile"
                  ? lang === "ar"
                    ? "الحساسية والتاريخ المستمر"
                    : "Allergies & history"
                  : k === "growth"
                    ? lang === "ar"
                      ? "النمو"
                      : "Growth"
                    : t(k)}
              </button>
            ))}
          </nav>
          {tab === "records" && (
            <State
              resource={records}
              moreLabel={
                lang === "ar" ? "تحميل سجلات أقدم" : "Load older records"
              }
            >
              <div className="timeline">
                {!(records.data || []).length && <Empty />}
                {(records.data || []).map((r) => (
                  <Record
                    key={r.id}
                    record={r}
                    guardian={guardian}
                    artifacts={(issued.data || []).filter(
                      (item) => item.recordId === r.id,
                    )}
                  />
                ))}
              </div>
            </State>
          )}
          {tab === "records" && (
            <Card
              title={
                lang === "ar"
                  ? "تصدير السجل الزمني"
                  : "Export clinical timeline"
              }
            >
              <CommandForm
                submitLabel={t("download")}
                onSubmit={(v) =>
                  download(
                    prefix +
                      "/records/export?patientId=" +
                      patientId +
                      "&format=" +
                      v.format +
                      "&from=" +
                      v.from +
                      "&to=" +
                      v.to,
                    "praxisrx-timeline-" + patientId + "." + v.format,
                  )
                }
              >
                <Field
                  name="from"
                  label={lang === "ar" ? "من تاريخ" : "From"}
                  type="date"
                  required
                />
                <Field
                  name="to"
                  label={lang === "ar" ? "إلى تاريخ" : "To"}
                  type="date"
                  required
                />
                <Field
                  name="format"
                  label={lang === "ar" ? "صيغة الملف" : "File format"}
                  required
                  options={["pdf", "docx", "xlsx"].map((value) => ({
                    value,
                    label: value.toUpperCase(),
                  }))}
                />
              </CommandForm>
            </Card>
          )}
          {tab === "clinicalProfile" && (
            <ClinicalProfile
              key={patientId}
              patientId={patientId}
              guardian={guardian}
            />
          )}
          {tab === "test" && (
            <Tests
              guardian={guardian}
              patientId={patientId}
              visitId={visitId}
              resource={tests}
            />
          )}{" "}
          {["clinicalNote", "prescription", "followup"].includes(tab) && (
            <Card title={t(tab)}>
              <RecordComposer
                key={patientId + "|" + visitId + "|" + tab}
                kind={
                  tab === "clinicalNote"
                    ? "note"
                    : tab === "prescription"
                      ? "prescription"
                      : "followup"
                }
                patientId={patientId}
                visitId={visitId}
              />
            </Card>
          )}
          {tab === "vaccine" && (
            <>
              <VaccineDocumentation
                key={patientId + "|" + visitId}
                patientId={patientId}
                visitId={visitId}
              />
              <Vaccination
                key={patientId + "|" + visitId}
                patientId={patientId}
                visitId={visitId}
              />
            </>
          )}{" "}
          {tab === "growth" && (
            <Card
              title={lang === "ar" ? "قياسات النمو" : "Growth observations"}
            >
              <State resource={growth}>
                {growth.data?.enabled === false || growth.data?.disabled ? (
                  <p className="callout">
                    {growth.data?.message ||
                      (lang === "ar"
                        ? "نتائج النمو غير متاحة: أكمل تاريخ الميلاد والقياسات، ثم ارفع مرجعاً رسمياً وراجعه وفعّله من الإعدادات."
                        : "Growth results are unavailable. Complete DOB and measurements, then upload, validate and activate an official reference in settings.")}
                  </p>
                ) : (
                  <>
                    <GrowthPlot growth={growth.data || {}} />
                    <Rows
                      rows={list(
                        growth.data?.observations || growth.data?.points,
                      )}
                      columns={[
                        {
                          key: "measuredAt",
                          title: t("date"),
                          render: (r) => date(r.measuredAt, lang),
                        },
                        {
                          key: "metric",
                          title: lang === "ar" ? "القياس" : "Metric",
                        },
                        {
                          key: "value",
                          title: lang === "ar" ? "القيمة" : "Value",
                        },
                        {
                          key: "z",
                          title: "Z-score",
                          render: (r) => r.z ?? "—",
                        },
                        {
                          key: "unavailable",
                          title: t("status"),
                          render: (r) =>
                            r.unavailable || r.percentileUnavailable
                              ? lang === "ar"
                                ? r.unavailable ===
                                  "cdc_extended_bmi_reference_required"
                                  ? "يتطلب مرجع CDC الموسع لمؤشر كتلة الجسم"
                                  : r.percentileUnavailable
                                    ? "النسبة المئوية غير متاحة خارج نطاق المرجع المعتمد"
                                    : "غير متاح — راجع المرجع والقياس"
                                : r.unavailable ===
                                    "cdc_extended_bmi_reference_required"
                                  ? "Extended CDC BMI reference required"
                                  : r.percentileUnavailable
                                    ? "Percentile unavailable outside validated reference domain"
                                    : "Unavailable — check reference and measurement"
                              : r.reference,
                        },
                      ]}
                    />
                  </>
                )}
              </State>
            </Card>
          )}
          {!guardian && visitId && can("clinical.sign") && (
            <Card>
              <p className="muted">
                {lang === "ar"
                  ? "الإنهاء السريري يوقّع المسودات. خروج الغرفة ومهام المساعد إجراءات مستقلة."
                  : "Clinical finalization signs drafts. Room exit and assistant tasks are separate actions."}
              </p>
              <Action
                className="primary"
                path={"/staff/visits/" + visitId + "/finalize"}
                body={{
                  version: visits.find((v) => v.id === visitId)?.version,
                }}
              >
                {t("finalize")}
              </Action>
            </Card>
          )}
        </>
      )}
    </>
  );
}
function RecordComposer({
  kind,
  patientId,
  visitId,
  source,
}: {
  kind: string;
  patientId: string;
  visitId?: string;
  source?: Row;
}) {
  const { t, lang, drafts } = useApp();
  const draftKey =
    patientId +
    "|" +
    (visitId || "history") +
    "|" +
    kind +
    "|" +
    (source?.id || "new");
  const saved = drafts.current[draftKey];
  const original = parse(source?.body) || {};
  const postTask = original.postTask || {};
  const originalFields = Object.fromEntries(
    Object.entries({
      history: original.history,
      examination: original.examination,
      diagnosis: original.diagnosis,
      instructions: original.instructions,
      followupDate: original.targetDate || original.date,
      timeframe: original.timeframe,
      followupType: original.type,
      taskKind: postTask.kind,
      taskTitle: postTask.title,
      taskProductId: postTask.productId,
      taskQuantity: postTask.quantity,
      taskDoseAmount: postTask.doseAmount,
      taskDoseUnit: postTask.doseUnit,
      taskInstructions: postTask.instructions,
    })
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, String(value)]),
  );
  const [medicines, setMedicines] = useState<Row[]>(
    saved?.medicines ||
      original.medicines || [
        { name: "", amount: "", unit: "", schedule: "", duration: "" },
      ],
  );
  const [task, setTask] = useState(saved?.task ?? !!original.postTask);
  useEffect(() => {
    drafts.current[draftKey] = {
      fields: drafts.current[draftKey]?.fields || {},
      medicines,
      task,
    };
  }, [draftKey, medicines, task]);
  const stock = useResource<Row>(task ? "/staff/stock" : null);
  return (
    <CommandForm
      reset={false}
      draft={saved?.fields || originalFields}
      onDraft={(fields) => {
        drafts.current[draftKey] = { fields, medicines, task };
      }}
      onSubmit={async (v, form) => {
        let body: Row = {
          history: v.history,
          examination: v.examination,
          diagnosis: v.diagnosis,
          instructions: v.instructions,
        };
        if (kind === "prescription") {
          if (
            medicines.some(
              (m) =>
                !m.name || !(Number(m.amount) > 0) || !m.unit || !m.schedule,
            )
          )
            throw new Error(
              lang === "ar"
                ? "أدخل اسم كل دواء وجرعته وتكراره يدوياً"
                : "Enter every medicine name, dose and frequency manually",
            );
          body = {
            diagnosis: v.diagnosis,
            medicines: medicines.map((m) => ({
              ...m,
              amount: Number(m.amount),
            })),
            instructions: v.instructions,
          };
        }
        if (kind === "followup")
          body = {
            targetDate: v.followupDate || undefined,
            timeframe: v.timeframe || undefined,
            type: v.followupType,
            instructions: v.instructions,
          };
        if (task)
          body.postTask = {
            kind: v.taskKind,
            title: v.taskTitle,
            instructions: v.taskInstructions,
            ...(["vaccination", "vaccine", "administer_vaccine"].includes(
              v.taskKind,
            )
              ? {
                  productId: v.taskProductId,
                  quantity: Number(v.taskQuantity),
                  doseAmount: Number(v.taskDoseAmount),
                  doseUnit: v.taskDoseUnit,
                }
              : {}),
          };
        const result = await (source
          ? api(
              "/staff/records/" +
                source.id +
                (source.status === "draft" ? "" : "/amend"),
              source.status === "draft" ? "PUT" : "POST",
              {
                version: source.version,
                body,
                reason: v.reason,
              },
            )
          : api("/staff/records", "POST", {
              patientId,
              visitId: visitId || undefined,
              kind,
              body,
            }));
        delete drafts.current[draftKey];
        form.reset();
        setMedicines([
          { name: "", amount: "", unit: "", schedule: "", duration: "" },
        ]);
        setTask(false);
        return result;
      }}
    >
      {kind === "note" && (
        <>
          <Field name="history" label={t("medicalHistory")} type="textarea" />
          <Field
            name="examination"
            label={t("examination")}
            type="textarea"
            required
          />
        </>
      )}
      <Field
        name="diagnosis"
        label={t("diagnosis")}
        list="praxisrx-diagnoses"
        required={kind !== "followup"}
      />
      {kind === "prescription" && (
        <div className="wide medicine-editor">
          {medicines.map((m, i) => (
            <div className="medicine-row" key={i}>
              {["name", "amount", "unit", "schedule", "duration"].map((k) => (
                <label className="field" key={k}>
                  <span>
                    {
                      (
                        {
                          name: t("name"),
                          amount:
                            lang === "ar" ? "الجرعة اليدوية" : "Manual dose",
                          unit: lang === "ar" ? "وحدة الجرعة" : "Dose unit",
                          schedule:
                            lang === "ar" ? "التكرار والجدول" : "Dose schedule",
                          duration: lang === "ar" ? "المدة" : "Duration",
                        } as Row
                      )[k]
                    }
                  </span>
                  <input
                    list={k === "name" ? "praxisrx-medications" : undefined}
                    value={m[k]}
                    type={k === "amount" ? "number" : "text"}
                    min={k === "amount" ? 0.0001 : undefined}
                    step="any"
                    required={["name", "amount", "unit", "schedule"].includes(
                      k,
                    )}
                    onChange={(e) =>
                      setMedicines(
                        medicines.map((x, index) =>
                          index === i ? { ...x, [k]: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
              ))}
              <button
                type="button"
                onClick={() =>
                  setMedicines(medicines.filter((_, j) => j !== i))
                }
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setMedicines([
                ...medicines,
                { name: "", amount: "", unit: "", schedule: "", duration: "" },
              ])
            }
          >
            {t("new")} {lang === "ar" ? "دواء" : "medicine"}
          </button>
        </div>
      )}
      {kind === "followup" && (
        <>
          <Field
            name="followupType"
            label={lang === "ar" ? "نوع المتابعة" : "Follow-up type"}
            required
          />
          <Field name="followupDate" label={t("date")} type="date" />
          <Field
            name="timeframe"
            label={
              lang === "ar" ? "الفترة المحددة للمتابعة" : "Follow-up timeframe"
            }
            help={
              lang === "ar"
                ? "حدد تاريخاً أو فترة صريحة."
                : "Specify a date or an explicit timeframe."
            }
          />
        </>
      )}
      <Field name="instructions" label={t("treatment")} type="textarea" />
      <label className="check wide">
        <input
          type="checkbox"
          checked={task}
          onChange={(e) => setTask(e.target.checked)}
        />
        {lang === "ar" ? "طلب مهمة من المساعد" : "Request assistant task"}
      </label>
      {task && (
        <>
          <Field
            name="taskKind"
            label={lang === "ar" ? "نوع المهمة" : "Task kind"}
            required
            options={["followup", "check", "procedure", "vaccination"].map(
              (x) => ({
                value: x,
                label: t(x),
              }),
            )}
          />
          <Field name="taskTitle" label={t("title")} required />
          <div className="wide callout">
            {lang === "ar"
              ? "عند اختيار التطعيم، سجّل المنتج والوحدات والجرعة المقصودة يدوياً"
              : "For vaccination tasks, manually specify product, stock units and intended dose"}
          </div>
          <Field
            name="taskProductId"
            label={t("productId")}
            options={list(stock.data?.products).map((p) => ({
              value: p.id,
              label: p.name,
            }))}
          />
          <Field
            name="taskQuantity"
            label={t("quantity")}
            type="number"
            min={1}
          />
          <Field
            name="taskDoseAmount"
            label={
              lang === "ar" ? "كمية الجرعة المقصودة" : "Intended dose amount"
            }
            type="number"
            min={0}
            step="any"
          />
          <Field
            name="taskDoseUnit"
            label={
              lang === "ar" ? "وحدة الجرعة المقصودة" : "Intended dose unit"
            }
          />
          <Field
            name="taskInstructions"
            label={t("notes")}
            type="textarea"
            required
          />
        </>
      )}
      {source && (
        <Field name="reason" label={t("reason")} type="textarea" required />
      )}
      {stock.error && <p>{stock.error}</p>}
    </CommandForm>
  );
}
function Record({
  record: r,
  guardian,
  artifacts = [],
}: {
  record: Row;
  guardian: boolean;
  artifacts?: Row[];
}) {
  const { t, lang, notify, actor } = useApp();
  const can = (permission: string) =>
    actor?.permissions.some((p) => p === "*" || p === permission);
  const [amend, setAmend] = useState(false);
  const [restrict, setRestrict] = useState(false);
  const [print, setPrint] = useState(false);
  const templates = useResource<Row[]>(print ? "/staff/print-templates" : null);
  const body = parse(r.body) || {};
  return (
    <Card
      title={t(r.kind === "note" ? "clinicalNote" : r.kind)}
      aside={<Badge>{r.status}</Badge>}
    >
      <div className="record-meta">
        {date(field(r, "createdAt"), lang)}{" "}
        {field(r, "signedAt") && " · " + date(field(r, "signedAt"), lang)}
      </div>
      {artifacts.length > 0 && (
        <div className="row-actions">
          {artifacts.map((item) => (
            <button
              key={item.id}
              onClick={() =>
                download(
                  (guardian ? "/guardian" : "/staff") +
                    "/print-artifacts/" +
                    item.id,
                  "praxisrx-record-" + item.id + ".pdf",
                ).catch((error) => notify(error.message, true))
              }
            >
              {lang === "ar" ? "تنزيل نسخة PDF صادرة" : "Download issued PDF"} ·{" "}
              {date(item.createdAt, lang)}
            </button>
          ))}
        </div>
      )}
      <div className="record-body">
        {Object.entries(body)
          .filter(([k]) => !["tasks", "amendment", "provenance"].includes(k))
          .map(([key, value]) => (
            <div key={key}>
              <strong>
                {t(key === "profile" ? "longitudinal_history" : key)}
              </strong>
              {key === "profile" ? (
                <ProfileSummary profile={value as Row} />
              ) : Array.isArray(value) ? (
                <Rows
                  rows={value}
                  columns={Object.keys(value[0] || {}).map((k) => ({
                    key: k,
                    title:
                      key === "medicines" && k === "amount"
                        ? lang === "ar"
                          ? "مقدار الجرعة"
                          : "Dose amount"
                        : t(k),
                  }))}
                />
              ) : typeof value === "object" ? (
                <dl>
                  {Object.entries((value as Row) || {}).map(([k, v]) => (
                    <div key={k}>
                      <dt>{t(k)}</dt>
                      <dd>{String(v)}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p>{String(value || "—")}</p>
              )}
            </div>
          ))}
      </div>
      {!guardian && (
        <div className="row-actions">
          {r.status === "draft" && (
            <>
              {can("clinical.write") && r.kind !== "test_result" && (
                <button onClick={() => setAmend(!amend)}>
                  {lang === "ar" ? "مراجعة المسودة" : "Revise draft"}
                </button>
              )}
              {can("clinical.sign") && (
                <Action
                  path={"/staff/records/" + r.id + "/sign"}
                  body={{ version: r.version }}
                >
                  {lang === "ar" ? "توقيع السجل" : "Sign record"}
                </Action>
              )}
            </>
          )}
          {r.status === "signed" && (
            <>
              {can("clinical.write") && r.kind !== "test_result" && (
                <button onClick={() => setAmend(!amend)}>
                  {lang === "ar" ? "إضافة تعديل موثق" : "Create amendment"}
                </button>
              )}
              {can("records.print") && (
                <button onClick={() => setPrint(!print)}>{t("print")}</button>
              )}
            </>
          )}
          {can("clinical.restrict") && (
            <button onClick={() => setRestrict(!restrict)}>
              {lang === "ar" ? "إدارة رؤية ولي الأمر" : "Guardian visibility"}
            </button>
          )}
        </div>
      )}
      {amend &&
        (r.kind.startsWith("vaccination") ? (
          <VaccineRevision record={r} />
        ) : r.kind === "longitudinal_history" ? (
          <ClinicalProfile patientId={field(r, "patientId")} revision={r} />
        ) : (
          <RecordComposer
            source={r}
            kind={r.kind}
            patientId={field(r, "patientId")}
            visitId={field(r, "visitId")}
          />
        ))}{" "}
      {restrict && (
        <CommandForm
          onSubmit={(v) =>
            api("/staff/records/" + r.id + "/restrict", "POST", {
              version: r.version,
              restricted: v.restricted === "true",
              reason: v.reason,
            })
          }
        >
          <Field
            name="restricted"
            label={lang === "ar" ? "الرؤية" : "Visibility"}
            options={[
              {
                value: "true",
                label:
                  lang === "ar" ? "مقيد بقرار الطبيب" : "Restricted by doctor",
              },
              {
                value: "false",
                label:
                  lang === "ar"
                    ? "متاح لولي الأمر المتحقق"
                    : "Visible to verified guardian",
              },
            ]}
            required
          />
          <Field name="reason" label={t("reason")} required />
        </CommandForm>
      )}
      {print && (
        <CommandForm
          submitLabel={t("print")}
          onSubmit={async (v) => {
            const artifact = await api(
              "/staff/records/" + r.id + "/print",
              "POST",
              { templateId: v.templateId },
            );
            await download(
              "/staff/print-artifacts/" + artifact.id,
              "prescription.pdf",
            );
            notify(artifact.hash);
          }}
        >
          <Field
            name="templateId"
            label={
              lang === "ar" ? "قالب الطباعة المنشور" : "Published template"
            }
            required
            options={(templates.data || [])
              .filter((x) => x.status === "published")
              .map((x) => ({ value: x.id, label: x.name }))}
          />
        </CommandForm>
      )}
    </Card>
  );
}
function Tests({
  guardian,
  patientId,
  visitId,
  resource,
}: {
  guardian: boolean;
  patientId: string;
  visitId: string;
  resource: ReturnType<typeof useResource<Row[]>>;
}) {
  const { t, lang, actor } = useApp();
  const can = (p: string) =>
    !!actor?.permissions.some((x) => x === "*" || x === p);
  return (
    <>
      <State
        resource={resource}
        moreLabel={
          lang === "ar" ? "تحميل طلبات فحوص أقدم" : "Load older test orders"
        }
      >
        {(resource.data || []).map((test) => (
          <Card
            key={test.id}
            title={test.name}
            aside={<Badge>{test.status}</Badge>}
          >
            <p>{test.instructions}</p>
            {can("attachments.upload") && (
              <Attachments
                patientId={test.patientId || patientId}
                testOrderId={test.id}
                guardian={guardian}
              />
            )}
            {test.result && (
              <p className="preserve-lines">
                {parse(test.result)?.text || JSON.stringify(parse(test.result))}
              </p>
            )}
            {!guardian &&
              (can("clinical.write") || can("results.capture")) &&
              test.status !== "cancelled" && (
                <CommandForm
                  onSubmit={(v) =>
                    api("/staff/test-orders/" + test.id + "/result", "POST", {
                      version: test.version,
                      result: { text: v.text },
                      reason: v.reason || undefined,
                    })
                  }
                >
                  <Field
                    name="text"
                    label={
                      lang === "ar" ? "النتيجة المستلمة" : "Received result"
                    }
                    type="textarea"
                    required
                  />
                  {test.status !== "ordered" && (
                    <Field
                      name="reason"
                      label={
                        lang === "ar"
                          ? "سبب تصحيح النتيجة"
                          : "Result correction reason"
                      }
                      type="textarea"
                      required
                    />
                  )}
                </CommandForm>
              )}
            {!guardian &&
              can("clinical.sign") &&
              test.status === "resulted" && (
                <CommandForm
                  submitLabel={
                    lang === "ar"
                      ? "مراجعة واعتماد النتيجة"
                      : "Review and approve result"
                  }
                  onSubmit={(v) =>
                    api("/staff/test-orders/" + test.id + "/review", "POST", {
                      version: test.version,
                      restricted: v.restricted === "true",
                    })
                  }
                >
                  <Field
                    name="restricted"
                    label={lang === "ar" ? "رؤية النتيجة" : "Result visibility"}
                    defaultValue="false"
                    options={[
                      {
                        value: "false",
                        label: lang === "ar" ? "متاحة" : "Visible",
                      },
                      {
                        value: "true",
                        label: lang === "ar" ? "مقيدة" : "Restricted",
                      },
                    ]}
                  />
                </CommandForm>
              )}
          </Card>
        ))}
        {!(resource.data || []).length && <Empty />}
      </State>
      {!guardian && can("clinical.write") && (
        <Card title={lang === "ar" ? "طلب فحص" : "Order test"}>
          <CommandForm
            onSubmit={(v) =>
              api("/staff/test-orders", "POST", {
                ...v,
                patientId,
                visitId: visitId || undefined,
              })
            }
          >
            <Field
              name="name"
              label={t("name")}
              required
              list="praxisrx-investigations"
            />
            <Field
              name="category"
              label={lang === "ar" ? "الفئة" : "Category"}
              required
              options={["laboratory", "imaging", "other"].map((x) => ({
                value: x,
                label: t(x),
              }))}
            />
            <Field name="instructions" label={t("notes")} type="textarea" />
          </CommandForm>
        </Card>
      )}
    </>
  );
}
export function Vaccination({
  patientId,
  visitId,
}: {
  patientId: string;
  visitId?: string;
}) {
  const { t, lang } = useApp();
  const [productId, setProduct] = useState("");
  const stock = useResource<Row>("/staff/stock");
  return (
    <Card title={t("vaccine")}>
      <State resource={stock}>
        <CommandForm
          onSubmit={(v) =>
            api("/staff/vaccinations", "POST", {
              patientId,
              visitId,
              productId: v.productId,
              containerId: v.containerId || undefined,
              quantity: Number(v.quantity),
              body: {
                site: v.site,
                route: v.route,
                doseAmount: Number(v.doseAmount),
                doseUnit: v.doseUnit,
                notes: v.notes,
              },
              discrepancyReason: v.discrepancyReason,
            })
          }
        >
          <Field
            name="productId"
            onValue={setProduct}
            label={lang === "ar" ? "التطعيم" : "Vaccine product"}
            required
            options={list(stock.data?.products).map((x) => ({
              value: x.id,
              label: x.name,
            }))}
          />
          <Field
            name="containerId"
            label={lang === "ar" ? "العبوة الفعلية" : "Actual container"}
            options={list(stock.data?.containers)
              .filter(
                (x) =>
                  x.productId === productId &&
                  !x.expired &&
                  !x.quarantined &&
                  x.balance > 0,
              )
              .map((x) => ({ value: x.id, label: x.id + " · " + x.balance }))}
          />
          <Field
            name="quantity"
            label={lang === "ar" ? "الوحدات المستهلكة" : "Units used"}
            type="number"
            min={1}
            required
          />
          <Field
            name="doseAmount"
            label={lang === "ar" ? "الجرعة المعطاة" : "Administered dose"}
            type="number"
            step="any"
            min={0.0001}
            required
          />
          <Field
            name="doseUnit"
            label={lang === "ar" ? "وحدة الجرعة" : "Dose unit"}
            required
          />
          <Field
            name="site"
            label={lang === "ar" ? "موضع الإعطاء" : "Administration site"}
            required
          />
          <Field
            name="route"
            label={lang === "ar" ? "طريقة الإعطاء" : "Administration route"}
            required
          />
          <Field name="notes" label={t("notes")} type="textarea" />
          <Field
            name="discrepancyReason"
            label={
              lang === "ar"
                ? "سبب فروق المخزون إن تعذر الخصم"
                : "Stock discrepancy reason if debit is unavailable"
            }
            type="textarea"
          />
        </CommandForm>
      </State>
    </Card>
  );
}
export function Tasks() {
  const { t, lang } = useApp();
  const [statuses, setStatuses] = useState<Row>({});
  const r = useResource<Row[]>("/staff/tasks");
  const stock = useResource<Row>("/staff/stock");
  return (
    <State resource={r}>
      {(r.data || []).map((task) => (
        <Card
          title={task.title}
          key={task.id}
          aside={<Badge>{task.status}</Badge>}
        >
          <p>{parse(task.body)?.instructions}</p>
          <small className="mono">{field(task, "patientId")}</small>
          {task.status === "pending" && (
            <CommandForm
              onSubmit={(v) =>
                api("/staff/tasks/" + task.id + "/complete", "POST", {
                  version: task.version,
                  status: v.status,
                  result: {
                    text: v.text,
                    site: v.site,
                    route: v.route,
                    dose: v.dose,
                    ...(v.doseAmount
                      ? {
                          doseAmount: Number(v.doseAmount),
                          doseUnit: v.doseUnit,
                        }
                      : {}),
                  },
                  reason: v.reason,
                  containerId: v.containerId,
                })
              }
            >
              <Field
                name="status"
                label={t("status")}
                defaultValue="completed"
                onValue={(value) =>
                  setStatuses({ ...statuses, [task.id]: value })
                }
                required
                options={["completed", "declined", "cancelled"].map((x) => ({
                  value: x,
                  label: t(x),
                }))}
              />
              <Field
                name="text"
                label={lang === "ar" ? "توثيق التنفيذ" : "Completion record"}
                type="textarea"
                required
              />
              {["vaccine", "vaccination", "administer_vaccine"].includes(
                task.kind,
              ) &&
                (statuses[task.id] || "completed") === "completed" && (
                  <>
                    <Field
                      name="containerId"
                      label={lang === "ar" ? "العبوة" : "Container"}
                      help={
                        lang === "ar"
                          ? "اختر العبوة الفعلية، أو سجّل سبب فرق المخزون"
                          : "Select actual container, or record a stock discrepancy reason"
                      }
                      options={list(stock.data?.containers)
                        .filter(
                          (x) =>
                            !x.expired &&
                            !x.quarantined &&
                            x.balance > 0 &&
                            list(stock.data?.lots).find(
                              (l) => l.id === field(x, "lotId"),
                            )?.productId === parse(task.body)?.productId,
                        )
                        .map((x) => ({ value: x.id, label: x.id }))}
                    />
                    <Field
                      name="site"
                      label={lang === "ar" ? "موضع الإعطاء" : "Site"}
                      required
                    />
                    <Field
                      name="route"
                      label={lang === "ar" ? "طريقة الإعطاء" : "Route"}
                      required
                    />
                    <Field
                      name="doseAmount"
                      label={
                        lang === "ar"
                          ? "كمية الجرعة المعطاة"
                          : "Administered dose amount"
                      }
                      type="number"
                      step="any"
                      min={0}
                      required
                    />
                    <Field
                      name="doseUnit"
                      label={
                        lang === "ar"
                          ? "وحدة الجرعة المعطاة"
                          : "Administered dose unit"
                      }
                      required
                    />
                    <p className="wide callout">
                      {lang === "ar" ? "أمر الطبيب" : "Doctor order"}:{" "}
                      {parse(task.body)?.doseAmount}{" "}
                      {parse(task.body)?.doseUnit} · {t("quantity")}:{" "}
                      {parse(task.body)?.quantity}
                    </p>
                  </>
                )}
              <Field
                name="reason"
                label={t("reason")}
                type="textarea"
                required={(statuses[task.id] || "completed") !== "completed"}
              />
            </CommandForm>
          )}
        </Card>
      ))}
      {!(r.data || []).length && <Empty />}
    </State>
  );
}
