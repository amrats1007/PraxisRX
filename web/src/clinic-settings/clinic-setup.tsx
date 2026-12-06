import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Building2,
  KeyRound,
  MapPin,
  Clock3,
  Settings,
  Stethoscope,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import { api } from "../shared/api";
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
import { CommandForm, Field, useApp } from "../shared/ui";
import {
  ClinicServiceFields,
  type ClinicServiceDraft,
} from "./clinic-service-fields";
import "./clinic-setup.css";
import { ClinicEmailFields } from "./clinic-email-fields";
import { clinicEmailValue } from "./clinic-email";
import { PageHeading } from "../shared/page-heading";
import {
  WorkflowModeChoice,
  type WorkflowModeValue,
} from "../workspaces/workflow-mode-choice";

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
}: {
  onDone: (result: any) => void;
  development?: boolean;
}) {
  const { t, lang } = useApp();
  const ar = lang === "ar";
  const [days, setDays] = useState(() => workingDays());
  const [phones, setPhones] = useState(() => clinicPhones());
  const [emails, setEmails] = useState([""]);
  const [services, setServices] = useState<ClinicServiceDraft[]>([]);
  const [workflowMode, setWorkflowMode] =
    useState<WorkflowModeValue>("separate");
  const [file, setFile] = useState<File | null>(null);
  const [activeSection, setActiveSection] = useState("setup-identity");
  const page = useRef<HTMLDivElement>(null);
  const uploaded = useRef<{ file: File; url: string } | null>(null);
  useEffect(() => {
    const elements = Array.from(
      page.current!.querySelectorAll<HTMLElement>(".setup-section"),
    );
    let frame = 0;
    const updateActiveSection = () => {
      frame = 0;
      // Follow the section being read near the top, including tall sections
      // whose headings have already scrolled out of view.
      const readingLine = Math.min(window.innerHeight * 0.3, 200);
      let current = elements[0].id;
      for (const element of elements) {
        if (element.getBoundingClientRect().top <= readingLine)
          current = element.id;
      }
      const documentHeight = document.documentElement.scrollHeight;
      if (
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >= documentHeight - 1
      )
        current = elements[elements.length - 1].id;
      setActiveSection(current);
    };
    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(updateActiveSection);
    };
    const observer = new ResizeObserver(scheduleUpdate);
    elements.forEach((element) => observer.observe(element));
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    updateActiveSection();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, []);
  const sections = [
    ["setup-token", ar ? "رمز الإعداد المحلي" : "Local Setup Token"],
    ["setup-identity", ar ? "هوية العيادة" : "Clinic Identity"],
    ["setup-contact", ar ? "العنوان والتواصل" : "Address & Contacts"],
    ["setup-hours", ar ? "مواعيد العمل" : "Working Hours"],
    ["setup-services", ar ? "خدمات العيادة" : "Clinic Services"],
    ["setup-workflow", ar ? "طريقة العمل" : "Workflow Mode"],
    ["setup-admin", ar ? "حساب المدير" : "Administrator Account"],
  ];
  return (
    <div className="setup-page" ref={page}>
      <PageHeading
        className="setup-heading"
        Icon={Settings}
        title={t("setup")}
        eyebrow={
          <span className="setup-eyebrow">
            {ar
              ? "الخطوة الأولى لبدء العمل"
              : "Your first step to getting started"}
          </span>
        }
        description={
          ar
            ? "جهّز هوية عيادتك ومواعيدها، ثم أنشئ حساب المدير."
            : "Set up your clinic identity and opening hours, then create the administrator account."
        }
      />
      <div className="setup-layout">
        <aside className="setup-outline">
          <strong>{ar ? "إعدادات العيادة" : "Clinic Setup"}</strong>
          <nav
            aria-label={ar ? "أقسام إعداد العيادة" : "Clinic Setup Sections"}
          >
            {sections.map(([id, name], i) => (
              <a
                href={`#${id}`}
                key={id}
                aria-current={activeSection === id ? "step" : undefined}
              >
                <span>{i + 1}</span>
                {name}
              </a>
            ))}
          </nav>
          <p className="muted small">
            {ar
              ? "بعد إنشاء العيادة، أضف أنواع الزيارة وحدود الحجز والقياسات المطلوبة من إعدادات العيادة."
              : "After creating the clinic, add visit types, booking limits and required measurements in clinic Settings."}
          </p>
        </aside>
        <CommandForm
          submitAction="save"
          reset={false}
          errorMode="toast"
          className="setup-form"
          submitLabel={ar ? "حفظ وبدء العمل" : "Save and Get Started"}
          onSubmit={async (v) => {
            const contact = clinicContactValue(phones, v.mapsUrl, lang);
            const emailContact = clinicEmailValue(emails, lang);
            const schedule = weeklyScheduleValue(days, lang);
            const clinicServices = services.map(
              ({ nameAr, nameEn, enabled }) => {
                if (!nameAr.trim() || !nameEn.trim())
                  throw new Error(
                    ar
                      ? "أدخل اسم كل خدمة بالعربية والإنجليزية، أو احذف الخدمة لإكمال الإعداد بدونها."
                      : "Enter each service name in Arabic and English, or remove the service to continue without it.",
                  );
                return {
                  nameAr: nameAr.trim(),
                  nameEn: nameEn.trim(),
                  enabled,
                };
              },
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
                phone: v.administratorPhone.trim() || undefined,
                email: v.administratorEmail.trim() || undefined,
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
                  ...emailContact,
                  services: clinicServices.length ? clinicServices : undefined,
                },
                schedule,
                workflowMode,
              }),
            );
          }}
        >
          <SetupSection
            id="setup-token"
            title={sections[0][1]}
            help={
              ar
                ? "أدخل الرمز الذي ظهر بعد اكتمال التثبيت لإثبات التثبيت المحلي."
                : "Enter the token shown after installation to verify the local setup."
            }
            icon={<KeyRound size={22} />}
          >
            <div className="wide setup-token">
              <Field
                name="token"
                label={ar ? "رمز الإعداد المحلي" : "Local Setup Token"}
                help={
                  ar
                    ? "انسخ رمز الإعداد الذي ظهر بعد اكتمال التثبيت."
                    : "Copy the setup token shown after installation."
                }
              />
            </div>
          </SetupSection>
          <SetupSection
            id="setup-identity"
            title={sections[1][1]}
            help={
              ar
                ? "الاسم والشعار اللذان يظهران للمستخدمين وأولياء الأمور وفي مطبوعات العيادة."
                : "The name and logo shown to users and guardians and on clinic documents."
            }
            icon={<Building2 size={22} />}
          >
            <LogoPicker file={file} onChange={setFile} />
            <Field name="nameAr" label={t("clinicNameAr")} required />
            <Field name="nameEn" label={t("clinicNameEn")} required />
            <ClinicSloganFields />
            <ClinicSpecialtyFields required />
          </SetupSection>
          <SetupSection
            id="setup-contact"
            title={sections[2][1]}
            help={
              ar
                ? "ساعد المرضى وأولياء الأمور على الوصول إلى العيادة والتواصل معها."
                : "Help patients and guardians find and contact your clinic."
            }
            icon={<MapPin size={22} />}
          >
            <ClinicContactFields phones={phones} onPhonesChange={setPhones} />
            <ClinicEmailFields emails={emails} onChange={setEmails} />
          </SetupSection>
          <SetupSection
            id="setup-hours"
            title={sections[3][1]}
            help={
              ar
                ? "حدد أيام العمل ووقت الفتح والإغلاق لكل يوم."
                : "Choose working days and opening and closing times for each day."
            }
            icon={<Clock3 size={22} />}
          >
            <WeeklyHoursEditor
              days={days}
              onChange={setDays}
              showHeading={false}
            />
          </SetupSection>
          <SetupSection
            id="setup-services"
            title={sections[4][1]}
            help={
              ar
                ? "يمكنك إضافة الخدمات التي تقدمها العيادة الآن، أو تركها فارغة وإضافتها لاحقًا من إعدادات العيادة."
                : "Add the services your clinic offers now, or leave this empty and add them later in clinic Settings."
            }
            icon={<Stethoscope size={22} />}
          >
            <ClinicServiceFields services={services} onChange={setServices} />
          </SetupSection>
          <SetupSection
            id="setup-workflow"
            title={sections[5][1]}
            help={
              ar
                ? "اختر طريقة عمل فريق العيادة. يمكنك تغييرها لاحقًا من «سير العمل والسياسات» في مساحة الإدارة."
                : "Choose how the clinic team works. You can change it later from Workflow & Policies in Administration."
            }
            icon={<Workflow size={22} />}
          >
            <WorkflowModeChoice
              value={workflowMode}
              onChange={setWorkflowMode}
              ar={ar}
            />
          </SetupSection>
          <SetupSection
            id="setup-admin"
            title={sections[6][1]}
            help={
              ar
                ? "بيانات المدير وحساب الدخول الرئيسي بصلاحيات كاملة لجميع مساحات العمل."
                : "Administrator details and the primary account with full access to all staff workspaces."
            }
            icon={<ShieldCheck size={22} />}
          >
            <Field
              name="doctorName"
              label={ar ? "الاسم بالعربية" : "Name in Arabic"}
              required
            />
            <Field
              name="physicianNameEn"
              label={ar ? "الاسم بالانجليزية" : "Name in English"}
              required
            />
            <Field
              name="administratorPhone"
              label={ar ? "رقم الهاتف" : "Phone Number"}
              type="tel"
              dir="ltr"
              autoComplete="tel"
            />
            <Field
              name="administratorEmail"
              label={ar ? "البريد الإلكتروني" : "Email"}
              type="email"
              dir="ltr"
              autoComplete="email"
              maxLength={254}
            />
            <Field name="username" label={t("username")} required />
            <Field
              name="password"
              label={t("password")}
              type="password"
              required
              help={ar ? "6 أحرف على الأقل." : "At least 6 characters."}
            />
          </SetupSection>
        </CommandForm>
      </div>
    </div>
  );
}
