import { field, type Row } from "./api";
import type { Lang } from "./i18n";

type ClinicProps = { clinic: Row; lang: Lang };

function phoneTarget(number: string, kind: string): string | undefined {
  const ascii = number
    .trim()
    .replace(/[٠-٩۰-۹]/g, (digit) =>
      String(digit.charCodeAt(0) - (digit <= "٩" ? 0x0660 : 0x06f0)),
    );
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
        const content = (
          <>
            <span className="clinic-phone-label">
              {phone.label
                ? `${phone.label} (${kinds[phone.kind] || kinds.other})`
                : kinds[phone.kind] || kinds.other}
            </span>
            <span className="clinic-phone-divider" aria-hidden="true">
              {" "}
              ·{" "}
            </span>
            <bdi dir="ltr">{phone.number}</bdi>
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
}: ClinicProps & { showMaps?: boolean }) {
  const maps = showMaps ? mapsTarget(clinic.mapsUrl) : undefined;
  const address =
    lang === "en"
      ? clinic.addressEn || clinic.address
      : clinic.address || clinic.addressEn;
  return (
    <div className="clinic-contact-details">
      {address && (
        <address className="clinic-address clinic-multiline">{address}</address>
      )}
      <ClinicPhones clinic={clinic} lang={lang} />
      {maps && (
        <a
          className="clinic-map-link"
          href={maps}
          target="_blank"
          rel="noopener noreferrer"
        >
          {lang === "ar" ? "عرض موقع العيادة" : "View clinic location"}
        </a>
      )}
    </div>
  );
}

export function ClinicWeeklyHours({ clinic, lang }: ClinicProps) {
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
      <h2>{lang === "ar" ? "مواعيد العيادة" : "Clinic hours"}</h2>
      <dl>
        {days.map((day, index) => {
          const hours = weekly.find((hours) => hours.day === index);
          return (
            <div key={index}>
              <dt>{day}</dt>
              <dd>
                {hours ? (
                  <bdi dir="ltr">
                    {hours.opens} – {hours.closes}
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
