import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ClipboardList,
  FileHeart,
  MessageCircle,
  ShieldCheck,
  Stethoscope,
  Users,
} from "lucide-react";
import { api, field, portalURL, type Row } from "./api";
import { ClinicContactDetails, ClinicSpecialty } from "./clinic-presentation";
import { Card, CommandForm, Field, useApp } from "./ui";
import "./portal-entry.css";

export function PortalEntry({
  portal,
  clinic,
  onLogin,
  onRegister,
}: {
  portal: "staff" | "guardian";
  clinic: Row;
  onLogin: (data: any) => void;
  onRegister: () => void;
}) {
  const { t, lang } = useApp();
  const [logoFailed, setLogoFailed] = useState(false);
  const arabic = lang === "ar";
  const guardian = portal === "guardian";
  const Arrow = arabic ? ArrowLeft : ArrowRight;
  const name = field(clinic, arabic ? "nameAr" : "nameEn") || t("systemName");
  const physician = field(
    clinic,
    arabic ? "physicianNameAr" : "physicianNameEn",
  );
  const otherPortal = guardian ? "staff" : "guardian";
  const features = guardian
    ? [
        {
          icon: CalendarDays,
          title: arabic ? "مواعيد طفلك" : "Your child’s appointments",
          body: arabic
            ? "اختر وقتًا متاحًا وتابع حجوزاتك."
            : "Choose an available time and follow your bookings.",
        },
        {
          icon: FileHeart,
          title: arabic ? "السجل الطبي" : "Medical records",
          body: arabic
            ? "السجلات الموقعة والنتائج التي راجعها الطبيب."
            : "Signed records and results reviewed by the doctor.",
        },
        {
          icon: MessageCircle,
          title: arabic ? "تواصل مع الفريق" : "Reach the clinic team",
          body: arabic
            ? "محادثات آمنة حول رعاية طفلك."
            : "Secure conversations about your child’s care.",
        },
      ]
    : [
        {
          icon: ClipboardList,
          title: arabic ? "الاستقبال والمواعيد" : "Reception and appointments",
          body: arabic
            ? "متابعة الحجوزات والحضور والانتظار."
            : "Follow bookings, attendance and the waiting queue.",
        },
        {
          icon: Stethoscope,
          title: arabic ? "رعاية وسجلات موثقة" : "Documented clinical care",
          body: arabic
            ? "السجل الطبي والمهام ونتائج الفحوصات."
            : "Medical records, tasks and test results.",
        },
        {
          icon: Users,
          title: arabic
            ? "عمل الفريق في مكان واحد"
            : "The team’s work in one place",
          body: arabic
            ? "أدوات عملك متاحة وفق صلاحيات حسابك."
            : "Your account’s permissions provide the tools for your work.",
        },
      ];

  return (
    <div className={`portal-entry portal-entry-${portal}`}>
      <div className="auth-page portal-entry-grid">
        <section
          className="auth-story portal-entry-story"
          aria-labelledby="portal-entry-title"
        >
          <div className="portal-clinic-identity">
            <span className="portal-clinic-mark">
              {clinic.logo && !logoFailed ? (
                <img
                  src={clinic.logo}
                  alt={arabic ? `شعار ${name}` : `${name} logo`}
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <Stethoscope size={28} aria-hidden="true" />
              )}
            </span>
            <div>
              <strong>{name}</strong>
              <ClinicSpecialty clinic={clinic} lang={lang} />
            </div>
          </div>
          <span className="portal-entry-kicker">{t(portal)}</span>
          <h1 id="portal-entry-title">
            {guardian
              ? arabic
                ? "رعاية طفلك، أقرب إليك"
                : "Your child’s care, closer to you"
              : arabic
                ? "ابدأ يومك في العيادة"
                : "Start your clinic day"}
          </h1>
          <p className="portal-entry-description">
            {guardian
              ? arabic
                ? "من الموعد إلى المتابعة، كل ما يخص رعاية طفلك في حسابك."
                : "From appointments to follow-up, your child’s care is together in your account."
              : arabic
                ? "ادخل إلى مساحة عملك لمتابعة رعاية الأطفال والتنسيق مع فريق العيادة."
                : "Open your workspace to follow children’s care and coordinate with the clinic team."}
          </p>
          {physician && <p className="portal-entry-physician">{physician}</p>}
          <div className="portal-feature-list">
            {features.map((feature) => (
              <div key={feature.title}>
                <span>
                  <feature.icon size={21} aria-hidden="true" />
                </span>
                <div>
                  <h2>{feature.title}</h2>
                  <p>{feature.body}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
        <Card className="auth-card portal-login-card" title={t("login")}>
          <span className="portal-login-icon">
            <ShieldCheck size={26} aria-hidden="true" />
          </span>
          <p className="portal-login-intro">
            {guardian
              ? arabic
                ? "أهلًا بعودتك. ادخل إلى حساب ولي الأمر."
                : "Welcome back. Sign in to your guardian account."
              : arabic
                ? "استخدم حساب فريق العيادة الخاص بك."
                : "Use your individual clinic staff account."}
          </p>
          <CommandForm
            reset={false}
            submitLabel={t("login")}
            onSubmit={async (values) =>
              onLogin(await api(`/${portal}/auth/login`, "POST", values))
            }
          >
            <Field name="username" label={t("username")} required />
            <Field
              name="password"
              label={t("password")}
              type="password"
              required
            />
          </CommandForm>
          {guardian && (
            <div className="portal-register-prompt">
              <p>
                {arabic
                  ? "تستخدم البوابة للمرة الأولى؟"
                  : "Using the portal for the first time?"}
              </p>
              <button className="link-button" onClick={onRegister}>
                {t("register")}
                <Arrow size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          <p className="portal-account-help">
            {arabic
              ? "للمساعدة في الدخول أو استعادة حسابك، تواصل مع العيادة."
              : "Contact the clinic for help signing in or recovering your account."}
          </p>
        </Card>
      </div>
      <div className="portal-entry-support">
        <section aria-labelledby="portal-contact-title">
          <h2 id="portal-contact-title">
            {arabic ? "التواصل مع العيادة" : "Contact the clinic"}
          </h2>
          <ClinicContactDetails clinic={clinic} lang={lang} />
        </section>
        <section
          className="portal-entry-help"
          aria-labelledby="portal-help-title"
        >
          <h2 id="portal-help-title">
            {guardian
              ? arabic
                ? "قبل استخدام خدمات طفلك"
                : "Before using your child’s services"
              : arabic
                ? "حسابك ومساحة عملك"
                : "Your account and workspace"}
          </h2>
          <p>
            {guardian
              ? arabic
                ? "بعد إنشاء الحساب، يتحقق الفريق من الهوية وصلة القرابة في العيادة لربط الطفل وإتاحة الحجز والسجلات."
                : "After registration, the team verifies identity and relationship at the clinic to link your child and enable booking and records."
              : arabic
                ? "تصدر إدارة العيادة حسابات الفريق. إذا كانت كلمة مرورك مؤقتة فستستبدلها عند الدخول."
                : "The clinic administrator issues staff accounts. You will replace a temporary password after signing in."}
          </p>
          <a href={portalURL(clinic, otherPortal)}>
            <Users size={16} aria-hidden="true" />
            {t(otherPortal)}
            <Arrow size={15} aria-hidden="true" />
          </a>
        </section>
      </div>
    </div>
  );
}
