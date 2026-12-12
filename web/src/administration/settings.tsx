import { ActionButton } from "../shared/action-button";
import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { ToggleState } from "../shared/toggle-state";
import { hasOperation, resourceAccess } from "../access/permissions";
import { useApplicationOperation } from "../access/application-access";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FormRecordStateProvider } from "../shared/form-record-state";
import { hasSavedSetting } from "./saved-setting";
import { AccountAccess } from "../accounts/account-access";
import { VitalsSettings } from "../measurements/vitals-settings";
import { GrowthStandardsSettings } from "../growth/growth-standards-settings";
import { ClinicWorkdaySettings } from "../clinic-settings/clinic-workday-settings";
import { ClinicHolidaySettings } from "../clinic-settings/clinic-holiday-settings";
import { NotificationSettings } from "../notifications/notification-settings";
import { ClinicalTabsSettings } from "../clinical/clinical-tabs-settings";
import { TreatmentPlanSettings } from "../treatment-plans/treatment-plan-settings";
import { ExaminationSettings } from "../clinical/examination-settings";
import { VaccinationSettings } from "../vaccination/vaccination-settings";
import { SystemHealth } from "./system-health";
import { GuardianMessagingSettings } from "./guardian-messaging-settings";
import { InternetAccess } from "./internet-access";
import { WorkflowModeSettings } from "../workspaces/workflow-mode-settings";
import { RegistrationSourcesSettings } from "../registration/registration-sources-settings";
import { RegistrationPolicyApplication } from "../registration/registration-policy-application";
import { PaymentMethodsSettings } from "../finance/payment-methods-settings";
import { MedicationSettings } from "../clinical/medication-settings";
import { VisitTypeSettings } from "../visits/visit-type-settings";
import { InvestigationSettingsResource } from "../investigations/investigation-settings";
import { DailyCapacitySettings } from "../scheduling/daily-capacity-settings";
import { PrintLayouts } from "../prescriptions/print-template-settings";
import {
  administrationApplication,
  administrationApplicationAllowed,
  administrationApplications,
} from "./administration-model";
import { MasterDataSettings } from "../clinical/clinical-master";
import { DiagnosisCatalogSettings } from "../diagnoses/diagnosis-catalog-settings";
import {
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
  AdministrationToolbar,
  useAdministrationDesign,
} from "./administration-design";
import "./administration-settings.css";
import { LogoPicker, uploadClinicLogo } from "../clinic-settings/branding";
import { ClinicEmailFields } from "../clinic-settings/clinic-email-fields";
import { ClinicServicesSettings } from "../clinic-settings/clinic-services-settings";
import {
  clinicEmails,
  clinicEmailValue,
} from "../clinic-settings/clinic-email";
import {
  ClinicContactFields,
  ClinicSloganFields,
  ClinicSpecialtyFields,
  WeeklyHoursEditor,
  clinicContactValue,
  clinicPhones,
  weeklyScheduleValue,
  workingDays,
} from "../clinic-settings/clinic-setup-fields";
import {
  WeeklyVisitCapacityEditor,
  visitCapacityDrafts,
  visitCapacityValue,
} from "../visits/visit-capacity-fields";
import {
  PortalCapacityEditor,
  portalCapacityDrafts,
  portalCapacityValue,
} from "../scheduling/portal-capacity-fields";
import {
  api,
  downloadCommand,
  field,
  list,
  parse,
  type Row,
} from "../shared/api";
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
} from "../shared/ui";
const applicationSettings: Record<string, string> = {
  clinic: "clinic",
  hours: "schedule",
  "visit-types": "schedule",
  "registration-sources": "registrationSources",
  "registration-policy": "registrationPolicy",
  "payment-methods": "paymentMethods",
  "booking-capacity": "schedule",
  team: "users",
  administrators: "users",
  security: "workflow",
  "portal-messages": "workflow",
  vitals: "vitals",
  "growth-standards": "growthStandards",
  medications: "clinicalMasterData",
  "treatment-plans": "clinicalMasterData",
  diagnoses: "clinicalMasterData",
  examination: "clinicalMasterData",
  "clinical-tabs": "clinicalMasterData",
  "medical-history": "clinicalMasterData",
  vaccinations: "clinicalMasterData",
  investigations: "clinicalMasterData",
  policies: "policies",
  notifications: "notifications",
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
  const { t, lang, actor, accessRevision } = useApp();
  const allowed = (permission: string) => resourceAccess(actor, permission);
  const choices = [
    "clinic",
    "schedule",
    "registrationSources",
    "registrationPolicy",
    "paymentMethods",
    "vitals",
    "growthStandards",
    "clinicalMasterData",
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
    ([
      "notifications",
      "system-health",
      "internet-access",
      "workflow-mode",
    ].includes(applicationId)
      ? administrationApplicationAllowed(
          actor,
          administrationApplication(applicationId)!,
        )
      : !!selectedTab && applicationPermissions.every(allowed));
  const needsSettingData =
    !applicationId ||
    [
      "clinic",
      "schedule",
      "registrationSources",
      "registrationPolicy",
      "paymentMethods",
      "vitals",
      "growthStandards",
      "clinicalMasterData",
      "workflow",
    ].includes(selectedTab);
  const r = useResource<Row>(
    canUseApplication && allowed("settings.manage") && needsSettingData
      ? "/staff/settings"
      : null,
  );
  if (!canUseApplication) return <Empty context="settingsUnavailable" />;
  if (applicationId === "notifications")
    return <NotificationSettings section={applicationSection} />;
  if (applicationId === "system-health") return <SystemHealth />;
  if (applicationId === "internet-access") return <InternetAccess />;
  if (applicationId === "workflow-mode") return <WorkflowModeSettings />;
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
                        : "Registration & Booking Sources",
                    registrationPolicy:
                      lang === "ar"
                        ? "قواعد تسجيل وحجز الزيارات"
                        : "Registration & Booking Rules",
                    paymentMethods:
                      lang === "ar" ? "طرق الدفع" : "Payment Methods",
                    vitals: lang === "ar" ? "القياسات" : "Vitals",
                    growthStandards:
                      lang === "ar"
                        ? "مراجع ومعايير النمو"
                        : "Growth References & Standards",
                    clinicalMasterData:
                      lang === "ar" ? "القوائم السريرية" : "Clinical Catalogs",
                    users:
                      lang === "ar" ? "الفريق والصلاحيات" : "Users & Access",
                    policies: t("policies"),
                    workflow:
                      lang === "ar"
                        ? "سير العمل والأمان"
                        : "Workflow & Security",
                    printing:
                      lang === "ar" ? "قوالب الطباعة" : "Print Templates",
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
        settingKey={selectedTab === "workflow" ? "security" : selectedTab}
      >
        {selectedTab === "users" ? (
          <AccountAccess
            key={(applicationId || "users") + (applicationSection || "")}
            accountGroup={
              applicationId === "administrators" ? "administrators" : undefined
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
        ) : selectedTab === "clinicalMasterData" &&
          applicationId === "investigations" ? (
          <InvestigationSettingsResource
            key={`investigations:${actor?.id}:${accessRevision}`}
            resource={r}
          />
        ) : selectedTab === "clinicalMasterData" &&
          applicationId === "diagnoses" ? (
          r.data ? (
            <DiagnosisCatalogSettings
              key={`diagnoses:${actor?.id}:${accessRevision}`}
              values={r.data}
              refreshing={r.fetching}
              readError={r.error}
              reload={r.reload}
            />
          ) : (
            <State resource={r}>
              <Empty context="diagnosisCatalog" />
            </State>
          )
        ) : selectedTab === "clinicalMasterData" ? (
          <State resource={r}>
            {r.data &&
              (applicationId === "medications" ? (
                <MedicationSettings
                  key={`medications:${actor?.id}`}
                  values={r.data}
                />
              ) : applicationId === "treatment-plans" ? (
                <TreatmentPlanSettings
                  key={`treatment-plans:${actor?.id}`}
                  values={r.data}
                />
              ) : applicationId === "vaccinations" ? (
                <VaccinationSettings
                  values={r.data}
                  section={applicationSection}
                />
              ) : applicationId === "clinical-tabs" ? (
                <ClinicalTabsSettings
                  key={
                    "clinical-tabs:" +
                    (r.data._versions?.clinicalMasterData ?? 0)
                  }
                  values={r.data}
                />
              ) : ["examination", "medical-history"].includes(
                  applicationId || "",
                ) ? (
                <ExaminationSettings
                  key={`${applicationId}:${actor?.id}`}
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
        ) : selectedTab === "paymentMethods" ? (
          r.data ? (
            <PaymentMethodsSettings
              key={actor?.id}
              values={r.data}
              refreshing={r.fetching}
              readError={r.error}
              reload={r.reload}
            />
          ) : (
            <State resource={r}>{null}</State>
          )
        ) : selectedTab === "registrationPolicy" ? (
          r.data ? (
            <RegistrationPolicyApplication
              key={actor?.id}
              values={r.data}
              refreshing={r.fetching}
              readError={r.error}
              reload={r.reload}
            />
          ) : (
            <State resource={r}>{null}</State>
          )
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
              <Empty context="registrationSourceSettings" />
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
              <Empty context="growthReferenceSettings" />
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
              <Empty context="holidayCalendarSettings" />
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
              <Empty context="workdaySettings" />
            </State>
          )
        ) : selectedTab === "schedule" && applicationId === "visit-types" ? (
          r.data ? (
            <VisitTypeSettings
              key={`visit-types:${actor?.id}`}
              values={r.data}
              refreshing={r.fetching}
              readError={r.error}
              reload={r.reload}
            />
          ) : (
            <State resource={r}>{null}</State>
          )
        ) : selectedTab === "schedule" &&
          applicationId === "booking-capacity" ? (
          r.data ? (
            <DailyCapacitySettings
              key={`daily-capacity:${actor?.id}`}
              values={r.data}
              refreshing={r.fetching}
              readError={r.error}
              reload={r.reload}
            />
          ) : (
            <State resource={r}>{null}</State>
          )
        ) : selectedTab === "backup" ? (
          <Backups view={applicationId} />
        ) : (
          <State resource={r}>
            {r.data && (
              <SettingEditor
                key={
                  selectedTab === "vitals"
                    ? `vitals:${actor?.id}`
                    : selectedTab +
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
  if (standalone) return <>{children}</>;
  return (
    <div className="saved-setting-boundary">
      <FormRecordStateProvider
        value={{
          saved,
          cancel: () => setResetKey((value) => value + 1),
        }}
      >
        <fieldset
          className="saved-setting-fields"
          // Vitals sections edit one shared versioned document and draft.
          key={`${applicationId}:${applicationId === "vitals" ? "" : applicationSection}:${resetKey}`}
        >
          {children}
        </fieldset>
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
    ? administrationApplication(applicationId) ||
      administrationApplications.find((application) =>
        application.sections.some(
          (section) => section.applicationId === applicationId,
        ),
      )
    : undefined;
  const section = application?.sections.find(
    (item) =>
      item.id === (applicationSection || clinicSection) ||
      item.applicationId === applicationId,
  );
  const title =
    section?.title[lang === "ar" ? 0 : 1] ||
    application?.title[lang === "ar" ? 0 : 1] ||
    (key === "schedule" ? t("appointments") : t(key));
  const [logo, setLogo] = useState(current.logo || "");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [scheduleTypes, setTypes] = useState<Row[]>(list(current.visitTypes));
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
        onSectionChange={
          applicationId === "vitals"
            ? (section) => navigate?.(`vitals?section=${section}`)
            : undefined
        }
        section={
          applicationId === "vitals" &&
          (applicationSection === "complaint" ||
            applicationSection === "measurements")
            ? applicationSection
            : undefined
        }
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
        {(!applicationId || applicationId === "security") && (
          <Card>
            <CommandForm
              editFirst={canEdit}
              editKey={"security:" + (values._versions?.security ?? 0)}
              disabled={
                !!actor?.applicationLevels &&
                !canEdit &&
                hasSavedSetting(
                  values,
                  "security",
                  applicationId || "security",
                )
              }
              reset={false}
              onSubmit={(v) =>
                update("security", {
                  ...values.security,
                  sessionMinutes: Number(v.sessionMinutes),
                  guardianSessionMinutes: Number(v.guardianSessionMinutes),
                  guardianPortalEnabled: v.guardianPortalEnabled === "true",
                })
              }
            >
              <AdministrationSection
                className="wide administration-settings-group"
                title={
                  lang === "ar"
                    ? "البوابة ومدة الجلسة"
                    : "Portal and Session Duration"
                }
                description={
                  lang === "ar"
                    ? "شغّل بوابة ولي الأمر وحدّد مدة بقاء جلسات الفريق وولي الأمر مفتوحة."
                    : "Enable the guardian portal and set how long staff and guardian sessions stay open."
                }
              >
                <Field
                  name="guardianPortalEnabled"
                  label={
                    lang === "ar"
                      ? "تشغيل بوابة ولي الأمر"
                      : "Enable Guardian Portal"
                  }
                  defaultValue={String(
                    values.security?.guardianPortalEnabled === true,
                  )}
                  options={[
                    {
                      value: "false",
                      label: lang === "ar" ? "غير فعّالة" : "Disabled",
                    },
                    {
                      value: "true",
                      label: lang === "ar" ? "فعّالة" : "Enabled",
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
                      : "Staff Session Minutes"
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
                      : "Guardian Session Minutes"
                  }
                  type="number"
                  min={5}
                  required
                  defaultValue={values.security?.guardianSessionMinutes ?? 480}
                />
              </AdministrationSection>
            </CommandForm>
          </Card>
        )}
        {applicationId === "portal-messages" && (
          <GuardianMessagingSettings
            security={values.security}
            version={values._versions?.security ?? 0}
            canEdit={canEdit}
            locked={
              !!actor?.applicationLevels &&
              !canEdit &&
              hasSavedSetting(values, "security", "portal-messages")
            }
            hasWorkingHours={
              !actor?.applicationLevels ||
              (actor.applicationLevels.hours || 0) >= 1
                ? (values.schedule?.weeklyHours?.length ?? 0) > 0 ||
                  ((values.schedule?.days?.length ?? 0) > 0 &&
                    !!values.schedule?.opens &&
                    !!values.schedule?.closes)
                : true
            }
            onSave={(value) => update("security", value)}
          />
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
          applicationId !== "visit-types" &&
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
        errorMode={
          key === "clinic" || (key === "schedule" && applicationId === "hours")
            ? "toast"
            : "both"
        }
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
            if (!applicationId)
              value = {
                ...value,
                dailyLimits: visitCapacityValue(
                  capacities,
                  days,
                  scheduleTypes,
                  lang,
                ),
              };
            if (!applicationId)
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
          await update(key, value);
        }}
      >
        {key === "clinic" && (
          <>
            {showIdentity && (
              <AdministrationSection className="wide administration-settings-group">
                <LogoPicker
                  file={logoFile}
                  current={logo}
                  onChange={setLogoFile}
                  settings
                />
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
              </AdministrationSection>
            )}
            {showContact && (
              <AdministrationSection className="wide administration-settings-group">
                <ClinicContactFields
                  current={current}
                  phones={phones}
                  onPhonesChange={setPhones}
                />
                <ClinicEmailFields emails={emails} onChange={setEmails} />
              </AdministrationSection>
            )}
            {showServices && (
              <ClinicServicesSettings
                services={services}
                existingServices={list(current.services)}
                onChange={setServices}
              />
            )}
          </>
        )}
        {key === "schedule" && (
          <>
            {(!applicationId || applicationId === "hours") && (
              <AdministrationSection className="wide administration-settings-group">
                <WeeklyHoursEditor
                  days={days}
                  onChange={setDays}
                  showHeading={false}
                />
              </AdministrationSection>
            )}
            {!applicationId && (
              <WeeklyVisitCapacityEditor
                days={days}
                visitTypes={scheduleTypes}
                capacities={capacities}
                onChange={setCapacities}
              />
            )}
            {!applicationId && (
              <PortalCapacityEditor
                draft={portalCapacity}
                visitTypes={scheduleTypes}
                onChange={setPortalCapacity}
              />
            )}
            {(!applicationId || applicationId === "visit-types") && (
              <AdministrationSection
                className="wide administration-settings-group administration-settings-collection"
                title={lang === "ar" ? "أنواع الزيارات" : "Visit Types"}
              >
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
                          : "Visit Type Name in Arabic",
                      nameEn:
                        lang === "ar"
                          ? "اسم نوع الزيارة بالإنجليزية"
                          : "Visit Type Name in English",
                      durationMinutes:
                        lang === "ar"
                          ? "مدة الزيارة العادية والعاجلة (بالدقائق)"
                          : "Normal and Urgent Visit Duration (Minutes)",
                      price:
                        lang === "ar"
                          ? "أجر الزيارة (بالجنيه)"
                          : "Visit Fee (EGP)",
                      urgentPrice:
                        lang === "ar"
                          ? "أجر الزيارة العاجلة (بالجنيه)"
                          : "Urgent Visit Fee (EGP)",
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
              </AdministrationSection>
            )}
          </>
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
  const administrative = useAdministrationDesign();
  const createAllowed = useApplicationOperation("settings.create");
  const editAllowed = useApplicationOperation("settings.manage");
  const deleteAllowed = useApplicationOperation("settings.delete");
  const canEdit = editAllowed || (!existing && createAllowed);
  const canDelete = deleteAllowed || (!existing && createAllowed);
  return (
    <div className="edit-row">
      {fields.map((k) => (
        <label className="field" key={k}>
          <span>
            {labels[k] || k}
            <RequiredMark
              required={["id", "key", "nameAr", "nameEn"].includes(k)}
            />
          </span>
          <input
            aria-label={labels[k] || k}
            placeholder={fieldPlaceholder(
              labels[k] || k,
              [
                "price",
                "urgentPrice",
                "durationMinutes",
                "urgentDurationMinutes",
              ].includes(k)
                ? "number"
                : "text",
            )}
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
      <label className="check system-toggle">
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
        {requiredToggle ? (
          lang === "ar" ? (
            "مطلوب"
          ) : (
            "Required"
          )
        ) : (
          <ToggleState ar={lang === "ar"} enabled={row.enabled !== false} />
        )}
      </label>
      {doctorFollowupToggle && (
        <label className="check system-toggle">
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
            : "Available for Doctor Follow-Up"}
        </label>
      )}
      <button
        data-action="delete"
        type="button"
        className={administrative ? "danger" : undefined}
        aria-label={
          administrative
            ? lang === "ar"
              ? "حذف البند"
              : "Remove Item"
            : undefined
        }
        data-tooltip={
          administrative
            ? lang === "ar"
              ? "حذف البند"
              : "Remove Item"
            : undefined
        }
        disabled={!canDelete}
        onClick={onDelete}
      >
        {administrative ? (lang === "ar" ? "حذف" : "Remove") : "×"}
      </button>
    </div>
  );
}
function Policies({ view }: { view?: "versions" | "new" } = {}) {
  const { t, lang, notify } = useApp();
  const r = useResource<Row[]>(view === "new" ? null : "/staff/policies");
  const [editing, setEditing] = useState<Row | null>(null);
  const canChangeFooter = useApplicationOperation("settings.manage");
  const [footerSaving, setFooterSaving] = useState<Record<string, boolean>>({});
  const [footerChoice, setFooterChoice] = useState<Record<string, boolean>>({});
  useEffect(() => setEditing(null), [view]);
  // Only the version readers currently see has a footer choice; it belongs to
  // the policy and language, so publishing a later version keeps it.
  const currentVersion = (row: Row) =>
    !!row.published &&
    !(r.data || []).some(
      (other) =>
        other.published &&
        other.kind === row.kind &&
        other.language === row.language &&
        other.version > row.version,
    );
  async function changeFooter(row: Row, visible: boolean) {
    const key = row.kind + "/" + row.language;
    setFooterChoice((choices) => ({ ...choices, [key]: visible }));
    setFooterSaving((saving) => ({ ...saving, [key]: true }));
    try {
      await api("/staff/policies/footer", "PUT", {
        kind: row.kind,
        language: row.language,
        visible,
      });
      r.reload();
    } catch (error) {
      setFooterChoice(({ [key]: _, ...choices }) => choices);
      notify((error as Error).message, true);
    } finally {
      setFooterSaving(({ [key]: _, ...saving }) => saving);
    }
  }
  useEffect(() => setFooterChoice({}), [r.data]);
  // Sign-up acceptance belongs to the policy kind (consent counts a kind in
  // any language), so both translations show and change one choice.
  const [requiredSaving, setRequiredSaving] = useState<Record<string, boolean>>(
    {},
  );
  const [requiredChoice, setRequiredChoice] = useState<Record<string, boolean>>(
    {},
  );
  async function changeRequired(row: Row, required: boolean) {
    const key = row.kind;
    setRequiredChoice((choices) => ({ ...choices, [key]: required }));
    setRequiredSaving((saving) => ({ ...saving, [key]: true }));
    try {
      await api("/staff/policies/requirement", "PUT", {
        kind: row.kind,
        required,
      });
      r.reload();
    } catch (error) {
      setRequiredChoice(({ [key]: _, ...choices }) => choices);
      notify((error as Error).message, true);
    } finally {
      setRequiredSaving(({ [key]: _, ...saving }) => saving);
    }
  }
  useEffect(() => setRequiredChoice({}), [r.data]);
  return (
    <>
      {view !== "new" && (
        <Card>
          <State resource={r}>
            <Rows
              emptyContext="clinicPolicies"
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
                  key: "footer",
                  title: lang === "ar" ? "الظهور في التذييل" : "Footer Display",
                  render: (row) => {
                    if (!currentVersion(row)) return null;
                    const key = row.kind + "/" + row.language;
                    const visible = footerChoice[key] ?? row.footer !== false;
                    return (
                      <label className="check system-toggle">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={visible}
                          disabled={!canChangeFooter || !!footerSaving[key]}
                          aria-label={
                            lang === "ar"
                              ? `إظهار ${row.title} في تذييل النظام`
                              : `Show ${row.title} in the System Footer`
                          }
                          onChange={(event) =>
                            changeFooter(row, event.target.checked)
                          }
                        />
                        <ToggleState ar={lang === "ar"} enabled={visible} />
                      </label>
                    );
                  },
                },
                {
                  key: "required",
                  title:
                    lang === "ar"
                      ? "إلزامية عند إنشاء الحساب"
                      : "Required at Sign-up",
                  render: (row) => {
                    if (!currentVersion(row)) return null;
                    const required =
                      requiredChoice[row.kind] ?? row.required !== false;
                    return (
                      <label className="check system-toggle">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={required}
                          disabled={
                            !canChangeFooter || !!requiredSaving[row.kind]
                          }
                          aria-label={
                            lang === "ar"
                              ? `إلزام أولياء الأمور بالموافقة على ${row.title} عند إنشاء الحساب`
                              : `Require Guardians to Accept ${row.title} at Sign-up`
                          }
                          onChange={(event) =>
                            changeRequired(row, event.target.checked)
                          }
                        />
                        <ToggleState ar={lang === "ar"} enabled={required} />
                      </label>
                    );
                  },
                },
                {
                  key: "actions",
                  title: t("actions"),
                  render: (row) => (
                    <ActionButton
                      action="edit"
                      type="button"
                      onClick={() => setEditing(row)}
                    >
                      {lang === "ar" ? "تعديل" : "Edit"}
                    </ActionButton>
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
                : "Edit Policy"
              : lang === "ar"
                ? "إصدار سياسة جديد"
                : "New Policy Version"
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
            className={editing ? "policy-edit-form" : undefined}
            submitAction="save"
            key={editing?.id || "new"}
            reset={!editing}
            minimumLevel={editing ? 3 : undefined}
            showCancel={!!editing}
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
                    lang === "ar" ? "نشر إصدار جديد" : "Publish New Version",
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
  const canConfigureCloud = useApplicationOperation(
    "backup.manage",
    "backups-cloud",
  );
  const canPrepareRecovery = useApplicationOperation(
    "backup.manage",
    "recovery-package",
  );
  const showLocal = !view || view === "backups-local";
  const showCloud = !view || view === "backups-cloud";
  const showRecoveryPackage = !view || view === "recovery-package";
  const showBackupExport = !view || view === "backup-export";
  const showHealth = !view || view === "system-health";
  const r = useResource<Row[]>(showLocal ? "/staff/backups" : null);
  const r2 = useResource<Row>(showCloud ? "/staff/backups/r2" : null);
  // Scheduled snapshots publish no live event, so the visible list refreshes itself.
  const reloadBackups = useRef(r.reload);
  reloadBackups.current = r.reload;
  useEffect(() => {
    if (!showLocal) return;
    const refresh = () => {
      if (document.visibilityState === "visible") reloadBackups.current();
    };
    const timer = window.setInterval(refresh, 60000);
    return () => window.clearInterval(timer);
  }, [showLocal]);
  return (
    <>
      {showLocal && (
        <Card title={lang === "ar" ? "حالة النسخ الاحتياطي" : "Backup Status"}>
          <AdministrationSummary>
            <span>
              {lang === "ar" ? "النسخ المعروضة" : "Listed Backups"}:{" "}
              <strong>{r.data?.length ?? 0}</strong>
            </span>
            {r.fetching && (
              <AdministrationStatus>
                {lang === "ar" ? "جارٍ التحديث" : "Refreshing"}
              </AdministrationStatus>
            )}
          </AdministrationSummary>
          <State resource={r}>
            <Rows
              emptyContext="savedBackups"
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
          <AdministrationToolbar>
            <Action
              disabled={!hasOperation(actor, "backup.create")}
              path="/staff/backups"
            >
              {lang === "ar" ? "إنشاء نسخة الآن" : "Create Backup Now"}
            </Action>
          </AdministrationToolbar>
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
            <p className="muted">
              {lang === "ar"
                ? "للإعداد، انسخ عنوان الاتصال واسم الحاوية ومفاتيح الوصول من حساب Cloudflare R2 إلى الحقول أدناه."
                : "To set up cloud backups, copy the service endpoint, bucket name and access credentials from your Cloudflare R2 account into the fields below."}
            </p>
            <AdministrationSummary>
              <AdministrationStatus
                tone={r2.data?.enabled ? "success" : "warning"}
              >
                {r2.data?.enabled
                  ? lang === "ar"
                    ? "الرفع فعّال"
                    : "Upload Enabled"
                  : lang === "ar"
                    ? "الرفع معطّل"
                    : "Upload Disabled"}
              </AdministrationStatus>
              <span>
                {lang === "ar"
                  ? "بيانات الاعتماد مهيأة"
                  : "Credentials Configured"}
                :{" "}
                {r2.data?.credentialsConfigured
                  ? lang === "ar"
                    ? "نعم"
                    : "Yes"
                  : lang === "ar"
                    ? "لا"
                    : "No"}
              </span>
            </AdministrationSummary>
            <CommandForm
              minimumLevel={3}
              disabled={!canConfigureCloud}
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
              <AdministrationSection
                className="wide administration-settings-group"
                title={
                  lang === "ar" ? "الاتصال والتخزين" : "Connection and Storage"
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
                      label: lang === "ar" ? "غير فعّال" : "Disabled",
                    },
                    {
                      value: "true",
                      label: lang === "ar" ? "فعّال" : "Enabled",
                    },
                  ]}
                />
                <Field
                  name="endpoint"
                  label={lang === "ar" ? "نقطة النهاية (Endpoint)" : "Endpoint"}
                  placeholder={
                    lang === "ar"
                      ? "أدخل رابط نقطة النهاية (Endpoint)"
                      : "Enter the endpoint URL"
                  }
                  type="url"
                  defaultValue={r2.data?.endpoint}
                />
                <Field
                  name="bucket"
                  label={lang === "ar" ? "الحاوية (Bucket)" : "Bucket"}
                  placeholder={
                    lang === "ar"
                      ? "أدخل اسم الحاوية (Bucket)"
                      : "Enter the bucket name"
                  }
                  defaultValue={r2.data?.bucket}
                />
              </AdministrationSection>
              <AdministrationSection
                className="wide administration-settings-group"
                title={
                  lang === "ar"
                    ? "المفاتيح والتحقق"
                    : "Credentials and Verification"
                }
              >
                <Field
                  name="accessKey"
                  label={
                    lang === "ar" ? "مفتاح الوصول (Access key)" : "Access Key"
                  }
                  placeholder={
                    lang === "ar"
                      ? "أدخل مفتاح الوصول (Access key)"
                      : "Enter the access key"
                  }
                  type="password"
                  help={
                    lang === "ar"
                      ? "فارغ للاحتفاظ بالمفتاح الحالي"
                      : "Leave blank to retain the existing key"
                  }
                />
                <Field
                  name="secretKey"
                  label={
                    lang === "ar" ? "المفتاح السري (Secret key)" : "Secret Key"
                  }
                  placeholder={
                    lang === "ar"
                      ? "أدخل المفتاح السري (Secret key)"
                      : "Enter the secret key"
                  }
                  type="password"
                />
                <Field name="reason" label={t("reason")} required />
              </AdministrationSection>
            </CommandForm>
            {r2.data?.enabled && r2.data?.credentialsConfigured && (
              <Action
                disabled={!hasOperation(actor, "backup.create")}
                path="/staff/backups/r2/upload"
              >
                {lang === "ar"
                  ? "رفع نسخة مشفرة فعلية الآن"
                  : "Upload an encrypted backup now"}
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
                : "Download Encrypted Backups"
              : lang === "ar"
                ? "حزمة استرداد مشفرة"
                : "Encrypted Recovery Package"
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
              submitAction="download"
              minimumLevel={3}
              disabled={!canPrepareRecovery}
              submitLabel={
                lang === "ar"
                  ? "تنزيل حزمة الاسترداد"
                  : "Download Recovery Package"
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
                    ? "كلمة مرور الحزمة (16 حرفاً على الأقل)"
                    : "Package Passphrase (At Least 16 Characters)"
                }
                type="password"
                required
              />
            </CommandForm>
          )}
          {showBackupExport && (
            <CommandForm
              submitAction="download"
              minimumLevel={1}
              disabled={
                actor?.applicationLevels
                  ? (actor.applicationLevels["backup-export"] || 0) < 1
                  : !hasOperation(actor, "backup.manage")
              }
              submitLabel={
                lang === "ar"
                  ? "تنزيل النسخ المشفرة"
                  : "Download Encrypted Backups"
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
                  : "Encrypted backups of the database and files."}
              </p>
            </CommandForm>
          )}
        </Card>
      )}
      {showHealth && <SystemHealth />}
    </>
  );
}
