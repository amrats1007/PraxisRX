import {
  Clock3,
  MessageCircle,
  Phone,
  PhoneCall,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import { field, type Row } from "./api";
import { westernDigits, type Lang } from "./i18n";

type ClinicProps = { clinic: Row; lang: Lang };

const phoneIcons: Record<string, LucideIcon> = {
  mobile: Smartphone,
  landline: Phone,
  whatsapp: MessageCircle,
  other: PhoneCall,
};

function phoneTarget(number: string, kind: string): string | undefined {
  const ascii = westernDigits(number).trim();
  if (!/^\+?[\d \u00a0().-]+$/.test(ascii)) return;
  let normalized = ascii.replace(/[\s().-]/g, "");
  if (normalized.startsWith("00")) normalized = "+" + normalized.slice(2);
  if (!/^\+?\d{3,15}$/.test(normalized)) return;
  const international = normalized.replace(/^\+/, "");
  if (kind === "whatsapp" && /^[1-9]\d{6,14}$/.test(international))
    return "https://wa.me/" + international;
  return "tel:" + normalized;
}

function mapsTarget(value: unknown): string | undefined {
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

export function ClinicPhones({ clinic, lang }: ClinicProps) {
  const configured = Array.isArray(clinic.phones)
    ? clinic.phones.filter(
        (phone: Row) =>
          typeof phone?.number === "string" && phone.number.trim(),
      )
    : [];
  const phones: Row[] = configured.length
    ? configured
    : clinic.phone
      ? [{ number: String(clinic.phone), kind: "other" }]
      : [];
  const kinds: Record<string, string> =
    lang === "ar"
      ? { mobile: "محمول", landline: "أرضي", whatsapp: "واتساب", other: "هاتف" }
      : {
          mobile: "Mobile",
          landline: "Landline",
          whatsapp: "WhatsApp",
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
            <bdi dir="ltr">{westernDigits(phone.number)}</bdi>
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
}: ClinicProps & { showMaps?: boolean; mapsBesideAddress?: boolean }) {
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
      {lang === "ar" ? "عرض موقع العيادة" : "View clinic location"}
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
      <ClinicPhones clinic={clinic} lang={lang} />
      {!mapsBesideAddress && mapLink}
    </div>
  );
}

function clinicTime(value: unknown, lang: Lang): string {
  if (typeof value !== "string") return "";
  const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!time) return value;
  const hour = Number(time[1]);
  const period =
    lang === "ar" ? (hour < 12 ? "ص" : "م") : hour < 12 ? "AM" : "PM";
  const displayHour = String(hour % 12 || 12);
  return `${lang === "ar" ? displayHour.padStart(2, "0") : displayHour}:${time[2]} ${period}`;
}

export function ClinicWeeklyHours({
  clinic,
  lang,
  description,
}: ClinicProps & { description?: string }) {
  const schedule = clinic.schedule || {};
  const weekly: Row[] =
    Array.isArray(schedule.weeklyHours) && schedule.weeklyHours.length
      ? schedule.weeklyHours
      : Array.isArray(schedule.days)
        ? schedule.days.map((day: number) => ({
            day,
            opens: schedule.opens,
            closes: schedule.closes,
          }))
        : [];
  if (!weekly.length) return null;
  const days =
    lang === "ar"
      ? [
          "الأحد",
          "الاثنين",
          "الثلاثاء",
          "الأربعاء",
          "الخميس",
          "الجمعة",
          "السبت",
        ]
      : [
          "Sunday",
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
        ];
  return (
    <section
      className="clinic-weekly-hours"
      aria-label={lang === "ar" ? "مواعيد العيادة" : "Clinic hours"}
    >
      <header className="landing-panel-heading">
        <span className="landing-panel-icon">
          <Clock3 size={22} aria-hidden="true" />
        </span>
        <div>
          <h2>{lang === "ar" ? "مواعيد العيادة" : "Clinic hours"}</h2>
          {description && (
            <p className="clinic-hours-description">{description}</p>
          )}
        </div>
      </header>
      <dl>
        {days.map((day, index) => {
          const hours = weekly.find((hours) => hours.day === index);
          return (
            <div key={index}>
              <dt>{day}</dt>
              <dd>
                {hours ? (
                  <bdi dir="ltr">
                    <span dir={lang === "ar" ? "rtl" : "ltr"}>
                      {clinicTime(hours.opens, lang)}
                    </span>
                    {" – "}
                    <span dir={lang === "ar" ? "rtl" : "ltr"}>
                      {clinicTime(hours.closes, lang)}
                    </span>
                  </bdi>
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
