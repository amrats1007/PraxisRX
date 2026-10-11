import { useEffect, useState } from "react";
import { CredentialReissue } from "./credentials";
import { MasterDataSettings } from "./clinical-master";
import { LogoPicker, uploadClinicLogo } from "./branding";
import {
  ClinicContactFields,
  ClinicSpecialtyFields,
  WeeklyHoursEditor,
  clinicContactValue,
  clinicPhones,
  weeklyScheduleValue,
  workingDays,
} from "./clinic-setup-fields";
import {
  WeeklyVisitCapacityEditor,
  visitCapacityDrafts,
  visitCapacityValue,
} from "./visit-capacity-fields";
import {
  PortalCapacityEditor,
  portalCapacityDrafts,
  portalCapacityValue,
} from "./portal-capacity-fields";
import {
  api,
  downloadCommand,
  field,
  list,
  parse,
  preview,
  type Row,
} from "./api";
import {
  Action,
  Badge,
  Card,
  CommandForm,
  date,
  Empty,
  Field,
  Rows,
  State,
  useApp,
  useResource,
} from "./ui";
export function Settings() {
  const { t, lang, actor } = useApp();
  const allowed = (permission: string) =>
    !!actor?.permissions.some((p) => p === "*" || p === permission);
  const choices = [
    "clinic",
    "schedule",
    "vitals",
    "clinicalMasterData",
    "stock",
    "paymentChannels",
    "users",
    "policies",
    "workflow",
    "printing",
    "growth",
    "backup",
  ].filter((key) =>
    allowed(
      (
        {
          users: "users.manage",
          printing: "printing.manage",
          growth: "growth.manage",
          backup: "backup.manage",
        } as Row
      )[key] || "settings.manage",
    ),
  );
  const [tab, setTab] = useState(choices[0] || "clinic");
  useEffect(() => {
    if (!choices.includes(tab)) setTab(choices[0] || "clinic");
  }, [choices.join("|"), tab]);
  const r = useResource<Row>(
    allowed("settings.manage") ? "/staff/settings" : null,
  );
  return (
    <>
      <nav className="tabs">
        {choices.map((k) => (
          <button
            key={k}
            className={tab === k ? "active" : ""}
            onClick={() => setTab(k)}
          >
            {
              (
                {
                  clinic: t("clinic"),
                  schedule: t("appointments"),
                  vitals: lang === "ar" ? "القياسات" : "Vitals",
                  clinicalMasterData:
                    lang === "ar" ? "القوائم السريرية" : "Clinical catalogs",
                  stock:
                    lang === "ar" ? "إعدادات المخزون" : "Inventory settings",
                  paymentChannels:
                    lang === "ar" ? "قنوات الدفع" : "Payment channels",
                  users: lang === "ar" ? "الفريق والصلاحيات" : "Users & access",
                  policies: t("policies"),
                  workflow:
                    lang === "ar" ? "سير العمل والأمان" : "Workflow & security",
                  printing: lang === "ar" ? "قوالب الطباعة" : "Print layouts",
                  growth: lang === "ar" ? "مراجع النمو" : "Growth references",
                  backup: lang === "ar" ? "النسخ الاحتياطية" : "Backups",
                } as Row
              )[k]
            }
          </button>
        ))}
      </nav>
      {tab === "users" ? (
        <Users />
      ) : tab === "policies" ? (
        <Policies />
      ) : tab === "printing" ? (
        <PrintLayouts />
      ) : tab === "growth" ? (
        <>
          {r.data && allowed("settings.manage") && (
            <Card
              title={
                lang === "ar"
                  ? "قياسات النمو الاختيارية"
                  : "Optional growth metrics"
              }
            >
              <CommandForm
                onSubmit={(v, form) =>
                  api("/staff/settings/growth.optionalMetrics", "PUT", {
                    version: r.data?._versions?.["growth.optionalMetrics"] ?? 0,
                    value: new FormData(form).getAll("metrics"),
                  })
                }
              >
                {["bmi", "headCircumference"].map((key) => (
                  <label className="check" key={key}>
                    <input
                      name="metrics"
                      type="checkbox"
                      value={key}
                      defaultChecked={list(
                        r.data?.["growth.optionalMetrics"],
                      ).includes(key as any)}
                    />
                    {t(key)}
                  </label>
                ))}
                <p className="wide muted">
                  {lang === "ar"
                    ? "يتطلب كل قياس بيانات مرجعية ملائمة معتمدة ومفعلة."
                    : "Each metric requires matching approved and active reference data."}
                </p>
              </CommandForm>
            </Card>
          )}
          <GrowthPacks />
        </>
      ) : tab === "clinicalMasterData" ? (
        <State resource={r}>
          {r.data && (
            <MasterDataSettings
              key={r.data._versions?.clinicalMasterData ?? 0}
              values={r.data}
            />
          )}
        </State>
      ) : tab === "backup" ? (
        <Backups />
      ) : (
        <State resource={r}>
          {r.data && (
            <SettingEditor
              key={tab + JSON.stringify(r.data._versions)}
              settingKey={tab}
              values={r.data}
            />
          )}
        </State>
      )}
    </>
  );
}
function SettingEditor({
  settingKey: key,
  values,
}: {
  settingKey: string;
  values: Row;
}) {
  const { t, lang } = useApp();
  const current = values[key] || {};
  const [logo, setLogo] = useState(current.logo || "");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [scheduleTypes, setTypes] = useState<Row[]>(list(current.visitTypes));
  const [vitals, setVitals] = useState<Row[]>(list(current.fields));
  const [channels, setChannels] = useState<Row[]>(list(values.paymentChannels));
  const [taskRules, setTaskRules] = useState<Row[]>(list(values.taskRules));
  const [services, setServices] = useState<Row[]>(list(current.services));
  const [days, setDays] = useState(() => workingDays(current));
  const [capacities, setCapacities] = useState(() =>
    visitCapacityDrafts(current),
  );
  const [phones, setPhones] = useState(() => clinicPhones(current));
  const [portalCapacity, setPortalCapacity] = useState(() =>
    portalCapacityDrafts(current),
  );
  const update = (name: string, value: any) =>
    api("/staff/settings/" + name, "PUT", {
      version: values._versions?.[name] ?? 0,
      value,
    });
  if (key === "workflow")
    return (
      <>
        <Card title={lang === "ar" ? "سير العمل" : "Workflow"}>
          <CommandForm
            reset={false}
            onSubmit={async (v) => {
              await update("refundPolicy", {
                requireSeparateApprover: v.requireSeparateApprover === "true",
                instructions: v.refundInstructions,
              });
            }}
          >
            <Field
              name="requireSeparateApprover"
              label={
                lang === "ar"
                  ? "اعتماد الاسترداد من شخص آخر"
                  : "Require a separate refund approver"
              }
              defaultValue={String(
                !!values.refundPolicy?.requireSeparateApprover,
              )}
              options={[
                { value: "true", label: lang === "ar" ? "مطلوب" : "Required" },
                {
                  value: "false",
                  label: lang === "ar" ? "اختياري" : "Optional",
                },
              ]}
            />
            <Field
              name="refundInstructions"
              label={
                lang === "ar" ? "تعليمات الاسترداد" : "Refund instructions"
              }
              type="textarea"
              defaultValue={values.refundPolicy?.instructions}
            />
          </CommandForm>
        </Card>
        <Card
          title={
            lang === "ar"
              ? "مهام المساعد عند خروج الغرفة"
              : "Assistant tasks on room exit"
          }
        >
          <CommandForm
            reset={false}
            onSubmit={() => update("taskRules", taskRules)}
          >
            <div className="wide">
              {taskRules.map((rule, i) => (
                <EditRow
                  key={i}
                  row={rule}
                  fields={["recordKind", "taskKind", "title"]}
                  labels={{
                    recordKind: lang === "ar" ? "نوع السجل" : "Record kind",
                    taskKind: lang === "ar" ? "نوع المهمة" : "Task kind",
                    title: t("title"),
                  }}
                  onChange={(value) =>
                    setTaskRules(
                      taskRules.map((r, index) => (index === i ? value : r)),
                    )
                  }
                  onDelete={() =>
                    setTaskRules(taskRules.filter((_, index) => index !== i))
                  }
                />
              ))}
              <button
                type="button"
                onClick={() => setTaskRules([...taskRules, { enabled: true }])}
              >
                {t("new")}
              </button>
            </div>
          </CommandForm>
        </Card>
        <Card title={lang === "ar" ? "أمان الجلسات" : "Session security"}>
          <CommandForm
            reset={false}
            onSubmit={(v) =>
              update("security", {
                sessionMinutes: Number(v.sessionMinutes),
                guardianSessionMinutes: Number(v.guardianSessionMinutes),
                remoteStaffEnabled: v.remoteStaffEnabled === "true",
                remoteGuardianEnabled: v.remoteGuardianEnabled === "true",
              })
            }
          >
            <Field
              name="sessionMinutes"
              label={
                lang === "ar" ? "جلسة الفريق بالدقائق" : "Staff session minutes"
              }
              type="number"
              min={5}
              required
              defaultValue={values.security?.sessionMinutes ?? 480}
            />
            <Field
              name="guardianSessionMinutes"
              label={
                lang === "ar"
                  ? "جلسة ولي الأمر بالدقائق"
                  : "Guardian session minutes"
              }
              type="number"
              min={5}
              required
              defaultValue={values.security?.guardianSessionMinutes ?? 480}
            />
            <Field
              name="remoteStaffEnabled"
              label={
                lang === "ar"
                  ? "بوابة الفريق خارج الشبكة المحلية"
                  : "Staff portal outside the local network"
              }
              defaultValue={String(!!values.security?.remoteStaffEnabled)}
              options={[
                { value: "false", label: lang === "ar" ? "معطلة" : "Disabled" },
                {
                  value: "true",
                  label:
                    lang === "ar"
                      ? "مفعلة عبر الأصل المعتمد"
                      : "Enabled via approved origin",
                },
              ]}
            />
            <Field
              name="remoteGuardianEnabled"
              label={
                lang === "ar"
                  ? "بوابة ولي الأمر خارج الشبكة المحلية"
                  : "Guardian portal outside the local network"
              }
              defaultValue={String(!!values.security?.remoteGuardianEnabled)}
              options={[
                { value: "false", label: lang === "ar" ? "معطلة" : "Disabled" },
                {
                  value: "true",
                  label:
                    lang === "ar"
                      ? "مفعلة عبر الأصل المعتمد"
                      : "Enabled via approved origin",
                },
              ]}
            />
          </CommandForm>
        </Card>
      </>
    );
  return (
    <Card title={key === "schedule" ? t("appointments") : t(key)}>
      <CommandForm
        reset={false}
        onSubmit={async (v) => {
          let value: Row | Row[] = {};
          if (key === "clinic") {
            const contact = clinicContactValue(
              phones,
              v.mapsUrl,
              lang,
              current,
            );
            const savedLogo = logoFile
              ? await uploadClinicLogo(logoFile)
              : logo;
            if (logoFile) {
              setLogo(savedLogo);
              setLogoFile(null);
            }
            value = {
              ...current,
              ...v,
              ...contact,
              services,
              logo: savedLogo,
            };
          }
          if (key === "schedule")
            value = {
              ...current,
              ...weeklyScheduleValue(days, lang),
              dailyLimits: visitCapacityValue(
                capacities,
                days,
                scheduleTypes,
                lang,
              ),
              portalLimits: portalCapacityValue(
                portalCapacity,
                scheduleTypes,
                lang,
              ),
              visitTypes: scheduleTypes.map((item) => ({
                ...Object.fromEntries(
                  Object.entries(item).filter(
                    ([key]) => !["price", "urgentPrice"].includes(key),
                  ),
                ),
                durationMinutes: Number(item.durationMinutes),
                urgentDurationMinutes: Number(item.durationMinutes),
                priceMinor:
                  item.price === undefined
                    ? Number(item.priceMinor)
                    : Math.round(Number(item.price) * 100),
                urgentPriceMinor:
                  item.urgentPrice === undefined
                    ? Number(item.urgentPriceMinor ?? item.priceMinor)
                    : Math.round(Number(item.urgentPrice) * 100),
              })),
            };
          if (key === "vitals") value = { ...current, fields: vitals };
          if (key === "paymentChannels") value = channels;
          if (key === "stock")
            value = { nearExpiryDays: Number(v.nearExpiryDays) };
          await update(key, value);
        }}
      >
        {key === "stock" && (
          <Field
            name="nearExpiryDays"
            label={
              lang === "ar"
                ? "عدد أيام التنبيه قبل انتهاء الصلاحية"
                : "Near-expiry alert days"
            }
            type="number"
            min={1}
            max={365}
            required
            defaultValue={current?.nearExpiryDays ?? 30}
          />
        )}
        {key === "clinic" && (
          <>
            <Field
              name="nameAr"
              label={t("clinicNameAr")}
              required
              defaultValue={current.nameAr}
            />
            <Field
              name="nameEn"
              label={t("clinicNameEn")}
              required
              defaultValue={current.nameEn}
            />
            <Field
              name="physicianNameAr"
              label={t("physicianNameAr")}
              defaultValue={current.physicianNameAr}
            />
            <Field
              name="physicianNameEn"
              label={t("physicianNameEn")}
              defaultValue={current.physicianNameEn}
            />
            <ClinicSpecialtyFields current={current} />
            <ClinicContactFields
              current={current}
              phones={phones}
              onPhonesChange={setPhones}
            />
            <Field
              name="email"
              label={lang === "ar" ? "البريد الإلكتروني" : "Email"}
              type="email"
              defaultValue={current.email}
            />
            <LogoPicker file={logoFile} current={logo} onChange={setLogoFile} />
            <div className="wide">
              <p>
                {lang === "ar"
                  ? "الخدمات المنشورة للعيادة"
                  : "Published clinic services"}
              </p>
              {services.map((service, i) => (
                <EditRow
                  key={i}
                  row={service}
                  fields={["nameAr", "nameEn"]}
                  labels={{
                    nameAr:
                      lang === "ar"
                        ? "اسم الخدمة بالعربية"
                        : "Service name in Arabic",
                    nameEn:
                      lang === "ar"
                        ? "اسم الخدمة بالإنجليزية"
                        : "Service name in English",
                  }}
                  onChange={(value) =>
                    setServices(
                      services.map((s, index) => (index === i ? value : s)),
                    )
                  }
                  onDelete={() =>
                    setServices(services.filter((_, index) => index !== i))
                  }
                />
              ))}
              <button
                type="button"
                onClick={() => setServices([...services, { enabled: true }])}
              >
                {t("new")}
              </button>
            </div>
          </>
        )}
        {key === "schedule" && (
          <>
            <WeeklyHoursEditor days={days} onChange={setDays} />
            <WeeklyVisitCapacityEditor
              days={days}
              visitTypes={scheduleTypes}
              capacities={capacities}
              onChange={setCapacities}
            />
            <PortalCapacityEditor
              draft={portalCapacity}
              visitTypes={scheduleTypes}
              onChange={setPortalCapacity}
            />
            <div className="wide">
              {scheduleTypes.map((type, i) => (
                <EditRow
                  key={i}
                  row={{
                    ...type,
                    price: type.price ?? Number(type.priceMinor) / 100,
                    urgentPrice:
                      type.urgentPrice ??
                      Number(type.urgentPriceMinor ?? type.priceMinor) / 100,
                  }}
                  fields={[
                    "nameAr",
                    "nameEn",
                    "durationMinutes",
                    "price",
                    "urgentPrice",
                  ]}
                  labels={{
                    nameAr:
                      lang === "ar"
                        ? "اسم نوع الزيارة بالعربية"
                        : "Visit type name in Arabic",
                    nameEn:
                      lang === "ar"
                        ? "اسم نوع الزيارة بالإنجليزية"
                        : "Visit type name in English",
                    durationMinutes:
                      lang === "ar"
                        ? "مدة الزيارة العادية والعاجلة (بالدقائق)"
                        : "Normal and urgent visit duration (minutes)",
                    price:
                      lang === "ar"
                        ? "أجر الزيارة (بالجنيه)"
                        : "Visit fee (EGP)",
                    urgentPrice:
                      lang === "ar"
                        ? "أجر الزيارة العاجلة (بالجنيه)"
                        : "Urgent visit fee (EGP)",
                  }}
                  onChange={(row) =>
                    setTypes(scheduleTypes.map((x, j) => (j === i ? row : x)))
                  }
                  onDelete={() =>
                    setTypes(scheduleTypes.filter((_, j) => j !== i))
                  }
                />
              ))}
              <button
                type="button"
                onClick={() =>
                  setTypes([
                    ...scheduleTypes,
                    { id: crypto.randomUUID(), enabled: true },
                  ])
                }
              >
                {t("new")} {t("visitType")}
              </button>
            </div>
          </>
        )}
        {key === "vitals" && (
          <div className="wide">
            {vitals.map((v, i) => (
              <EditRow
                key={i}
                row={v}
                fields={["key", "nameAr", "nameEn", "unit"]}
                labels={{
                  key: lang === "ar" ? "رمز القياس" : "Measurement key",
                  nameAr: lang === "ar" ? "الاسم بالعربية" : "Arabic name",
                  nameEn: lang === "ar" ? "الاسم بالإنجليزية" : "English name",
                  unit: lang === "ar" ? "الوحدة" : "Unit",
                }}
                onChange={(row) =>
                  setVitals(vitals.map((x, j) => (j === i ? row : x)))
                }
                onDelete={() => setVitals(vitals.filter((_, j) => j !== i))}
                requiredToggle
              />
            ))}
            <button
              type="button"
              onClick={() => setVitals([...vitals, { required: false }])}
            >
              {t("new")}
            </button>
          </div>
        )}
        {key === "paymentChannels" && (
          <div className="wide">
            {channels.map((c, i) => (
              <EditRow
                key={i}
                row={c}
                fields={[
                  "id",
                  "type",
                  "label",
                  "beneficiary",
                  "account",
                  "instructions",
                ]}
                labels={{
                  id: lang === "ar" ? "الرمز" : "ID",
                  type: lang === "ar" ? "النوع" : "Type",
                  label: t("name"),
                  beneficiary: lang === "ar" ? "المستفيد" : "Beneficiary",
                  account: lang === "ar" ? "الحساب" : "Account",
                  instructions: t("notes"),
                }}
                onChange={(row) =>
                  setChannels(channels.map((x, j) => (j === i ? row : x)))
                }
                onDelete={() => setChannels(channels.filter((_, j) => j !== i))}
              />
            ))}
            <button
              type="button"
              onClick={() => setChannels([...channels, { enabled: true }])}
            >
              {t("new")}
            </button>
          </div>
        )}
      </CommandForm>
    </Card>
  );
}
function EditRow({
  row,
  fields,
  labels,
  onChange,
  onDelete,
  requiredToggle = false,
}: {
  row: Row;
  fields: string[];
  labels: Row;
  onChange: (r: Row) => void;
  onDelete: () => void;
  requiredToggle?: boolean;
}) {
  const { lang } = useApp();
  return (
    <div className="edit-row">
      {fields.map((k) => (
        <label className="field" key={k}>
          <span>{labels[k] || k}</span>
          <input
            value={row[k] ?? ""}
            required={["id", "key", "nameAr", "nameEn"].includes(k)}
            type={
              [
                "price",
                "urgentPrice",
                "durationMinutes",
                "urgentDurationMinutes",
              ].includes(k)
                ? "number"
                : "text"
            }
            step="any"
            onChange={(e) => onChange({ ...row, [k]: e.target.value })}
          />
        </label>
      ))}
      <label className="check">
        <input
          type="checkbox"
          checked={requiredToggle ? !!row.required : row.enabled !== false}
          onChange={(e) =>
            onChange({
              ...row,
              [requiredToggle ? "required" : "enabled"]: e.target.checked,
            })
          }
        />
        {requiredToggle
          ? lang === "ar"
            ? "مطلوب"
            : "Required"
          : lang === "ar"
            ? "مفعل"
            : "Enabled"}
      </label>
      <button type="button" onClick={onDelete}>
        ×
      </button>
    </div>
  );
}
function Users() {
  const { t, lang, notify } = useApp();
  const r = useResource<Row[]>("/staff/users");
  const catalog = useResource<string[]>("/staff/permissions");
  const [selected, setSelected] = useState<Row | null>(null);
  const [temporary, setTemporary] = useState("");
  return (
    <>
      <Card title={lang === "ar" ? "الفريق" : "Team"}>
        <State resource={r}>
          <Rows
            rows={r.data || []}
            onSelect={setSelected}
            columns={[
              { key: "name", title: t("name") },
              { key: "username", title: t("username") },
              { key: "portal", title: lang === "ar" ? "البوابة" : "Portal" },
              {
                key: "active",
                title: t("status"),
                render: (r) => <Badge>{r.active ? "open" : "closed"}</Badge>,
              },
            ]}
          />
        </State>
        {selected && (
          <CommandForm
            key={selected.id}
            onSubmit={async (v, form) =>
              api("/staff/users/" + selected.id + "/access", "POST", {
                permissions: new FormData(form).getAll("permissions"),
                active: v.active === "true",
              })
            }
          >
            <Field
              name="active"
              label={t("status")}
              defaultValue={String(!!selected.active)}
              options={[
                { value: "true", label: lang === "ar" ? "نشط" : "Active" },
                { value: "false", label: lang === "ar" ? "موقوف" : "Inactive" },
              ]}
            />
            <div className="wide permission-grid">
              {(selected.portal === "staff" ? catalog.data || [] : []).map(
                (p) => (
                  <label className="check" key={p}>
                    <input
                      type="checkbox"
                      name="permissions"
                      value={p}
                      defaultChecked={list(
                        parse(selected.permissions),
                      ).includes(p as any)}
                    />
                    <bdi>{p}</bdi>
                  </label>
                ),
              )}
            </div>
          </CommandForm>
        )}
      </Card>
      <Card title={lang === "ar" ? "حساب جديد" : "New account"}>
        {selected && <CredentialReissue key={selected.id} user={selected} />}
        <CommandForm
          onSubmit={async (v, form) => {
            const data = await api("/staff/users", "POST", {
              portal: "staff",
              username: v.username,
              name: v.name,
              phone: v.phone,
              password: v.password || undefined,
              temporary: !v.password,
              permissions: new FormData(form).getAll("permissions"),
            });
            setTemporary(data.temporaryPassword || "");
            if (data.temporaryPassword)
              notify(
                lang === "ar"
                  ? "كلمة المرور المؤقتة تُعرض مرة واحدة"
                  : "Temporary password is shown once",
              );
          }}
        >
          <p className="wide callout">
            {lang === "ar"
              ? "حسابات الفريق هنا. تُنشأ حسابات أولياء الأمر من صفحة المرضى مع بيانات التحقق الفعلية."
              : "Create staff accounts here. Guardian accounts are created on the patients page with actual verification details."}
          </p>
          <Field name="name" label={t("name")} required />
          <Field name="username" label={t("username")} required />
          <Field name="phone" label={t("phone")} />
          <Field
            name="password"
            label={t("password")}
            type="password"
            help={
              lang === "ar"
                ? "اتركها فارغة لتوليد كلمة مؤقتة لمدة 24 ساعة"
                : "Leave empty for a temporary password valid for 24 hours"
            }
          />
          <div className="wide permission-grid">
            {(catalog.data || []).map((p) => (
              <label className="check" key={p}>
                <input type="checkbox" name="permissions" value={p} />
                <bdi>{p}</bdi>
              </label>
            ))}
          </div>
        </CommandForm>
        {temporary && (
          <div className="callout">
            <strong>
              {lang === "ar" ? "كلمة المرور المؤقتة" : "Temporary password"}:{" "}
              <bdi>{temporary}</bdi>
            </strong>
            <button onClick={() => setTemporary("")}>
              {lang === "ar" ? "إخفاء" : "Dismiss"}
            </button>
          </div>
        )}
      </Card>
    </>
  );
}
function Policies() {
  const { t, lang } = useApp();
  const r = useResource<Row[]>("/staff/policies");
  return (
    <>
      <Card title={t("policies")}>
        <State resource={r}>
          <Rows
            rows={r.data || []}
            columns={[
              { key: "title", title: t("title") },
              { key: "language", title: t("language") },
              { key: "version", title: t("version") },
              {
                key: "published",
                title: t("status"),
                render: (r) =>
                  r.published ? <Badge>published</Badge> : <Badge>draft</Badge>,
              },
            ]}
          />
        </State>
      </Card>
      <Card title={lang === "ar" ? "إصدار سياسة جديد" : "New policy version"}>
        <CommandForm
          onSubmit={(v) =>
            api("/staff/policies", "POST", {
              kind: v.kind,
              language: v.language,
              title: v.title,
              content: v.content,
              published: v.published === "true",
            })
          }
        >
          <Field
            name="kind"
            label={t("policy")}
            required
            options={["privacy", "terms", "refund"].map((x) => ({
              value: x,
              label: t(x),
            }))}
          />
          <Field
            name="language"
            label={t("language")}
            required
            options={[
              { value: "ar", label: "العربية" },
              { value: "en", label: "English" },
            ]}
          />
          <Field name="title" label={t("title")} required />
          <Field
            name="published"
            label={lang === "ar" ? "النشر" : "Publication"}
            required
            options={[
              { value: "false", label: t("draft") },
              {
                value: "true",
                label: lang === "ar" ? "نشر إصدار جديد" : "Publish new version",
              },
            ]}
          />
          <Field name="content" label={t("content")} type="textarea" required />
        </CommandForm>
      </Card>
    </>
  );
}
function Backups() {
  const { t, lang } = useApp();
  const r = useResource<Row[]>("/staff/backups");
  const health = useResource<Row>("/staff/health");
  const r2 = useResource<Row>("/staff/backups/r2");
  return (
    <>
      <Card title={lang === "ar" ? "حالة النسخ الاحتياطي" : "Backup status"}>
        <State resource={r}>
          <Rows
            rows={r.data || []}
            columns={[
              {
                key: "createdAt",
                title: t("date"),
                render: (r) => date(field(r, "createdAt"), lang),
              },
              {
                key: "status",
                title: t("status"),
                render: (r) => <Badge>{r.status}</Badge>,
              },
              { key: "detail", title: t("details") },
              { key: "hash", title: "SHA256" },
            ]}
          />
        </State>
        <Action path="/staff/backups">
          {lang === "ar" ? "إنشاء نسخة الآن" : "Create backup now"}
        </Action>
      </Card>
      <Card title="Cloudflare R2">
        <State resource={r2}>
          <p className="callout">
            {lang === "ar"
              ? "تُرفع النسخ المشفرة فقط إلى الحساب المهيأ. المفاتيح لا تُعاد إلى المتصفح بعد الحفظ."
              : "Only encrypted backups are uploaded to the configured account. Keys are never returned to the browser after saving."}
          </p>
          <p>
            <Badge>{r2.data?.enabled ? "open" : "closed"}</Badge> ·{" "}
            {lang === "ar" ? "بيانات الاعتماد مهيأة" : "Credentials configured"}
            :{" "}
            {r2.data?.credentialsConfigured
              ? lang === "ar"
                ? "نعم"
                : "Yes"
              : lang === "ar"
                ? "لا"
                : "No"}
          </p>
          <CommandForm
            onSubmit={(v) =>
              api("/staff/backups/r2", "POST", {
                enabled: v.enabled === "true",
                endpoint: v.endpoint,
                bucket: v.bucket,
                accessKey: v.accessKey,
                secretKey: v.secretKey,
                version: r2.data?.version,
                reason: v.reason,
              })
            }
          >
            <Field
              name="enabled"
              label={t("status")}
              defaultValue={String(!!r2.data?.enabled)}
              required
              options={[
                { value: "false", label: lang === "ar" ? "معطل" : "Disabled" },
                { value: "true", label: lang === "ar" ? "مفعل" : "Enabled" },
              ]}
            />
            <Field
              name="endpoint"
              label="Endpoint"
              type="url"
              defaultValue={r2.data?.endpoint}
            />
            <Field
              name="bucket"
              label="Bucket"
              defaultValue={r2.data?.bucket}
            />
            <Field
              name="accessKey"
              label="Access key"
              type="password"
              help={
                lang === "ar"
                  ? "فارغ للاحتفاظ بالمفتاح الحالي"
                  : "Leave blank to retain the existing key"
              }
            />
            <Field name="secretKey" label="Secret key" type="password" />
            <Field name="reason" label={t("reason")} required />
          </CommandForm>
          {r2.data?.enabled && r2.data?.credentialsConfigured && (
            <Action path="/staff/backups/r2/upload">
              {lang === "ar"
                ? "رفع نسخة مشفرة فعلية الآن"
                : "Upload an actual encrypted backup now"}
            </Action>
          )}
        </State>
      </Card>
      <Card
        title={
          lang === "ar" ? "حزمة استرداد مشفرة" : "Encrypted recovery package"
        }
      >
        <p className="callout">
          {lang === "ar"
            ? "احتفظ بالحزمة وكلمة مرورها خارج جهاز العيادة في مكان آمن. مسارات التخزين وصلاحيات الخدمة تُضبط في التثبيت المحلي."
            : "Keep the package and its passphrase securely outside the clinic computer. Storage paths and service permissions are configured during local installation."}
        </p>
        <CommandForm
          submitLabel={
            lang === "ar" ? "تنزيل حزمة الاسترداد" : "Download recovery package"
          }
          onSubmit={(v) =>
            downloadCommand(
              "/staff/backups/recovery",
              { passphrase: v.passphrase },
              "PraxisRX-recovery.enc",
            )
          }
        >
          <Field
            name="passphrase"
            label={
              lang === "ar"
                ? "كلمة مرور الحزمة (12 حرفاً على الأقل)"
                : "Package passphrase (at least 16 characters)"
            }
            type="password"
            required
          />
        </CommandForm>
        <CommandForm
          submitLabel={
            lang === "ar" ? "تنزيل النسخ المشفرة" : "Download encrypted backups"
          }
          onSubmit={() =>
            downloadCommand(
              "/staff/backups/export",
              {},
              "PraxisRX-encrypted-backups.zip",
            )
          }
        >
          <p className="muted wide">
            {lang === "ar"
              ? "نسخ قواعد البيانات والملفات المشفرة الفعلية."
              : "Actual encrypted database and file backups."}
          </p>
        </CommandForm>
      </Card>
      <Card
        title={
          lang === "ar" ? "حالة النظام والتخزين" : "System and storage health"
        }
      >
        <State resource={health}>
          {health.data && (
            <dl>
              {Object.entries(health.data).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>
                    {typeof v === "object" ? JSON.stringify(v) : String(v)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </State>
        <p className="muted">
          {lang === "ar"
            ? "النسخ السحابي معطل افتراضياً حتى تهيئة حساب ومفاتيح فعلية."
            : "Cloud backup is disabled by default until an actual account and keys are configured."}
        </p>
      </Card>
    </>
  );
}
const emptyLayout = () => ({
  widthMm: 148,
  heightMm: 210,
  orientation: "portrait",
  margins: { top: 8, right: 8, bottom: 8, left: 8 },
  fields: [] as Row[],
});
function PrintLayouts() {
  const { t, lang, notify, changed, online } = useApp();
  const r = useResource<Row[]>("/staff/print-templates");
  const [selected, setSelected] = useState<Row | null>(null);
  const [body, setBody] = useState<Row>(emptyLayout());
  const editable = (layout: Row) =>
    JSON.stringify({
      widthMm: layout.widthMm,
      heightMm: layout.heightMm,
      orientation: layout.orientation,
      margins: layout.margins,
      fields: layout.fields,
    });
  const dirty = selected
    ? editable(body) !== editable(parse(selected.body))
    : true;
  const [image, setImage] = useState("");
  const [busy, setBusy] = useState(false);
  const [previewValues, setPreviewValues] = useState<Row>({});
  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image);
    },
    [image],
  );
  async function render() {
    if (!selected) return;
    setBusy(true);
    try {
      setImage(
        await preview("/staff/print-templates/" + selected.id + "/preview", {
          body,
          values: previewValues,
          format: "svg",
        }),
      );
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Card title={lang === "ar" ? "قوالب الطباعة" : "Print layouts"}>
        <State resource={r}>
          <Rows
            rows={r.data || []}
            onSelect={(row) => {
              setSelected(row);
              setBody(parse(row.body));
              setImage("");
            }}
            columns={[
              { key: "name", title: t("name") },
              {
                key: "status",
                title: t("status"),
                render: (r) => <Badge>{r.status}</Badge>,
              },
              { key: "version", title: t("version") },
              {
                key: "testedAt",
                title: lang === "ar" ? "اختبار الطباعة" : "Physical test",
                render: (r) => date(field(r, "testedAt"), lang),
              },
            ]}
          />
        </State>
        <button
          onClick={() => {
            setSelected(null);
            setBody(emptyLayout());
            setImage("");
          }}
        >
          {t("new")}
        </button>
      </Card>
      <div className="print-layout">
        <Card title={selected?.name || t("new")}>
          <CommandForm
            reset={false}
            onSubmit={async (v) => {
              const result = await api(
                selected
                  ? "/staff/print-templates/" + selected.id + "/draft"
                  : "/staff/print-templates",
                "POST",
                selected
                  ? { name: v.name, version: selected.version, body }
                  : { name: v.name, body },
              );
              setSelected(result);
              setBody(result.body);
              setImage("");
              changed();
            }}
          >
            <Field
              name="name"
              label={t("name")}
              required
              defaultValue={selected?.name}
            />
            <div className="wide edit-row">
              {["widthMm", "heightMm"].map((key) => (
                <label className="field" key={key}>
                  <span>
                    {key === "widthMm"
                      ? lang === "ar"
                        ? "عرض الورق مم"
                        : "Paper width mm"
                      : lang === "ar"
                        ? "ارتفاع الورق مم"
                        : "Paper height mm"}
                  </span>
                  <input
                    type="number"
                    min={50}
                    max={500}
                    step="any"
                    value={body[key]}
                    onChange={(e) =>
                      setBody({ ...body, [key]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
              <label className="field">
                <span>
                  {lang === "ar" ? "اتجاه الورق" : "Paper orientation"}
                </span>
                <select
                  value={body.orientation}
                  onChange={(e) => {
                    const orientation = e.target.value;
                    const swap =
                      orientation === "landscape"
                        ? body.widthMm < body.heightMm
                        : body.widthMm > body.heightMm;
                    setBody({
                      ...body,
                      orientation,
                      ...(swap
                        ? { widthMm: body.heightMm, heightMm: body.widthMm }
                        : {}),
                    });
                  }}
                >
                  <option value="portrait">
                    {lang === "ar" ? "رأسي" : "Portrait"}
                  </option>
                  <option value="landscape">
                    {lang === "ar" ? "أفقي" : "Landscape"}
                  </option>
                </select>
              </label>
            </div>
            <div className="wide edit-row">
              {["top", "right", "bottom", "left"].map((k) => (
                <label key={k} className="field">
                  <span>
                    {lang === "ar" ? "هامش" : "Margin"} {k} mm
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={body.margins[k]}
                    onChange={(e) =>
                      setBody({
                        ...body,
                        margins: {
                          ...body.margins,
                          [k]: Number(e.target.value),
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <div className="wide">
              {list(body.fields).map((f, i) => (
                <div className="print-field" key={i}>
                  <div className="edit-row">
                    {[
                      "id",
                      "key",
                      "text",
                      "x",
                      "y",
                      "width",
                      "height",
                      "fontSize",
                    ].map((k) => (
                      <label className="field" key={k}>
                        <span>
                          {k}
                          {["x", "y", "width", "height"].includes(k)
                            ? " mm"
                            : ""}
                        </span>
                        <input
                          value={f[k] ?? ""}
                          type={
                            ["x", "y", "width", "height", "fontSize"].includes(
                              k,
                            )
                              ? "number"
                              : "text"
                          }
                          onChange={(e) =>
                            setBody({
                              ...body,
                              fields: body.fields.map((x: Row, j: number) =>
                                i === j
                                  ? {
                                      ...x,
                                      [k]: [
                                        "x",
                                        "y",
                                        "width",
                                        "height",
                                        "fontSize",
                                      ].includes(k)
                                        ? Number(e.target.value)
                                        : e.target.value,
                                    }
                                  : x,
                              ),
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <div className="edit-row">
                    {["font", "alignment"].map((k) => (
                      <label className="field" key={k}>
                        <span>{k}</span>
                        <select
                          value={f[k]}
                          onChange={(e) =>
                            setBody({
                              ...body,
                              fields: body.fields.map((x: Row, j: number) =>
                                i === j ? { ...x, [k]: e.target.value } : x,
                              ),
                            })
                          }
                        >
                          {(k === "font"
                            ? ["Amiri", "NotoSans"]
                            : ["left", "right", "center"]
                          ).map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                    {["rtl", "visible"].map((k) => (
                      <label className="check" key={k}>
                        <input
                          type="checkbox"
                          checked={f[k]}
                          onChange={(e) =>
                            setBody({
                              ...body,
                              fields: body.fields.map((x: Row, j: number) =>
                                i === j ? { ...x, [k]: e.target.checked } : x,
                              ),
                            })
                          }
                        />
                        {k}
                      </label>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setBody({
                          ...body,
                          fields: body.fields.filter(
                            (_: Row, j: number) => i !== j,
                          ),
                        })
                      }
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setBody({
                    ...body,
                    fields: [
                      ...body.fields,
                      {
                        id: crypto.randomUUID(),
                        key: "instructions",
                        text: "",
                        x: 8,
                        y: 8,
                        width: 100,
                        height: 20,
                        font: "Amiri",
                        fontSize: 12,
                        alignment: "right",
                        rtl: true,
                        visible: true,
                      },
                    ],
                  })
                }
              >
                {t("new")} {lang === "ar" ? "حقل" : "field"}
              </button>
            </div>
          </CommandForm>
          {selected && dirty && (
            <p className="callout">
              {lang === "ar"
                ? "احفظ التعديلات كإصدار جديد قبل اختبار الطباعة والنشر."
                : "Save changes as a new version before physical testing and publication."}
            </p>
          )}
          {selected && selected.status === "draft" && !dirty && (
            <>
              <details>
                <summary>
                  {lang === "ar"
                    ? "توثيق اختبار طباعة فعلي"
                    : "Record physical print test"}
                </summary>
                <CommandForm
                  onSubmit={async (v, form) => {
                    if (!new FormData(form).has("printed"))
                      throw new Error(
                        lang === "ar"
                          ? "أكّد تنفيذ الطباعة الفعلية"
                          : "Confirm actual physical print",
                      );
                    const result = await api(
                      "/staff/print-templates/" + selected.id + "/test",
                      "POST",
                      {
                        version: selected.version,
                        printed: true,
                        reason: v.reason,
                      },
                    );
                    setSelected(result);
                  }}
                >
                  <label className="check wide">
                    <input type="checkbox" name="printed" required />
                    {lang === "ar"
                      ? "طبعت هذا الإصدار وراجعت المحاذاة وحجم الخط والهوامش"
                      : "I physically printed this version and checked alignment, font size and margins"}
                  </label>
                  <Field name="reason" label={t("notes")} required />
                </CommandForm>
              </details>
              {field(selected, "testedAt") && (
                <Action
                  path={"/staff/print-templates/" + selected.id + "/publish"}
                  body={{ version: selected.version }}
                  onDone={setSelected}
                >
                  {lang === "ar"
                    ? "نشر الإصدار المختبر"
                    : "Publish tested version"}
                </Action>
              )}
            </>
          )}
        </Card>
        <Card
          title={
            lang === "ar"
              ? "معاينة فعلية من محرّك الطباعة"
              : "Preview from the print engine"
          }
        >
          <p className="muted">
            {lang === "ar"
              ? "أدخل نصاً للمعاينة. راجع طول النص الحقيقي قبل الاختبار على الورق."
              : "Enter preview text. Check actual text length before physical testing."}
          </p>
          {[
            "clinicNameAr",
            "clinicNameEn",
            "specialtyAr",
            "specialtyEn",
            "address",
            "phone",
            "phones",
            "patientName",
            "dob",
            "recordDate",
            "physician",
            "medicines",
            "tests",
            "instructions",
            "diagnosis",
          ].map((k) => (
            <label className="field" key={k}>
              <span>
                {(
                  {
                    specialtyAr:
                      lang === "ar"
                        ? "التخصص والمؤهلات بالعربية"
                        : "Specialty and qualifications in Arabic",
                    specialtyEn:
                      lang === "ar"
                        ? "التخصص والمؤهلات بالإنجليزية"
                        : "Specialty and qualifications in English",
                    address: lang === "ar" ? "عنوان العيادة" : "Clinic address",
                    phone:
                      lang === "ar"
                        ? "رقم الاتصال الأول للعيادة"
                        : "First clinic contact number",
                    phones:
                      lang === "ar"
                        ? "كل أرقام اتصال العيادة"
                        : "All clinic contact numbers",
                  } as Row
                )[k] || t(k)}
              </span>
              <textarea
                value={previewValues[k] || ""}
                onChange={(e) =>
                  setPreviewValues({ ...previewValues, [k]: e.target.value })
                }
              />
              {[
                "clinicNameAr",
                "clinicNameEn",
                "specialtyAr",
                "specialtyEn",
                "address",
                "phone",
                "phones",
              ].includes(k) && (
                <small>
                  {lang === "ar"
                    ? "اختياري: تستخدم المعاينة بيانات العيادة المحفوظة ما لم تدخل نصاً بديلاً."
                    : "Optional: the preview uses saved clinic details unless you enter different text."}
                </small>
              )}
            </label>
          ))}
          <button
            className="primary"
            disabled={!selected || !online || busy}
            onClick={render}
          >
            {lang === "ar" ? "إنشاء المعاينة" : "Generate preview"}
          </button>
          {image ? (
            <img
              className="print-preview"
              src={image}
              alt={
                lang === "ar" ? "معاينة قالب الطباعة" : "Print layout preview"
              }
            />
          ) : (
            <Empty />
          )}
        </Card>
      </div>
    </>
  );
}
function GrowthPacks() {
  const { t, lang } = useApp();
  const r = useResource<Row[]>("/staff/growth-packs");
  return (
    <>
      <Card
        title={
          lang === "ar" ? "مراجع النمو المعتمدة" : "Growth reference packs"
        }
      >
        <p className="callout">
          {lang === "ar"
            ? "لا تتوفر نتائج النمو دون مرجع موثق ومتحقق. رفع الملف لا يعتمد المرجع ولا يفعله."
            : "Growth results require a sourced, verified reference. Upload does not validate or activate a pack."}
        </p>
        <State resource={r}>
          <Rows
            rows={r.data || []}
            columns={[
              { key: "name", title: t("name") },
              {
                key: "reference",
                title: lang === "ar" ? "المرجع" : "Reference",
              },
              { key: "version", title: t("version") },
              {
                key: "validatedAt",
                title: lang === "ar" ? "التحقق" : "Validation",
                render: (r) => date(field(r, "validatedAt"), lang),
              },
              {
                key: "active",
                title: t("status"),
                render: (r) => <Badge>{r.active ? "open" : "closed"}</Badge>,
              },
              {
                key: "actions",
                title: t("actions"),
                render: (r) => (
                  <div className="row-actions">
                    {!field(r, "validatedAt") ? (
                      <Action
                        path={"/staff/growth-packs/" + r.id + "/validate"}
                        body={{ checksum: r.checksum }}
                      >
                        {lang === "ar"
                          ? "اعتماد بعد مراجعة القيم المرجعية"
                          : "Approve after fixture review"}
                      </Action>
                    ) : (
                      !r.active && (
                        <Action
                          path={"/staff/growth-packs/" + r.id + "/activate"}
                          body={{ checksum: r.checksum }}
                        >
                          {lang === "ar" ? "تفعيل" : "Activate"}
                        </Action>
                      )
                    )}
                  </div>
                ),
              },
            ]}
          />
        </State>
      </Card>
      <Card
        title={
          lang === "ar"
            ? "رفع مرجع رسمي مع حالات التحقق"
            : "Upload sourced reference with independent fixtures"
        }
      >
        <CommandForm
          onSubmit={async (_v, form) => {
            const file = (form.elements.namedItem("file") as HTMLInputElement)
              .files?.[0];
            if (!file) throw new Error("Select a reference file");
            const body = JSON.parse(await file.text());
            return api("/staff/growth-packs", "POST", body);
          }}
        >
          <Field
            name="file"
            label={
              lang === "ar"
                ? "ملف JSON موثق (بيانات LMS وقيم التحقق المستقلة)"
                : "Sourced JSON file (LMS tables and independent expected values)"
            }
            type="file"
            required
          />
        </CommandForm>
      </Card>
    </>
  );
}
