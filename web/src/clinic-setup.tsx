import { useRef, useState, type ReactNode } from "react";
import {
  Building2,
  MapPin,
  Clock3,
  CalendarCheck,
  HeartPulse,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import { api } from "./api";
import { LogoPicker, uploadClinicLogo } from "./branding";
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
import { CommandForm, Field, useApp } from "./ui";
import {
  newSetupVisitType,
  setupVisitTypeValue,
  SetupVisitTypeEditor,
} from "./setup-visit-types";
import "./clinic-setup.css";

const measurements = [
  { key: "weight", nameAr: "الوزن", nameEn: "Weight", unit: "kg" },
  { key: "height", nameAr: "الطول", nameEn: "Height", unit: "cm" },
  { key: "temperature", nameAr: "الحرارة", nameEn: "Temperature", unit: "°C" },
  {
    key: "headCircumference",
    nameAr: "محيط الرأس",
    nameEn: "Head circumference",
    unit: "cm",
  },
];
function SetupSection({
  id,
  title,
  help,
  icon,
  children,
}: {
  id: string;
  title: string;
  help: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="wide setup-section"
      id={id}
      aria-labelledby={`${id}-title`}
    >
      <header className="setup-section-heading wide">
        <span className="setup-section-icon" aria-hidden="true">
          {icon}
        </span>
        <div>
          <h2 id={`${id}-title`}>{title}</h2>
          <p className="muted">{help}</p>
        </div>
      </header>
      {children}
    </section>
  );
}
export function Setup({
  onDone,
  development = false,
}: {
  onDone: (result: any) => void;
  development?: boolean;
}) {
  const { t, lang } = useApp();
  const ar = lang === "ar";
  const [days, setDays] = useState(() => workingDays());
  const [phones, setPhones] = useState(() => clinicPhones());
  const [file, setFile] = useState<File | null>(null);
  const uploaded = useRef<{ file: File; url: string } | null>(null);
  const [visitTypes, setVisitTypes] = useState(() => [newSetupVisitType(true)]);
  const [capacities, setCapacities] = useState(() => visitCapacityDrafts());
  const [portalCapacity, setPortalCapacity] = useState(() =>
    portalCapacityDrafts(),
  );
  const [requiredVitals, setRequiredVitals] = useState(
    measurements.map((field) => field.key),
  );
  const sections = [
    ["setup-identity", ar ? "هوية العيادة" : "Clinic identity"],
    ["setup-contact", ar ? "العنوان والتواصل" : "Address & contacts"],
    ["setup-hours", ar ? "مواعيد العمل" : "Working hours"],
    ["setup-visits", ar ? "أنواع الزيارة" : "Visit types"],
    ["setup-booking", ar ? "حدود الحجز" : "Booking limits"],
    ["setup-clinical", ar ? "القياسات المطلوبة" : "Required measurements"],
    ["setup-admin", ar ? "حساب المدير" : "Administrator account"],
  ];
  return (
    <div className="setup-page">
      <header className="setup-heading">
        <span className="setup-eyebrow">
          {ar
            ? "الخطوة الأولى لبدء العمل"
            : "Your first step to getting started"}
        </span>
        <h1>{t("setup")}</h1>
        <p className="muted">
          {ar
            ? "جهّز هوية عيادتك ومواعيدها وقواعد الحجز، ثم أنشئ حساب المدير."
            : "Set up your clinic identity, opening hours and booking rules, then create the administrator account."}
        </p>
      </header>
      <div className="setup-layout">
        <aside className="setup-outline">
          <strong>{ar ? "إعدادات العيادة" : "Clinic setup"}</strong>
          <nav
            aria-label={ar ? "أقسام إعداد العيادة" : "Clinic setup sections"}
          >
            {sections.map(([id, name], i) => (
              <a href={`#${id}`} key={id}>
                <span>{i + 1}</span>
                {name}
              </a>
            ))}
          </nav>
          <p className="muted small">
            {ar
              ? "يمكن تعديل بيانات العيادة وقواعد الحجز لاحقاً من الإعدادات."
              : "You can update clinic details and booking rules later in Settings."}
          </p>
        </aside>
        <CommandForm
          reset={false}
          className="setup-form"
          submitLabel={ar ? "حفظ وبدء العمل" : "Save and get started"}
          onSubmit={async (v) => {
            if (!development && !file)
              throw new Error(
                ar
                  ? "اختر صورة شعار العيادة قبل الحفظ"
                  : "Choose the clinic logo image before saving",
              );
            const configuredTypes = setupVisitTypeValue(visitTypes, lang);
            const contact = clinicContactValue(phones, v.mapsUrl, lang);
            const schedule = weeklyScheduleValue(days, lang);
            const dailyLimits = visitCapacityValue(
              capacities,
              days,
              visitTypes,
              lang,
            );
            const portalLimits = portalCapacityValue(
              portalCapacity,
              visitTypes,
              lang,
            );
            let logo =
              uploaded.current?.file === file ? uploaded.current.url : "";
            if (file && !logo) {
              logo = await uploadClinicLogo(file, true, v.token);
              uploaded.current = { file, url: logo };
            }
            return onDone(
              await api("/setup", "POST", {
                token: v.token,
                username: v.username,
                password: v.password,
                doctorName: v.doctorName,
                clinic: {
                  logo: logo || undefined,
                  nameAr: v.nameAr,
                  nameEn: v.nameEn,
                  sloganAr: v.sloganAr,
                  sloganEn: v.sloganEn,
                  specialtyAr: v.specialtyAr,
                  specialtyEn: v.specialtyEn,
                  physicianNameAr: v.doctorName,
                  physicianNameEn: v.physicianNameEn,
                  address: v.address,
                  addressEn: v.addressEn,
                  ...contact,
                },
                schedule: {
                  ...schedule,
                  dailyLimits,
                  portalLimits,
                  visitTypes: configuredTypes,
                },
                vitals: {
                  fields: [
                    {
                      key: "chiefComplaint",
                      nameAr: "الشكوى الرئيسية",
                      nameEn: "Chief complaint",
                      required: true,
                    },
                    ...measurements.map((field) => ({
                      ...field,
                      required: requiredVitals.includes(field.key),
                    })),
                  ],
                },
              }),
            );
          }}
        >
          <SetupSection
            id="setup-identity"
            title={sections[0][1]}
            help={
              ar
                ? "الاسم والشعار اللذان يظهران للمستخدمين وأولياء الأمور وفي مطبوعات العيادة."
                : "The name and logo shown to users and guardians and on clinic documents."
            }
            icon={<Building2 size={22} />}
          >
            <div className="wide setup-token">
              <Field
                name="token"
                label={ar ? "رمز الإعداد المحلي" : "Local setup token"}
                help={
                  ar
                    ? "انسخ رمز الإعداد الذي ظهر بعد اكتمال التثبيت."
                    : "Copy the setup token shown after installation."
                }
              />
            </div>
            <LogoPicker file={file} onChange={setFile} />
            <Field name="nameAr" label={t("clinicNameAr")} required />
            <Field name="nameEn" label={t("clinicNameEn")} required />
            <ClinicSloganFields />
            <ClinicSpecialtyFields required />
          </SetupSection>
          <SetupSection
            id="setup-contact"
            title={sections[1][1]}
            help={
              ar
                ? "ساعد المرضى وأولياء الأمور على الوصول إلى العيادة والتواصل معها."
                : "Help patients and guardians find and contact your clinic."
            }
            icon={<MapPin size={22} />}
          >
            <ClinicContactFields phones={phones} onPhonesChange={setPhones} />
          </SetupSection>
          <SetupSection
            id="setup-hours"
            title={sections[2][1]}
            help={
              ar
                ? "حدد أيام العمل ووقت الفتح والإغلاق لكل يوم."
                : "Choose working days and opening and closing times for each day."
            }
            icon={<Clock3 size={22} />}
          >
            <WeeklyHoursEditor days={days} onChange={setDays} />
          </SetupSection>
          <SetupSection
            id="setup-visits"
            title={sections[3][1]}
            help={
              ar
                ? "أضف أنواع الزيارات التي تقدمها العيادة، وحدد المدة والأجر لكل نوع."
                : "Add the visit types your clinic offers, with a duration and fees for each type."
            }
            icon={<Stethoscope size={22} />}
          >
            <SetupVisitTypeEditor types={visitTypes} onChange={setVisitTypes} />
          </SetupSection>
          <SetupSection
            id="setup-booking"
            title={sections[4][1]}
            help={
              ar
                ? "اضبط سعة العيادة وحدود الحجز المتاح لأولياء الأمور."
                : "Set clinic capacity and the booking limits available to guardians."
            }
            icon={<CalendarCheck size={22} />}
          >
            <WeeklyVisitCapacityEditor
              days={days}
              visitTypes={visitTypes}
              capacities={capacities}
              onChange={setCapacities}
            />
            <PortalCapacityEditor
              visitTypes={visitTypes}
              draft={portalCapacity}
              onChange={setPortalCapacity}
            />
          </SetupSection>
          <SetupSection
            id="setup-clinical"
            title={sections[5][1]}
            help={
              ar
                ? "حدد القياسات المطلوبة قبل بدء الزيارة."
                : "Choose the measurements required before a visit begins."
            }
            icon={<HeartPulse size={22} />}
          >
            <div className="wide setup-measurements">
              <h3>
                {ar
                  ? "القياسات المطلوبة قبل دخول غرفة الكشف"
                  : "Required measurements before entering the consultation room"}
              </h3>
              <p className="muted small">
                {ar
                  ? "كل القياسات محددة افتراضياً. ألغِ تحديد أي قياس غير مطلوب. الشكوى الرئيسية مطلوبة دائماً."
                  : "All measurements are selected by default. Uncheck any that are optional. Chief complaint is always required."}
              </p>
              <div className="check-row">
                {measurements.map(({ key }) => (
                  <label className="check" key={key}>
                    <input
                      type="checkbox"
                      checked={requiredVitals.includes(key)}
                      onChange={(e) =>
                        setRequiredVitals(
                          e.target.checked
                            ? [...requiredVitals, key]
                            : requiredVitals.filter((value) => value !== key),
                        )
                      }
                    />
                    {t(key)}
                  </label>
                ))}
              </div>
            </div>
          </SetupSection>
          <SetupSection
            id="setup-admin"
            title={sections[6][1]}
            help={
              ar
                ? "بيانات الطبيب وحساب الدخول الرئيسي لإدارة العيادة."
                : "The physician details and main account used to manage the clinic."
            }
            icon={<ShieldCheck size={22} />}
          >
            <Field name="doctorName" label={t("physicianNameAr")} required />
            <Field
              name="physicianNameEn"
              label={t("physicianNameEn")}
              required
            />
            <Field name="username" label={t("username")} required />
            <Field
              name="password"
              label={t("password")}
              type="password"
              required
              help={ar ? "12 حرفاً على الأقل." : "At least 12 characters."}
            />
          </SetupSection>
        </CommandForm>
      </div>
    </div>
  );
}
