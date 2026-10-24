import { hasOperation, resourceAccess } from "./permissions";
import {
  useApplicationOperation,
  ApplicationMutationBoundary,
} from "./application-access";
import { useEffect, useState, type ReactNode } from "react";
import { DataLockControl, useDataLock } from "./data-lock";
import { FormActionControlsProvider } from "./form-action-controls";
import { FormRecordStateProvider } from "./form-record-state";
import { hasSavedSetting } from "./saved-setting";
import { AccountAccess } from "./account-access";
import { VitalsSettings } from "./vitals-settings";
import { GrowthStandardsSettings } from "./growth-standards-settings";
import { ClinicWorkdaySettings } from "./clinic-workday-settings";
import { ClinicHolidaySettings } from "./clinic-holiday-settings";
import { NotificationSettings } from "./notification-settings";
import { ExaminationSettings } from "./examination-settings";
import { VaccinationSettings } from "./vaccination-settings";
import { RegistrationSourcesSettings } from "./registration-sources-settings";
import { MedicationSettings } from "./medication-settings";
import { PrintLayouts } from "./print-template-settings";
import {
  administrationApplication,
  administrationApplicationAllowed,
} from "./administration-model";
import { MasterDataSettings } from "./clinical-master";
import { LogoPicker, uploadClinicLogo } from "./branding";
import { ClinicEmailFields } from "./clinic-email-fields";
import { clinicEmails, clinicEmailValue } from "./clinic-email";
import {
  ClinicContactFields,
  ClinicSloganFields,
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
import { api, downloadCommand, field, list, parse, type Row } from "./api";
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
const applicationSettings: Record<string, string> = {
  clinic: "clinic",
  hours: "schedule",
  "visit-types": "schedule",
  "registration-sources": "registrationSources",
  "daily-capacity": "schedule",
  "portal-capacity": "schedule",
  team: "users",
  administrators: "users",
  security: "workflow",
  vitals: "vitals",
  "growth-standards": "growthStandards",
  medications: "clinicalMasterData",
  diagnoses: "clinicalMasterData",
  examination: "clinicalMasterData",
  "medical-history": "clinicalMasterData",
  vaccinations: "clinicalMasterData",
  allergens: "clinicalMasterData",
  investigations: "clinicalMasterData",
  policies: "policies",
  notifications: "notifications",
  "payment-channels": "paymentChannels",
  "refund-policy": "workflow",
  "expiry-alerts": "stock",
  "print-templates": "printing",
  "backups-local": "backup",
  "backups-cloud": "backup",
  "recovery-package": "backup",
  "backup-export": "backup",
  "system-health": "backup",
};
const settingPermissions: Record<string, string> = {
  users: "users.manage",
  printing: "printing.manage",
  backup: "backup.manage",
};
const clinicSectionFields: Record<string, string[]> = {
  identity: [
    "nameAr",
    "nameEn",
    "specialtyAr",
    "specialtyEn",
    "sloganAr",
    "sloganEn",
    "logo",
  ],
  contact: [
    "address",
    "addressEn",
    "phone",
    "phones",
    "mapsUrl",
    "email",
    "emails",
  ],
  services: ["services"],
};
export function Settings({
  initialSection,
  applicationId,
  applicationSection,
}: {
  initialSection?: string;
  applicationId?: string;
  applicationSection?: string;
} = {}) {
  const { t, lang, actor } = useApp();
  const allowed = (permission: string) => resourceAccess(actor, permission);
  const choices = [
    "clinic",
    "schedule",
    "registrationSources",
    "vitals",
    "growthStandards",
    "clinicalMasterData",
    "stock",
    "paymentChannels",
    "users",
    "policies",
    "workflow",
    "printing",
    "backup",
  ].filter((key) => allowed(settingPermissions[key] || "settings.manage"));
  const [tab, setTab] = useState(
    choices.includes(initialSection || "")
      ? initialSection!
      : choices[0] || "clinic",
  );
  useEffect(() => {
    if (initialSection && choices.includes(initialSection))
      setTab(initialSection);
  }, [initialSection, choices.join("|")]);
  useEffect(() => {
    if (!choices.includes(tab)) setTab(choices[0] || "clinic");
  }, [choices.join("|"), tab]);
  const selectedTab = applicationId ? applicationSettings[applicationId] : tab;
  const applicationPermissions =
    applicationId === "system-health"
      ? ["settings.manage"]
      : [settingPermissions[selectedTab] || "settings.manage"];
  const canUseApplication =
    !applicationId ||
    (applicationId === "notifications"
      ? administrationApplicationAllowed(
          actor,
          administrationApplication("notifications")!,
        )
      : !!selectedTab && applicationPermissions.every(allowed));
  const needsSettingData =
    !applicationId ||
    [
      "clinic",
      "schedule",
      "registrationSources",
      "vitals",
      "growthStandards",
      "clinicalMasterData",
      "stock",
      "paymentChannels",
      "workflow",
    ].includes(selectedTab);
  const r = useResource<Row>(
    canUseApplication && allowed("settings.manage") && needsSettingData
      ? "/staff/settings"
      : null,
  );
  if (!canUseApplication) return <Empty />;
  if (applicationId === "notifications") return <NotificationSettings />;
  return (
    <>
      {!applicationId && (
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
                    registrationSources:
                      lang === "ar"
                        ? "مصادر التسجيل والحجز"
                        : "Registration & booking sources",
                    vitals: lang === "ar" ? "القياسات" : "Vitals",
                    growthStandards:
                      lang === "ar"
                        ? "مراجع ومعايير النمو"
                        : "Growth references & standards",
                    clinicalMasterData:
                      lang === "ar" ? "القوائم السريرية" : "Clinical catalogs",
                    stock:
                      lang === "ar" ? "إعدادات المخزون" : "Inventory settings",
                    paymentChannels:
                      lang === "ar" ? "قنوات الدفع" : "Payment channels",
                    users:
                      lang === "ar" ? "الفريق والصلاحيات" : "Users & access",
                    policies: t("policies"),
                    workflow:
                      lang === "ar"
                        ? "سير العمل والأمان"
                        : "Workflow & security",
                    printing: lang === "ar" ? "قوالب الطباعة" : "Print layouts",
                    backup: lang === "ar" ? "النسخ الاحتياطية" : "Backups",
                  } as Row
                )[k]
              }
            </button>
          ))}
        </nav>
      )}
      <SavedSettingBoundary
        values={r.data}
        applicationId={applicationId}
        applicationSection={applicationSection}
        settingKey={
          selectedTab === "workflow"
            ? applicationId === "security"
              ? "security"
              : applicationId === "refund-policy"
                ? "refundPolicy"
                : ""
            : selectedTab
        }
      >
        {selectedTab === "users" ? (
          <AccountAccess
            key={(applicationId || "users") + (applicationSection || "")}
            accountGroup={
              applicationId === "team"
                ? "team"
                : applicationId === "administrators"
                  ? "administrators"
                  : undefined
            }
            view={
              applicationId
                ? applicationSection === "new"
                  ? "new"
                  : "accounts"
                : undefined
            }
          />
        ) : selectedTab === "policies" ? (
          <Policies
            view={
              applicationId
                ? applicationSection === "new"
                  ? "new"
                  : "versions"
                : undefined
            }
          />
        ) : selectedTab === "printing" ? (
          <PrintLayouts />
        ) : selectedTab === "clinicalMasterData" ? (
          <State resource={r}>
            {r.data &&
              (applicationId === "medications" ? (
                <MedicationSettings
                  key={
                    "medications:" + (r.data._versions?.clinicalMasterData ?? 0)
                  }
                  values={r.data}
                />
              ) : applicationId === "vaccinations" ? (
                <VaccinationSettings values={r.data} />
              ) : ["examination", "medical-history"].includes(
                  applicationId || "",
                ) ? (
                <ExaminationSettings
                  key={
                    (applicationId || "examination") +
                    ":" +
                    (r.data._versions?.clinicalMasterData ?? 0)
                  }
                  values={r.data}
                  medicalHistory={applicationId === "medical-history"}
                />
              ) : (
                <MasterDataSettings
                  key={
                    (applicationId || "catalogs") +
                    (r.data._versions?.clinicalMasterData ?? 0)
                  }
                  values={r.data}
                  initialCategory={applicationId}
                  isolated={!!applicationId}
                />
              ))}
          </State>
        ) : selectedTab === "registrationSources" ? (
          r.data ? (
            <RegistrationSourcesSettings
              values={r.data}
              refreshing={r.fetching}
              readError={r.error}
              reload={r.reload}
            />
          ) : (
            <State resource={r}>
              <Empty />
            </State>
          )
        ) : selectedTab === "growthStandards" ? (
          r.data ? (
            <GrowthStandardsSettings
              key={actor?.id}
              values={r.data}
              refreshing={r.fetching}
              readError={r.error}
              reload={r.reload}
            />
          ) : (
            <State resource={r}>
              <Empty />
            </State>
          )
        ) : selectedTab === "schedule" &&
          applicationId === "hours" &&
          applicationSection === "holidays" ? (
          r.data ? (
            <ClinicHolidaySettings
              key={actor?.id}
              values={r.data}
              refreshing={r.fetching}
              readError={r.error}
              reload={r.reload}
            />
          ) : (
            <State resource={r}>
              <Empty />
            </State>
          )
        ) : selectedTab === "schedule" &&
          applicationId === "hours" &&
          applicationSection === "workday" ? (
          r.data ? (
            <ClinicWorkdaySettings
              key={r.data._versions?.schedule ?? 0}
              values={r.data}
              refreshing={r.fetching}
              readError={r.error}
              reload={r.reload}
            />
          ) : (
            <State resource={r}>
              <Empty />
            </State>
          )
        ) : selectedTab === "backup" ? (
          <Backups view={applicationId} />
        ) : (
          <State resource={r}>
            {r.data && (
              <SettingEditor
                key={
                  selectedTab +
                  (applicationId || "") +
                  (applicationSection || "") +
                  JSON.stringify(r.data._versions)
                }
                settingKey={selectedTab}
                values={r.data}
                applicationId={applicationId}
                applicationSection={applicationSection}
              />
            )}
          </State>
        )}
      </SavedSettingBoundary>
    </>
  );
}
function SavedSettingBoundary({
  values,
  applicationId,
  applicationSection,
  settingKey,
  children,
}: {
  values: Row | null;
  applicationId?: string;
  applicationSection?: string;
  settingKey: string;
  children: ReactNode;
}) {
  const { lang } = useApp();
  const saved = hasSavedSetting(
    values,
    settingKey,
    applicationId,
    applicationSection,
  );
  const [resetKey, setResetKey] = useState(0);
  const standalone = [
    "users",
    "printing",
    "backup",
    "notifications",
    "policies",
  ].includes(settingKey);
  const storedDocument =
    !!applicationId &&
    !standalone &&
    (values?._versions?.[settingKey] || 0) > 0;
  const lock = useDataLock(
    storedDocument
      ? {
          applicationId: applicationId!,
          resourceType: "setting",
          resourceId: settingKey,
        }
      : null,
  );
  if (standalone) return <>{children}</>;
  return (
    <div className="saved-setting-boundary">
      <FormRecordStateProvider
        value={{
          saved,
          closed: !!lock.state?.closed,
          cancel: () => setResetKey((value) => value + 1),
        }}
      >
        <FormActionControlsProvider
          value={
            (saved || lock.state?.closed) && (
              <DataLockControl
                lock={lock}
                scopeLabel={
                  applicationId === "medications"
                    ? lang === "ar"
                      ? "كل إعدادات الأدوية"
                      : "all medication settings"
                    : undefined
                }
              />
            )
          }
        >
          <ApplicationMutationBoundary writable={lock.writable}>
            <fieldset
              className="saved-setting-fields"
              key={`${applicationId}:${applicationSection}:${resetKey}`}
            >
              {children}
            </fieldset>
          </ApplicationMutationBoundary>
        </FormActionControlsProvider>
      </FormRecordStateProvider>
    </div>
  );
}
function SettingEditor({
  settingKey: key,
  values,
  applicationId,
  applicationSection,
}: {
  settingKey: string;
  values: Row;
  applicationId?: string;
  applicationSection?: string;
}) {
  const { t, lang, navigate, actor } = useApp();
  const canAdd = useApplicationOperation("settings.create"),
    canEdit = useApplicationOperation("settings.manage"),
    canDelete = useApplicationOperation("settings.delete");
  const current = values[key] || {};
  const clinicSection =
    applicationId === "clinic" ? applicationSection || "identity" : undefined;
  const showIdentity = !clinicSection || clinicSection === "identity";
  const showServices = !clinicSection || clinicSection === "services";
  const showContact = !clinicSection || clinicSection === "contact";
  const application = applicationId
    ? administrationApplication(applicationId)
    : undefined;
  const section = application?.sections.find(
    (item) => item.id === (applicationSection || clinicSection),
  );
  const title =
    section?.title[lang === "ar" ? 0 : 1] ||
    application?.title[lang === "ar" ? 0 : 1] ||
    (key === "schedule" ? t("appointments") : t(key));
  const [logo, setLogo] = useState(current.logo || "");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [scheduleTypes, setTypes] = useState<Row[]>(list(current.visitTypes));
  const [channels, setChannels] = useState<Row[]>(list(values.paymentChannels));
  const [services, setServices] = useState<Row[]>(list(current.services));
  const [days, setDays] = useState(() => workingDays(current));
  const [capacities, setCapacities] = useState(() =>
    visitCapacityDrafts(current),
  );
  const [phones, setPhones] = useState(() => clinicPhones(current));
  const [emails, setEmails] = useState(() =>
    clinicEmails(current).length ? clinicEmails(current) : [""],
  );
  const [portalCapacity, setPortalCapacity] = useState(() =>
    portalCapacityDrafts(current),
  );
  const update = (name: string, value: any) =>
    api("/staff/settings/" + name, "PUT", {
      version: values._versions?.[name] ?? 0,
      value,
      ...(name === "clinic" && clinicSection ? { section: clinicSection } : {}),
    });
  if (key === "vitals")
    return (
      <VitalsSettings
        canAdd={canAdd}
        canEdit={canEdit}
        canDelete={canDelete}
        value={current}
        version={values._versions?.vitals ?? 0}
        onSave={(value) => update("vitals", value)}
      />
    );
  if (key === "workflow")
    return (
      <>
        {(!applicationId || applicationId === "refund-policy") && (
          <Card
            title={
              applicationId
                ? lang === "ar"
                  ? "قواعد اعتماد الاسترداد"
                  : "Refund approval policy"
                : lang === "ar"
                  ? "سير العمل"
                  : "Workflow"
            }
          >
            <CommandForm
              editFirst={canEdit}
              editKey={"refundPolicy:" + (values._versions?.refundPolicy ?? 0)}
              disabled={
                !!actor?.applicationLevels &&
                !canEdit &&
                (values._versions?.refundPolicy || 0) > 0
              }
              reset={false}
              onSubmit={async (v) => {
                await update("refundPolicy", {
                  ...values.refundPolicy,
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
                  {
                    value: "true",
                    label: lang === "ar" ? "مطلوب" : "Required",
                  },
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
        )}
        {(!applicationId || applicationId === "security") && (
          <Card title={lang === "ar" ? "أمان الجلسات" : "Session security"}>
            <CommandForm
              editFirst={canEdit}
              editKey={"security:" + (values._versions?.security ?? 0)}
              disabled={
                !!actor?.applicationLevels &&
                !canEdit &&
                (values._versions?.security || 0) > 0
              }
              reset={false}
              onSubmit={(v) =>
                update("security", {
                  ...values.security,
                  sessionMinutes: Number(v.sessionMinutes),
                  guardianSessionMinutes: Number(v.guardianSessionMinutes),
                  guardianPortalEnabled: v.guardianPortalEnabled === "true",
                  remoteStaffEnabled: v.remoteStaffEnabled === "true",
                  remoteGuardianEnabled: v.remoteGuardianEnabled === "true",
                })
              }
            >
              <Field
                name="guardianPortalEnabled"
                label={
                  lang === "ar"
                    ? "تشغيل بوابة ولي الأمر"
                    : "Enable guardian portal"
                }
                defaultValue={String(
                  values.security?.guardianPortalEnabled === true,
                )}
                options={[
                  {
                    value: "false",
                    label: lang === "ar" ? "غير مفعّلة" : "Disabled",
                  },
                  {
                    value: "true",
                    label: lang === "ar" ? "مفعّلة" : "Enabled",
                  },
                ]}
              />
              <p className="muted">
                {lang === "ar"
                  ? "إيقاف البوابة يمنع دخول أولياء الأمور واستخدامها، مع الاحتفاظ بالحسابات والبيانات. الوصول من خارج الشبكة يحتاج أيضًا إلى تفعيل إعداد الوصول الخارجي."
                  : "Disabling the portal blocks guardian access while retaining accounts and data. Access outside the local network also requires the remote access setting."}
              </p>
              <Field
                name="sessionMinutes"
                label={
                  lang === "ar"
                    ? "جلسة الفريق بالدقائق"
                    : "Staff session minutes"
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
                  {
                    value: "false",
                    label: lang === "ar" ? "معطلة" : "Disabled",
                  },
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
                  {
                    value: "false",
                    label: lang === "ar" ? "معطلة" : "Disabled",
                  },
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
        )}
      </>
    );
  return (
    <Card title={title}>
      <CommandForm
        disabled={
          !!actor?.applicationLevels &&
          !canEdit &&
          (values._versions?.[key] || 0) > 0 &&
          !["visit-types", "payment-channels"].includes(applicationId || "") &&
          clinicSection !== "services"
        }
        editFirst={
          canEdit &&
          (!!values._versions?.[key] || Object.keys(current).length > 0)
        }
        editKey={
          key +
          ":" +
          (clinicSection || "") +
          ":" +
          (values._versions?.[key] ?? 0)
        }
        reset={false}
        onSubmit={async (v) => {
          let value: Row | Row[] = {};
          if (key === "clinic") {
            value = { ...current, ...v };
            if (showContact) {
              const contact = clinicContactValue(
                phones,
                v.mapsUrl,
                lang,
                current,
              );
              value = {
                ...value,
                ...contact,
                ...clinicEmailValue(emails, lang, current),
                ...(clinicSection === "contact"
                  ? { mapsUrl: contact.mapsUrl || "" }
                  : {}),
              };
            }
            if (showServices) value = { ...value, services };
            if (showIdentity) {
              const savedLogo = logoFile
                ? await uploadClinicLogo(logoFile)
                : logo;
              if (logoFile) {
                setLogo(savedLogo);
                setLogoFile(null);
              }
              value = { ...value, logo: savedLogo };
            }
            if (clinicSection)
              value = Object.fromEntries(
                Object.entries(value).filter(([name]) =>
                  clinicSectionFields[clinicSection]?.includes(name),
                ),
              );
          }
          if (key === "schedule") {
            value = { ...current };
            if (!applicationId || applicationId === "hours")
              value = { ...value, ...weeklyScheduleValue(days, lang) };
            if (!applicationId || applicationId === "daily-capacity")
              value = {
                ...value,
                dailyLimits: visitCapacityValue(
                  capacities,
                  days,
                  scheduleTypes,
                  lang,
                ),
              };
            if (!applicationId || applicationId === "portal-capacity")
              value = {
                ...value,
                portalLimits: portalCapacityValue(
                  portalCapacity,
                  scheduleTypes,
                  lang,
                ),
              };
            if (!applicationId || applicationId === "visit-types")
              value = {
                ...value,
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
            if (applicationId === "visit-types") {
              const visitTypeIds = new Set(
                scheduleTypes.map((item) => item.id),
              );
              if (Array.isArray(current.dailyLimits))
                value = {
                  ...value,
                  dailyLimits: current.dailyLimits.map((limits: Row) =>
                    Array.isArray(limits.visitTypes)
                      ? {
                          ...limits,
                          visitTypes: limits.visitTypes.filter((item: Row) =>
                            visitTypeIds.has(item.visitType),
                          ),
                        }
                      : limits,
                  ),
                };
              if (Array.isArray(current.portalLimits?.visitTypes))
                value = {
                  ...value,
                  portalLimits: {
                    ...current.portalLimits,
                    visitTypes: current.portalLimits.visitTypes.filter(
                      (item: Row) => visitTypeIds.has(item.visitType),
                    ),
                  },
                };
            }
          }
          if (key === "paymentChannels") value = channels;
          if (key === "stock")
            value = { ...current, nearExpiryDays: Number(v.nearExpiryDays) };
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
            {showIdentity && (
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
                <ClinicSloganFields current={current} />
                <ClinicSpecialtyFields current={current} required />
                <LogoPicker
                  file={logoFile}
                  current={logo}
                  onChange={setLogoFile}
                />
              </>
            )}
            {showContact && (
              <>
                <ClinicContactFields
                  current={current}
                  phones={phones}
                  onPhonesChange={setPhones}
                />
                <ClinicEmailFields emails={emails} onChange={setEmails} />
              </>
            )}
            {showServices && (
              <div className="wide">
                <p>
                  {lang === "ar"
                    ? "الخدمات المنشورة للعيادة"
                    : "Published clinic services"}
                </p>
                {services.map((service, i) => (
                  <EditRow
                    key={service.id || i}
                    row={service}
                    existing={list(current.services).some(
                      (v) => v === service || (!!v.id && v.id === service.id),
                    )}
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
                  disabled={!canAdd}
                  onClick={() => setServices([...services, { enabled: true }])}
                >
                  {t("new")}
                </button>
              </div>
            )}
          </>
        )}
        {key === "schedule" && (
          <>
            {(!applicationId || applicationId === "hours") && (
              <WeeklyHoursEditor days={days} onChange={setDays} />
            )}
            {(!applicationId || applicationId === "daily-capacity") && (
              <WeeklyVisitCapacityEditor
                days={days}
                visitTypes={scheduleTypes}
                capacities={capacities}
                onChange={setCapacities}
              />
            )}
            {(!applicationId || applicationId === "portal-capacity") && (
              <PortalCapacityEditor
                draft={portalCapacity}
                visitTypes={scheduleTypes}
                onChange={setPortalCapacity}
              />
            )}
            {(!applicationId || applicationId === "visit-types") && (
              <div className="wide">
                {scheduleTypes.map((type, i) => (
                  <EditRow
                    key={i}
                    existing={list(current.visitTypes).some(
                      (v) => v.id === type.id,
                    )}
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
                    doctorFollowupToggle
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
                  disabled={!canAdd}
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
            )}
          </>
        )}
        {key === "paymentChannels" && (
          <div className="wide">
            {channels.map((c, i) => (
              <EditRow
                key={i}
                row={c}
                existing={list(values.paymentChannels).some(
                  (v) => v === c || (!!v.id && v.id === c.id),
                )}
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
              disabled={!canAdd}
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
  existing = true,
  fields,
  labels,
  onChange,
  onDelete,
  requiredToggle = false,
  doctorFollowupToggle = false,
}: {
  row: Row;
  existing?: boolean;
  fields: string[];
  labels: Row;
  onChange: (r: Row) => void;
  onDelete: () => void;
  requiredToggle?: boolean;
  doctorFollowupToggle?: boolean;
}) {
  const { lang, actor } = useApp();
  const createAllowed = useApplicationOperation("settings.create");
  const editAllowed = useApplicationOperation("settings.manage");
  const deleteAllowed = useApplicationOperation("settings.delete");
  const canEdit = editAllowed || (!existing && createAllowed);
  const canDelete = deleteAllowed || (!existing && createAllowed);
  return (
    <div className="edit-row">
      {fields.map((k) => (
        <label className="field" key={k}>
          <span>{labels[k] || k}</span>
          <input
            disabled={!canEdit}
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
          disabled={!canEdit}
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
      {doctorFollowupToggle && (
        <label className="check">
          <input
            disabled={!canEdit}
            type="checkbox"
            checked={row.doctorFollowup === true}
            onChange={(event) =>
              onChange({ ...row, doctorFollowup: event.target.checked })
            }
          />
          {lang === "ar"
            ? "متاح لمتابعة الطبيب"
            : "Available for doctor follow-up"}
        </label>
      )}
      <button type="button" disabled={!canDelete} onClick={onDelete}>
        ×
      </button>
    </div>
  );
}
function Policies({ view }: { view?: "versions" | "new" } = {}) {
  const { t, lang } = useApp();
  const r = useResource<Row[]>(view === "new" ? null : "/staff/policies");
  const [editing, setEditing] = useState<Row | null>(null);
  useEffect(() => setEditing(null), [view]);
  return (
    <>
      {view !== "new" && (
        <Card title={t("policies")}>
          <State resource={r}>
            <Rows
              rows={r.data || []}
              columns={[
                { key: "title", title: t("title") },
                {
                  key: "kind",
                  title: t("policy"),
                  render: (row) => t(row.kind),
                },
                { key: "language", title: t("language") },
                { key: "version", title: t("version") },
                {
                  key: "published",
                  title: t("status"),
                  render: (r) =>
                    r.published ? (
                      <Badge>{t("published")}</Badge>
                    ) : (
                      <Badge>{t("draft")}</Badge>
                    ),
                },
                {
                  key: "actions",
                  title: t("actions"),
                  render: (row) => (
                    <button type="button" onClick={() => setEditing(row)}>
                      {lang === "ar" ? "تعديل" : "Edit"}
                    </button>
                  ),
                },
              ]}
            />
          </State>
        </Card>
      )}
      {(view !== "versions" || editing) && (
        <Card
          title={
            editing
              ? lang === "ar"
                ? "تعديل السياسة"
                : "Edit policy"
              : lang === "ar"
                ? "إصدار سياسة جديد"
                : "New policy version"
          }
        >
          {editing && (
            <p className="muted">
              {lang === "ar"
                ? "تُحفظ التعديلات كإصدار جديد مع الاحتفاظ بالإصدارات السابقة. انشر الإصدار الجديد ليظهر للمستخدمين."
                : "Changes are saved as a new version, preserving earlier versions. Publish the new version to display it to users."}
            </p>
          )}
          <CommandForm
            editFirst={!!editing}
            editKey={editing?.id}
            key={editing?.id || "new"}
            reset={!editing}
            submitLabel={
              editing
                ? lang === "ar"
                  ? "حفظ إصدار جديد"
                  : "Save new version"
                : undefined
            }
            onCancel={editing ? () => setEditing(null) : undefined}
            onSubmit={async (v) => {
              await api("/staff/policies", "POST", {
                kind: editing?.kind || v.kind,
                language: editing?.language || v.language,
                title: v.title,
                content: v.content,
                published: v.published === "true",
              });
              setEditing((current) =>
                current?.id === editing?.id ? null : current,
              );
            }}
          >
            <Field
              name="kind"
              label={t("policy")}
              required
              defaultValue={editing?.kind}
              disabled={!!editing}
              options={["privacy", "terms", "refund"].map((x) => ({
                value: x,
                label: t(x),
              }))}
            />
            <Field
              name="language"
              label={t("language")}
              required
              defaultValue={editing?.language}
              disabled={!!editing}
              options={[
                { value: "ar", label: "العربية" },
                { value: "en", label: "English" },
              ]}
            />
            <Field
              name="title"
              label={t("title")}
              defaultValue={editing?.title}
              required
            />
            <Field
              name="published"
              label={lang === "ar" ? "النشر" : "Publication"}
              required
              defaultValue={editing ? String(editing.published) : undefined}
              options={[
                { value: "false", label: t("draft") },
                {
                  value: "true",
                  label:
                    lang === "ar" ? "نشر إصدار جديد" : "Publish new version",
                },
              ]}
            />
            <Field
              name="content"
              label={t("content")}
              type="textarea"
              required
              defaultValue={editing?.content}
            />
          </CommandForm>
        </Card>
      )}
    </>
  );
}
function Backups({ view }: { view?: string } = {}) {
  const { t, lang, actor } = useApp();
  const showLocal = !view || view === "backups-local";
  const showCloud = !view || view === "backups-cloud";
  const showRecoveryPackage = !view || view === "recovery-package";
  const showBackupExport = !view || view === "backup-export";
  const showHealth = !view || view === "system-health";
  const r = useResource<Row[]>(showLocal ? "/staff/backups" : null);
  const health = useResource<Row>(showHealth ? "/staff/health" : null);
  const r2 = useResource<Row>(showCloud ? "/staff/backups/r2" : null);
  return (
    <>
      {showLocal && (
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
          <Action
            disabled={!hasOperation(actor, "backup.create")}
            path="/staff/backups"
          >
            {lang === "ar" ? "إنشاء نسخة الآن" : "Create backup now"}
          </Action>
        </Card>
      )}
      {showCloud && (
        <Card title="Cloudflare R2">
          <State resource={r2}>
            <p className="callout">
              {lang === "ar"
                ? "تُرفع النسخ المشفرة فقط إلى الحساب المهيأ. المفاتيح لا تُعاد إلى المتصفح بعد الحفظ."
                : "Only encrypted backups are uploaded to the configured account. Keys are never returned to the browser after saving."}
            </p>
            <p>
              <Badge>{r2.data?.enabled ? "open" : "closed"}</Badge> ·{" "}
              {lang === "ar"
                ? "بيانات الاعتماد مهيأة"
                : "Credentials configured"}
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
              disabled={!hasOperation(actor, "backup.manage")}
              editFirst={!!r2.data?.version || !!r2.data?.endpoint}
              editKey={"r2:" + (r2.data?.version ?? 0)}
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
                  {
                    value: "false",
                    label: lang === "ar" ? "معطل" : "Disabled",
                  },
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
              <Action
                disabled={!hasOperation(actor, "backup.create")}
                path="/staff/backups/r2/upload"
              >
                {lang === "ar"
                  ? "رفع نسخة مشفرة فعلية الآن"
                  : "Upload an actual encrypted backup now"}
              </Action>
            )}
          </State>
        </Card>
      )}
      {(showRecoveryPackage || showBackupExport) && (
        <Card
          title={
            view === "backup-export"
              ? lang === "ar"
                ? "تنزيل النسخ المشفرة"
                : "Download encrypted backups"
              : lang === "ar"
                ? "حزمة استرداد مشفرة"
                : "Encrypted recovery package"
          }
        >
          {showRecoveryPackage && (
            <p className="callout">
              {lang === "ar"
                ? "احتفظ بالحزمة وكلمة مرورها خارج جهاز العيادة في مكان آمن. مسارات التخزين وصلاحيات الخدمة تُضبط في التثبيت المحلي."
                : "Keep the package and its passphrase securely outside the clinic computer. Storage paths and service permissions are configured during local installation."}
            </p>
          )}
          {showRecoveryPackage && (
            <CommandForm
              disabled={!hasOperation(actor, "backup.manage")}
              submitLabel={
                lang === "ar"
                  ? "تنزيل حزمة الاسترداد"
                  : "Download recovery package"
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
          )}
          {showBackupExport && (
            <CommandForm
              minimumLevel={1}
              disabled={
                actor?.applicationLevels
                  ? (actor.applicationLevels["backup-export"] || 0) < 1
                  : !hasOperation(actor, "backup.manage")
              }
              submitLabel={
                lang === "ar"
                  ? "تنزيل النسخ المشفرة"
                  : "Download encrypted backups"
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
          )}
        </Card>
      )}
      {showHealth && (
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
          {!view && (
            <p className="muted">
              {lang === "ar"
                ? "النسخ السحابي معطل افتراضياً حتى تهيئة حساب ومفاتيح فعلية."
                : "Cloud backup is disabled by default until an actual account and keys are configured."}
            </p>
          )}
        </Card>
      )}
    </>
  );
}
