import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Baby,
  BriefcaseMedical,
  CalendarDays,
  Clock3,
  HeartPulse,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
} from "lucide-react";
import { field, portalURL, type Row } from "./api";
import { useApp } from "./ui";
import {
  ClinicContactDetails,
  ClinicSpecialty,
  ClinicWeeklyHours,
} from "./clinic-presentation";

function ClinicMark({
  src,
  name,
  arabic,
}: {
  src?: string;
  name: string;
  arabic: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="landing-clinic-mark">
      {src && !failed ? (
        <img
          src={src}
          alt={arabic ? `شعار ${name}` : `${name} logo`}
          onError={() => setFailed(true)}
        />
      ) : (
        <Stethoscope size={34} aria-hidden="true" />
      )}
    </div>
  );
}

export function Landing({ clinic }: { clinic: Row }) {
  const { lang, t } = useApp();
  const [guardianTooltipOpen, setGuardianTooltipOpen] = useState(false);
  useEffect(() => {
    if (!guardianTooltipOpen) return;
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setGuardianTooltipOpen(false);
    };
    document.addEventListener("keydown", dismissOnEscape);
    return () => document.removeEventListener("keydown", dismissOnEscape);
  }, [guardianTooltipOpen]);
  const arabic = lang === "ar";
  const name = field(clinic, arabic ? "nameAr" : "nameEn") || t("systemName");
  const slogan = field(clinic, arabic ? "sloganAr" : "sloganEn").trim();
  const specialty = field(clinic, arabic ? "specialtyAr" : "specialtyEn");
  const services = (clinic.services || []).filter(
    (service: Row) =>
      service.enabled && field(service, arabic ? "nameAr" : "nameEn"),
  );
  const schedule = clinic.schedule || {};
  const hasHours = !!(schedule.weeklyHours?.length || schedule.days?.length);
  const hasContact = !!(
    clinic.address ||
    clinic.addressEn ||
    clinic.phone ||
    clinic.phones?.some(
      (phone: Row) => typeof phone?.number === "string" && phone.number.trim(),
    ) ||
    clinic.mapsUrl
  );
  const Arrow = arabic ? ArrowLeft : ArrowRight;
  return (
    <div className="landing">
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-intro">
          <p className="landing-welcome">
            {arabic ? "أهلًا بكم في عيادتنا" : "Welcome to our clinic"}
          </p>
          {slogan && <p className="landing-slogan">{slogan}</p>}
          <div className="landing-identity">
            <ClinicMark
              key={clinic.logo || "fallback"}
              src={clinic.logo}
              name={name}
              arabic={arabic}
            />
            <div className="landing-clinic-heading">
              <h1 id="landing-title">{name}</h1>
              {specialty && <ClinicSpecialty clinic={clinic} lang={lang} />}
            </div>
          </div>
          <p className="landing-description">
            <span>
              {arabic
                ? "رعاية المرضى وإدارة العيادة، في مكان واحد."
                : "Patient care and clinic management, in one place."}
            </span>
            <span>
              {arabic
                ? "بوابة لأولياء الأمور وفريق العيادة لمتابعة المواعيد والسجلات الطبية والتواصل بأمان."
                : "A portal for guardians and clinic staff to manage appointments, medical records and secure communication."}
            </span>
          </p>
          <div className="hero-actions landing-actions">
            {clinic.guardianPortalEnabled === true ? (
              <a
                className="primary button"
                href={portalURL(clinic, "guardian")}
              >
                {t("guardian")}
                <Arrow size={19} aria-hidden="true" />
              </a>
            ) : (
              <span
                className="landing-guardian-entry"
                onMouseEnter={() => setGuardianTooltipOpen(true)}
                onMouseLeave={() => setGuardianTooltipOpen(false)}
              >
                <span
                  className="landing-guardian-control"
                  role="button"
                  tabIndex={0}
                  aria-label={t("guardian")}
                  aria-disabled="true"
                  aria-describedby="landing-guardian-availability"
                  onFocus={() => setGuardianTooltipOpen(true)}
                  onBlur={() => setGuardianTooltipOpen(false)}
                >
                  <button
                    className="primary button"
                    type="button"
                    disabled
                    aria-hidden="true"
                  >
                    {t("guardian")}
                    <Arrow size={19} aria-hidden="true" />
                  </button>
                </span>
                <span
                  id="landing-guardian-availability"
                  className="landing-guardian-tooltip"
                  role="tooltip"
                  hidden={!guardianTooltipOpen}
                >
                  {arabic ? "غير متاح" : "Unavailable"}
                </span>
              </span>
            )}
            <a className="button" href={portalURL(clinic, "staff")}>
              <Users size={18} aria-hidden="true" />
              {t("staff")}
            </a>
          </div>
          <p className="landing-account-note">
            <ShieldCheck size={16} aria-hidden="true" />
            {arabic
              ? "اختر البوابة المناسبة للدخول إلى الخدمات المتاحة لحسابك."
              : "Choose your portal to access the services available to your account."}
          </p>
        </div>
        <div className="landing-illustration" aria-hidden="true">
          <div className="landing-halo" />
          <span className="landing-floating-icon landing-float-baby">
            <Baby size={30} />
          </span>
          <span className="landing-floating-icon landing-float-calendar">
            <CalendarDays size={25} />
          </span>
          <span className="landing-floating-icon landing-float-heart">
            <HeartPulse size={24} />
          </span>
          <div className="landing-care-tile">
            <span className="landing-care-heart">
              <HeartPulse size={76} strokeWidth={1.6} />
            </span>
            <span className="landing-care-caption">
              {arabic ? "رعاية تبدأ بالاهتمام" : "Care begins with attention"}
            </span>
            <span className="landing-care-line" />
          </div>
          <Sparkles className="landing-sparkle" size={22} />
        </div>
      </section>

      {(hasContact || hasHours) && (
        <div className="landing-details">
          {hasContact && (
            <section
              className="landing-panel landing-contact-panel"
              aria-labelledby="landing-contact-title"
            >
              <div className="landing-panel-heading">
                <span className="landing-panel-icon">
                  <MapPin size={22} aria-hidden="true" />
                </span>
                <div>
                  <h2 id="landing-contact-title">
                    {arabic ? "التواصل وزيارة العيادة" : "Contact & location"}
                  </h2>
                  <p>
                    {arabic
                      ? "يسعد فريق العيادة بمساعدتك."
                      : "Our clinic team is here to help."}
                  </p>
                </div>
              </div>
              <ClinicContactDetails
                clinic={clinic}
                lang={lang}
                mapsBesideAddress
              />
            </section>
          )}
          {hasHours && (
            <div className="landing-panel landing-hours-panel">
              <span className="landing-panel-icon">
                <Clock3 size={22} aria-hidden="true" />
              </span>
              <ClinicWeeklyHours
                clinic={clinic}
                lang={lang}
                description={
                  arabic
                    ? "تعرّف على أيام العمل وأوقات استقبال الأطفال في العيادة."
                    : "See the clinic’s working days and hours for children’s visits."
                }
              />
            </div>
          )}
        </div>
      )}

      {services.length > 0 && (
        <section
          className="landing-panel landing-services"
          aria-labelledby="landing-services-title"
        >
          <div className="landing-panel-heading">
            <span className="landing-panel-icon">
              <BriefcaseMedical size={22} aria-hidden="true" />
            </span>
            <div>
              <h2 id="landing-services-title">
                {arabic ? "خدمات العيادة" : "Clinic services"}
              </h2>
              <p>
                {arabic
                  ? "تعرّف على خدمات العيادة لرعاية طفلك ومتابعة صحته."
                  : "Explore clinic services to care for your child and monitor their health."}
              </p>
            </div>
          </div>
          <ul>
            {services.map((service: Row, index: number) => (
              <li key={index}>
                <Stethoscope size={18} aria-hidden="true" />
                {field(service, arabic ? "nameAr" : "nameEn")}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        className="landing-benefits"
        aria-labelledby="landing-benefits-title"
      >
        <div className="landing-section-heading">
          <span className="landing-kicker">
            {arabic ? "بوابة ولي الأمر" : "The guardian portal"}
          </span>
          <h2 id="landing-benefits-title">
            {arabic
              ? "رعاية طفلك، بخطوات أسهل"
              : "A simpler way to follow your child’s care"}
          </h2>
          <p>
            {arabic
              ? "كل ما يخص رعاية طفلك، في مكان واحد."
              : "Your child’s care, in one place."}
          </p>
          <p>
            {arabic
              ? "تابع المواعيد والسجلات الطبية وتواصل مع فريق العيادة بأمان."
              : "Manage appointments, view medical records and securely contact the clinic team."}
          </p>
          <p>
            {arabic
              ? "تابع رعاية طفلك من خلال حسابك."
              : "Follow your child’s care through your account."}
          </p>
        </div>
        <div className="landing-benefit-grid">
          {[
            {
              icon: CalendarDays,
              title: arabic ? "مواعيد واضحة" : "Clear appointments",
              body: arabic
                ? "اختر من المواعيد المتاحة للعيادة وتابع حجوزاتك من حسابك."
                : "Choose from the clinic’s available time slots and follow your bookings in your account.",
            },
            {
              icon: Stethoscope,
              title: arabic ? "سجل طبي منظم" : "Organized medical records",
              body: arabic
                ? "اطّلع على السجلات المحفوظة ونتائج الفحوص في مكان واحد."
                : "View saved records and test results in one place.",
            },
            {
              icon: MessageCircle,
              title: arabic ? "تواصل آمن" : "Secure communication",
              body: arabic
                ? "تواصل مع فريق العيادة من خلال حسابك المتحقق."
                : "Contact the clinic team through your verified account.",
            },
          ].map((benefit) => (
            <article className="landing-benefit" key={benefit.title}>
              <span className="landing-benefit-icon">
                <benefit.icon size={23} aria-hidden="true" />
              </span>
              <h3>{benefit.title}</h3>
              <p>{benefit.body}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
