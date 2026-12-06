import { createContext, useContext, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  type LucideIcon,
} from "lucide-react";
import { useDeviceClass } from "./device-class";
import { displayLocale, type Lang } from "./i18n";

export const PageHeadingTitleContext = createContext<string | undefined>(
  undefined,
);

type HeadingPresentation = {
  banner?: boolean;
  // The page title is already shown in the system header; keep only an
  // accessible heading so landmarks and skip targets still have a name.
  collapsed?: boolean;
  home?: { label: string; rtl: boolean; onClick: () => void };
};
const PageHeadingPresentationContext = createContext<HeadingPresentation>({});

export function PageHeadingScope({
  title,
  children,
  banner,
  home,
  collapsed,
}: {
  title?: ReactNode;
  children: ReactNode;
} & HeadingPresentation) {
  return (
    <PageHeadingTitleContext.Provider
      value={typeof title === "string" ? title : undefined}
    >
      <PageHeadingPresentationContext.Provider
        value={{ banner, home, collapsed }}
      >
        {children}
      </PageHeadingPresentationContext.Provider>
    </PageHeadingTitleContext.Provider>
  );
}

export function PageHeading({
  title,
  description,
  Icon,
  id,
  className = "",
  level = 1,
  eyebrow,
  date,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  Icon?: LucideIcon;
  id?: string;
  className?: string;
  level?: 1 | 2;
  eyebrow?: ReactNode;
  date?: ReactNode;
  actions?: ReactNode;
}) {
  const Heading = level === 2 ? "h2" : "h1";
  const presentation = useContext(PageHeadingPresentationContext);
  const banner = level === 1 && presentation.banner;
  const home = banner ? presentation.home : undefined;
  const Back = home?.rtl ? ArrowRight : ArrowLeft;
  if (level === 1 && presentation.collapsed)
    return (
      <Heading id={id} className="visually-hidden">
        {title}
      </Heading>
    );
  return (
    <header
      className={`page-heading workspace-page-heading ${className}`}
      data-banner={banner || undefined}
      data-with-date={!!date || undefined}
    >
      <div className="page-heading-main">
        {Icon && (
          <span className="page-heading-icon">
            <Icon size={25} aria-hidden="true" />
          </span>
        )}
        <div className="page-heading-copy">
          {eyebrow && <p className="page-heading-eyebrow">{eyebrow}</p>}
          <div className="page-heading-title">
            <Heading id={id}>{title}</Heading>
          </div>
          {description && (
            <p className="page-heading-description">{description}</p>
          )}
        </div>
      </div>
      {(date || actions || home) && (
        <div className="page-heading-actions">
          {date}
          {actions}
          {home && (
            <button
              type="button"
              className="page-heading-home"
              aria-label={home.label}
              data-tooltip={home.label}
              onClick={home.onClick}
            >
              <Back size={20} aria-hidden="true" />
              <span className="page-heading-home-label">{home.label}</span>
            </button>
          )}
        </div>
      )}
    </header>
  );
}

export function WorkspaceHeadingDate({
  value,
  lang,
  className = "",
}: {
  value: Date | string;
  lang: Lang;
  className?: string;
}) {
  const phone = useDeviceClass() === "phone";
  const date =
    typeof value === "string" ? new Date(`${value}T12:00:00Z`) : value;
  const label = new Intl.DateTimeFormat(displayLocale(lang), {
    dateStyle: "full",
    timeZone: "Africa/Cairo",
  }).format(date);
  const text = phone
    ? new Intl.DateTimeFormat(displayLocale(lang), {
        dateStyle: "short",
        timeZone: "Africa/Cairo",
      }).format(date)
    : label;
  const weekday = phone
    ? new Intl.DateTimeFormat(displayLocale(lang), {
        weekday: lang === "ar" ? "long" : "short",
        timeZone: "Africa/Cairo",
      }).format(date)
    : undefined;
  return (
    <time
      className={`workspace-heading-date ${className}`.trim()}
      dateTime={typeof value === "string" ? value : date.toISOString()}
      aria-label={label}
      data-tooltip={phone ? label : undefined}
    >
      <CalendarDays size={17} aria-hidden="true" />
      {weekday ? (
        <span className="workspace-heading-date-copy">
          <span className="workspace-heading-weekday">
            {weekday}
            {lang === "ar" ? "،" : ","}
          </span>
          <span className="workspace-heading-calendar-day">{text}</span>
        </span>
      ) : (
        <span>{text}</span>
      )}
    </time>
  );
}

export function workspacePageDescription(page: string, lang: "ar" | "en") {
  const descriptions: Record<string, [string, string]> = {
    administration: [
      "أدر تطبيقات العيادة وإعداداتها وصلاحيات الفريق من مكان واحد.",
      "Manage clinic applications, settings and team permissions in one place.",
    ],
    notifications: [
      "أدر قنوات الإشعارات والمستلمين والاستثناءات وراجع قرارات التسليم.",
      "Manage notification channels, recipients and exceptions, and review delivery decisions.",
    ],
    reception: [
      "الحجز وتسجيل الحضور ومتابعة الزيارات.",
      "Manage bookings, arrivals and visit follow-up.",
    ],
    patients: [
      "ابحث عن المرضى وأدر بياناتهم وتابع زياراتهم السابقة",
      "Find patients, manage their details and review previous visits.",
    ],
    "booking-requests": [
      "راجع طلبات حجز المتابعة واستكمل حجز الزيارات.",
      "Review follow-up booking requests and complete visit bookings.",
    ],
    "patient-merge": [
      "راجع الملفين وروابط الأسرة قبل تأكيد الدمج.",
      "Review both files and family links before confirming the merge.",
    ],
    "guardian-portal": [
      "أدر حسابات أولياء الأمور وروابط الأطفال وراجع طلبات التسجيل والحجز.",
      "Manage guardian accounts and child links, and review registration and booking requests.",
    ],
    "patient-file": [
      "استعرض بيانات المريض وتابع زياراته ونتائجه السابقة.",
      "View patient details and review previous visits and results.",
    ],
    clinical: [
      "راجع ملف المريض ووثّق الرعاية وتابع زيارته.",
      "Review the patient’s history, document care and follow up.",
    ],
  };
  return descriptions[page]?.[lang === "ar" ? 0 : 1];
}
