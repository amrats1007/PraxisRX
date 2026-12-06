import {
  Clock3,
  Mail,
  MapPinned,
  MessageCircle,
  Phone,
  PhoneCall,
  Send,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import { field, type Row } from "../shared/api";
import { westernDigits, type Lang } from "../shared/i18n";
import { displayPhone } from "../shared/phone-number";

type ClinicProps = { clinic: Row; lang: Lang };

const phoneIcons: Record<string, LucideIcon> = {
  mobile: Smartphone,
  landline: Phone,
  whatsapp: MessageCircle,
  telegram: Send,
  other: PhoneCall,
};

export function phoneTarget(number: string, kind: string): string | undefined {
  const ascii = westernDigits(number).trim();
  if (!/^\+?[\d \u00a0().-]+$/.test(ascii)) return;
  let normalized = ascii.replace(/[\s().-]/g, "");
  if (normalized.startsWith("00")) normalized = "+" + normalized.slice(2);
  if (!/^\+?\d{3,15}$/.test(normalized)) return;
  const international = normalized.replace(/^\+/, "");
  if (/^[1-9]\d{6,14}$/.test(international)) {
    if (kind === "whatsapp") return "https://wa.me/" + international;
    if (kind === "telegram") return "https://t.me/+" + international;
  }
  return "tel:" + normalized;
}

export function mapsTarget(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return;
  try {
    const url = new URL(value.trim());
    if (url.protocol === "https:" && !url.username && !url.password)
      return url.href;
  } catch {
    return;
  }
}

export function ClinicSpecialty({ clinic, lang }: ClinicProps) {
  return (
    <span className="clinic-specialty clinic-multiline">
      {field(clinic, lang === "ar" ? "specialtyAr" : "specialtyEn")}
    </span>
  );
}

/** The clinic's phone numbers, falling back to its single legacy number. */
export function clinicPhoneList(clinic: Row): Row[] {
  const configured = Array.isArray(clinic.phones)
    ? clinic.phones.filter(
        (phone: Row) =>
          typeof phone?.number === "string" && phone.number.trim(),
      )
    : [];
  return configured.length
    ? configured
    : clinic.phone
      ? [{ number: String(clinic.phone), kind: "other" }]
      : [];
}

/** The clinic's first contact email, when it looks like an address. */
/** The clinic's contact emails that look like addresses, without repeats. */
export function clinicEmails(clinic: Row): string[] {
  const emails = Array.isArray(clinic.emails) ? clinic.emails : [];
  const valid = [...emails, clinic.email]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
  return [...new Set(valid)];
}

/** The clinic's first contact email, for a single email action. */
export function clinicEmail(clinic: Row): string | undefined {
  return clinicEmails(clinic)[0];
}

/** Every clinic email as more contact lines, styled like the phone lines. */
export function ClinicEmail({ clinic, lang }: ClinicProps) {
  const emails = clinicEmails(clinic);
  if (!emails.length) return null;
  return (
    <ul className="clinic-phones clinic-email">
      {emails.map((email) => (
        <li className="clinic-multiline" key={email}>
          <a href={"mailto:" + email}>
            <span className="clinic-phone-label">
              <Mail className="clinic-phone-icon" aria-hidden="true" />
              <span className="clinic-phone-text">
                {lang === "ar" ? "البريد الإلكتروني" : "Email"}
              </span>
            </span>
            <span className="clinic-phone-divider" aria-hidden="true">
              {" "}
              ·{" "}
            </span>
            <bdi dir="ltr">{email}</bdi>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ClinicPhones({ clinic, lang }: ClinicProps) {
  const phones = clinicPhoneList(clinic);
  const kinds: Record<string, string> =
    lang === "ar"
      ? {
          mobile: "محمول",
          landline: "أرضي",
          whatsapp: "واتساب",
          telegram: "تليجرام",
          other: "هاتف",
        }
      : {
          mobile: "Mobile",
          landline: "Landline",
          whatsapp: "WhatsApp",
          telegram: "Telegram",
          other: "Phone",
        };
  if (!phones.length) return null;
  return (
    <ul className="clinic-phones">
      {phones.map((phone, index) => {
        const href = phoneTarget(phone.number, phone.kind);
        const Icon = phoneIcons[phone.kind] || phoneIcons.other;
        const kind = kinds[phone.kind] || kinds.other;
        const description =
          field(phone, lang === "ar" ? "labelAr" : "labelEn").trim() ||
          field(phone, "label").trim();
        const content = (
          <>
            <span className="clinic-phone-label">
              <Icon className="clinic-phone-icon" aria-hidden="true" />
              <span className="clinic-phone-text">
                {kind}
                {description && (
                  <>
                    {" · "}
                    <span dir="auto">{description}</span>
                  </>
                )}
              </span>
            </span>
            <span className="clinic-phone-divider" aria-hidden="true">
              {" "}
              ·{" "}
            </span>
            <bdi dir="ltr">{displayPhone(phone.number)}</bdi>
          </>
        );
        return (
          <li className="clinic-multiline" key={index}>
            {href ? (
              <a
                href={href}
                {...(href.startsWith("https:")
                  ? { target: "_blank", rel: "noopener noreferrer" }
                  : {})}
              >
                {content}
              </a>
            ) : (
              <span>{content}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ClinicContactDetails({
  clinic,
  lang,
  showMaps = true,
  mapsBesideAddress = false,
  mapsBelowAddress = false,
  showEmail = false,
}: ClinicProps & {
  showMaps?: boolean;
  mapsBesideAddress?: boolean;
  mapsBelowAddress?: boolean;
  showEmail?: boolean;
}) {
  const maps = showMaps ? mapsTarget(clinic.mapsUrl) : undefined;
  const address =
    lang === "en"
      ? clinic.addressEn || clinic.address
      : clinic.address || clinic.addressEn;
  const addressDetails = address && (
    <address className="clinic-address clinic-multiline">{address}</address>
  );
  const mapLink = maps && (
    <a
      className="clinic-map-link"
      href={maps}
      target="_blank"
      rel="noopener noreferrer"
    >
      {(mapsBesideAddress || mapsBelowAddress) && (
        <MapPinned size={18} aria-hidden="true" />
      )}
      {lang === "ar" ? "عرض موقع العيادة" : "View Clinic Location"}
    </a>
  );
  return (
    <div className="clinic-contact-details">
      {mapsBesideAddress
        ? (address || maps) && (
            <div className="clinic-address-row">
              {addressDetails}
              {mapLink}
            </div>
          )
        : addressDetails}
      {mapsBelowAddress && !mapsBesideAddress && mapLink}
      <ClinicPhones clinic={clinic} lang={lang} />
      {showEmail && <ClinicEmail clinic={clinic} lang={lang} />}
      {!mapsBesideAddress && !mapsBelowAddress && mapLink}
    </div>
  );
}

export function clinicTime(value: unknown, lang: Lang): string {
  if (typeof value !== "string") return "";
  const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!time) return value;
  const hour = Number(time[1]);
  const period =
    lang === "ar" ? (hour < 12 ? "ص" : "م") : hour < 12 ? "AM" : "PM";
  const displayHour = String(hour % 12 || 12);
  return `${lang === "ar" ? displayHour.padStart(2, "0") : displayHour}:${time[2]} ${period}`;
}

/** Opening hours per weekday (0 = Sunday), from either schedule format. */
export function clinicWeeklyHours(clinic: Row): Row[] {
  const schedule = clinic.schedule || {};
  return Array.isArray(schedule.weeklyHours) && schedule.weeklyHours.length
    ? schedule.weeklyHours
    : Array.isArray(schedule.days)
      ? schedule.days.map((day: number) => ({
          day,
          opens: schedule.opens,
          closes: schedule.closes,
        }))
      : [];
}

/** One weekday's opening periods, earliest first; none means closed. */
export const clinicDayPeriods = (weekly: Row[], day: number): Row[] =>
  weekly
    .filter((hours) => Number(hours.day) === day)
    .sort((a, b) =>
      String(a.opens)
        .padStart(5, "0")
        .localeCompare(String(b.opens).padStart(5, "0")),
    );

export function ClinicPeriods({
  periods,
  lang,
}: {
  periods: Row[];
  lang: Lang;
}) {
  const dir = lang === "ar" ? "rtl" : "ltr";
  return periods.map((hours, index) => (
    <bdi className="clinic-period" dir={dir} key={index}>
      <span dir={dir}>{clinicTime(hours.opens, lang)}</span>
      {" – "}
      <span dir={dir}>{clinicTime(hours.closes, lang)}</span>
    </bdi>
  ));
}

export const clinicDayNames = (lang: Lang) =>
  lang === "ar"
    ? ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"]
    : [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ];

export function ClinicWeeklyHours({
  clinic,
  lang,
  description,
}: ClinicProps & { description?: string }) {
  const weekly = clinicWeeklyHours(clinic);
  if (!weekly.length) return null;
  const days = clinicDayNames(lang);
  return (
    <section
      className="clinic-weekly-hours"
      aria-label={lang === "ar" ? "مواعيد العيادة" : "Clinic Hours"}
    >
      <header className="landing-panel-heading">
        <span className="landing-panel-icon">
          <Clock3 size={22} aria-hidden="true" />
        </span>
        <div>
          <h2>{lang === "ar" ? "مواعيد العيادة" : "Clinic Hours"}</h2>
          {description && (
            <p className="clinic-hours-description">{description}</p>
          )}
        </div>
      </header>
      <dl>
        {days.map((day, index) => {
          const periods = clinicDayPeriods(weekly, index);
          return (
            <div key={index}>
              <dt>{day}</dt>
              <dd>
                {periods.length ? (
                  <ClinicPeriods periods={periods} lang={lang} />
                ) : lang === "ar" ? (
                  "مغلق"
                ) : (
                  "Closed"
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
