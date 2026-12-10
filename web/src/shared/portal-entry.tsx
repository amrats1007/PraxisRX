import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ClipboardList,
  FileHeart,
  Hospital,
  MessagesSquare,
  ShieldCheck,
  Stethoscope,
  Users,
} from "lucide-react";
import { api, ApiError, field, type Row } from "./api";
import { ClinicSpecialty } from "../clinic-settings/clinic-presentation";
import { Card, CommandForm, Field, useApp } from "./ui";
import { PortalGuide } from "../guardian/portal-guide";
import "./portal-entry.css";

export function GuardianPortalUnavailable() {
  const { lang } = useApp();
  const ar = lang === "ar";
  return (
    <div className="auth-page">
      <Card
        title={
          ar
            ? "بوابة ولي الأمر غير متاحة حاليًا"
            : "Guardian portal is currently unavailable"
        }
      >
        <p>
          {ar
            ? "يرجى التواصل مع العيادة عند الحاجة إلى المساعدة."
            : "Please contact the clinic if you need assistance."}
        </p>
        <a className="button" href="/">
          {ar ? "العودة إلى الصفحة الرئيسية" : "Back to Homepage"}
        </a>
      </Card>
    </div>
  );
}

export function PortalEntry({
  portal,
  clinic,
  onLogin,
  onRegister,
  signUp,
}: {
  portal: "staff" | "guardian";
  clinic: Row;
  onLogin: (data: any) => void;
  onRegister: () => void;
  /** Guardian sign-up, shown in place of the sign-in card's contents so the
   * rest of the portal page stays as it is. */
  signUp?: ReactNode;
}) {
  const { t, lang } = useApp();
  const [logoFailed, setLogoFailed] = useState(false);
  const arabic = lang === "ar";
  const guardian = portal === "guardian";
  const signingUp = Boolean(signUp);
  const Arrow = arabic ? ArrowLeft : ArrowRight;
  const BackArrow = arabic ? ArrowRight : ArrowLeft;
  const name = field(clinic, arabic ? "nameAr" : "nameEn") || t("systemName");
  const features = guardian
    ? [
        {
          icon: CalendarDays,
          title: arabic ? "مواعيد المريض" : "The Patient’s Appointments",
          body: arabic
            ? "اختر وقتًا متاحًا وتابع حجوزاتك."
            : "Choose an available time and follow your bookings.",
        },
        {
          icon: FileHeart,
          title: arabic ? "السجل الطبي" : "Medical Records",
          body: arabic
            ? "السجلات المحفوظة ونتائج الفحوصات."
            : "Saved records and test results.",
        },
        ...(clinic.guardianMessagesEnabled === false
          ? []
          : [
              {
                icon: MessagesSquare,
                title: arabic ? "الرسائل" : "Messages",
                body: arabic
                  ? "تواصل مع العيادة وتابع ردودها."
                  : "Contact the clinic and follow its replies.",
              },
            ]),
      ]
    : [
        {
          icon: ClipboardList,
          title: arabic ? "الاستقبال والمواعيد" : "Reception and Appointments",
          body: arabic
            ? "متابعة الحجوزات والحضور والانتظار."
            : "Follow bookings, attendance and the waiting queue.",
        },
        {
          icon: Stethoscope,
          title: arabic ? "رعاية وسجلات طبية" : "Care and Medical Records",
          body: arabic
            ? "السجل الطبي ونتائج الفحوصات."
            : "Medical records and test results.",
        },
        {
          icon: Users,
          title: arabic
            ? "عمل الفريق في مكان واحد"
            : "The Team’s Work in One Place",
          body: arabic
            ? "أدوات عملك متاحة وفق صلاحيات حسابك."
            : "Your account’s permissions provide the tools for your work.",
        },
      ];

  return (
    <div className={`portal-entry portal-entry-${portal}`}>
      <a className="portal-entry-home" href="/">
        <BackArrow size={16} aria-hidden="true" />
        {arabic ? "العودة إلى الصفحة الرئيسية" : "Back to Homepage"}
      </a>
      <div
        className={`auth-page portal-entry-grid${signingUp ? " portal-entry-signup" : ""}`}
      >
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
                <Hospital size={34} aria-hidden="true" />
              )}
            </span>
            <div>
              <strong>{name}</strong>
              <ClinicSpecialty clinic={clinic} lang={lang} />
            </div>
          </div>
          <span className="portal-entry-kicker">{t(portal)}</span>
          <h1 id="portal-entry-title">
            <span className="portal-entry-full-title">
              {guardian
                ? arabic
                  ? "رعاية المريض، أقرب إليك"
                  : "The Patient’s Care, Closer to You"
                : arabic
                  ? "ابدأ يومك في العيادة"
                  : "Start Your Clinic Day"}
            </span>
            <span className="portal-entry-short-title">{t(portal)}</span>
          </h1>
          <p className="portal-entry-description">
            {guardian
              ? arabic
                ? "من الموعد إلى المتابعة، كل ما يخص رعاية المريض في حسابك."
                : "From appointments to follow-up, all of the patient’s care is in your account."
              : arabic
                ? "ادخل إلى مساحة عملك لمتابعة رعاية المرضى والتنسيق مع فريق العيادة."
                : "Open your workspace to follow patients’ care and coordinate with the clinic team."}
          </p>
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
        <Card
          className={`auth-card portal-login-card${signingUp ? " portal-signup-card" : ""}`}
        >
          {signUp || (
            <>
              <div className="portal-login-heading">
                <span className="portal-login-icon">
                  <ShieldCheck size={26} aria-hidden="true" />
                </span>
                <div>
                  <h2>{t("login")}</h2>
                  <p className="portal-login-intro">
                    {guardian
                      ? arabic
                        ? "أهلًا بعودتك. ادخل إلى حساب ولي الأمر."
                        : "Welcome back. Sign in to your guardian account."
                      : arabic
                        ? "استخدم حساب فريق العيادة الخاص بك."
                        : "Use your individual clinic staff account."}
                  </p>
                </div>
              </div>
              <CommandForm
                submitAction="login"
                reset={false}
                notifySuccess={false}
                errorMode="toast"
                errorPosition="after-fields"
                errorFields={(failure) =>
                  failure instanceof ApiError &&
                  failure.code === "invalid_credentials"
                    ? ["username", "password"]
                    : []
                }
                submitLabel={t("login")}
                onSubmit={async (values) =>
                  onLogin(await api(`/${portal}/auth/login`, "POST", values))
                }
              >
                <Field
                  name="username"
                  autoComplete="username"
                  label={t("username")}
                  required
                />
                <Field
                  autoComplete="current-password"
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
            </>
          )}
        </Card>
        {/* The sign-up card is far taller than the clinic story, so the guide
            moves up beside it, into the story's column (portal-entry.css). */}
        {signingUp && <PortalGuide portal={portal} />}
      </div>
      {!signingUp && <PortalGuide portal={portal} />}
    </div>
  );
}
