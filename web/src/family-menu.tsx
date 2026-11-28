import { useEffect, useState } from "react";
import { Clock3, Mail, MapPin, MessageCircle, Phone, Send } from "lucide-react";
import type { Row } from "./api";
import {
  clinicDayNames,
  clinicEmail,
  clinicPhoneList,
  clinicTime,
  clinicWeeklyHours,
  mapsTarget,
  phoneTarget,
} from "./clinic-presentation";
import { displayLocale, westernDigits, type Lang } from "./i18n";

// The menu shows the clinic's day in Cairo, whatever the device's time zone.
const clinicDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const clinicWeekday = new Intl.DateTimeFormat("en-US", {
  timeZone: "Africa/Cairo",
  weekday: "short",
});
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Now, refreshed when the clinic's day changes while the menu stays open. */
function useClinicNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = new Date();
      setNow((current) =>
        clinicDay.format(current) === clinicDay.format(next) ? current : next,
      );
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Top of the guardian menu: today's date beside a small calendar page. */
export function FamilyMenuToday({ lang }: { lang: Lang }) {
  const now = useClinicNow();
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(displayLocale(lang), {
      ...options,
      timeZone: "Africa/Cairo",
    }).format(now);
  return (
    <time className="family-menu-today" dateTime={clinicDay.format(now)}>
      <span className="family-menu-calendar" aria-hidden="true">
        <span>{part({ month: "short" })}</span>
        <strong>{part({ day: "numeric" })}</strong>
      </span>
      {/* The calendar page shows the day, so the line below adds the month
          and year; screen readers hear the full date once. */}
      <span className="family-menu-today-text" aria-hidden="true">
        <strong>{part({ weekday: "long" })}</strong>
        <small>{part({ month: "long", year: "numeric" })}</small>
      </span>
      <span className="visually-hidden">{part({ dateStyle: "full" })}</span>
    </time>
  );
}

/**
 * The guardian menu's clinic card: today's opening hours and one-tap ways to
 * reach the clinic, from the public clinic details already loaded at startup.
 */
export function FamilyMenuClinic({
  clinic,
  lang,
}: {
  clinic: Row;
  lang: Lang;
}) {
  const ar = lang === "ar";
  const now = useClinicNow();
  const weekly = clinicWeeklyHours(clinic);
  const today = weekdays.indexOf(clinicWeekday.format(now));
  const hours = weekly.find((entry) => entry.day === today);
  const next = hours
    ? undefined
    : [1, 2, 3, 4, 5, 6]
        .map((offset) =>
          weekly.find((entry) => entry.day === (today + offset) % 7),
        )
        .find(Boolean);
  const phones = clinicPhoneList(clinic);
  const callPhone = phones.find(
    (phone) => phone.kind !== "whatsapp" && phone.kind !== "telegram",
  );
  const chatPhone = phones.find((phone) => phone.kind === "whatsapp");
  const telegramPhone = phones.find((phone) => phone.kind === "telegram");
  const call = callPhone && phoneTarget(callPhone.number, "other");
  const chat = chatPhone && phoneTarget(chatPhone.number, "whatsapp");
  const telegram =
    telegramPhone && phoneTarget(telegramPhone.number, "telegram");
  const maps = mapsTarget(clinic.mapsUrl);
  const email = clinicEmail(clinic);
  if (!weekly.length && !call && !chat && !telegram && !email && !maps)
    return null;
  const time = (value: unknown) => (
    <span dir={ar ? "rtl" : "ltr"}>{clinicTime(value, lang)}</span>
  );
  return (
    // The caption names today's hours; the section keeps "Your Clinic" as its
    // name because it also holds the contact links.
    <section
      className="family-menu-clinic"
      aria-label={ar ? "عيادتك" : "Your Clinic"}
    >
      <span className="family-menu-caption">
        {weekly.length > 0 ? (
          <>
            <Clock3 size={16} aria-hidden="true" />
            {ar ? "مواعيد العمل اليوم" : "Today's Hours"}
          </>
        ) : ar ? (
          "عيادتك"
        ) : (
          "Your Clinic"
        )}
      </span>
      {weekly.length > 0 && (
        <div className="family-menu-hours">
          <strong>
            {hours ? (
              <bdi dir={ar ? "rtl" : "ltr"}>
                {time(hours.opens)}
                {" – "}
                {time(hours.closes)}
              </bdi>
            ) : ar ? (
              "العيادة مغلقة"
            ) : (
              "Clinic Closed"
            )}
          </strong>
          {next && (
            <small>
              {ar ? "تفتح يوم " : "Opens "}
              {clinicDayNames(lang)[next.day]}
              {ar ? "، " : ", "}
              {time(next.opens)}
            </small>
          )}
        </div>
      )}
      {(call || chat || telegram || email) && (
        <div className="family-menu-contact">
          {call && (
            <a
              href={call}
              data-tooltip={westernDigits(callPhone?.number ?? "")}
            >
              <Phone size={17} aria-hidden="true" />
              <span>{ar ? "اتصال" : "Call"}</span>
            </a>
          )}
          {chat && (
            <a
              href={chat}
              target="_blank"
              rel="noopener noreferrer"
              data-tooltip={westernDigits(chatPhone?.number ?? "")}
            >
              <MessageCircle size={17} aria-hidden="true" />
              <span>{ar ? "واتساب" : "WhatsApp"}</span>
            </a>
          )}
          {telegram && (
            <a
              href={telegram}
              target="_blank"
              rel="noopener noreferrer"
              data-tooltip={westernDigits(telegramPhone?.number ?? "")}
            >
              <Send size={17} aria-hidden="true" />
              <span>{ar ? "تليجرام" : "Telegram"}</span>
            </a>
          )}
          {email && (
            <a href={"mailto:" + email} data-tooltip={email}>
              <Mail size={17} aria-hidden="true" />
              <span>{ar ? "البريد الإلكتروني" : "Email"}</span>
            </a>
          )}
        </div>
      )}
      {maps && (
        <a
          className="family-menu-map"
          href={maps}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MapPin size={17} aria-hidden="true" />
          <span>{ar ? "موقع العيادة" : "Clinic Location"}</span>
        </a>
      )}
    </section>
  );
}
