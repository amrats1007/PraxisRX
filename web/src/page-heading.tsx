import { createContext, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export const PageHeadingTitleContext = createContext<string | undefined>(
  undefined,
);

export function PageHeadingScope({
  title,
  children,
}: {
  title?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PageHeadingTitleContext.Provider
      value={typeof title === "string" ? title : undefined}
    >
      {children}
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
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  Icon?: LucideIcon;
  id?: string;
  className?: string;
  level?: 1 | 2;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) {
  const Heading = level === 2 ? "h2" : "h1";
  return (
    <header className={`page-heading workspace-page-heading ${className}`}>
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
      {actions && <div className="page-heading-actions">{actions}</div>}
    </header>
  );
}

export function workspacePageDescription(page: string, lang: "ar" | "en") {
  const descriptions: Record<string, [string, string]> = {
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
      "راجع طلبات الحجز من متابعة الطبيب وبوابة ولي الأمر واستكمل حجز الزيارات.",
      "Review doctor follow-up and guardian portal requests and complete visit bookings.",
    ],
    "patient-merge": [
      "راجع الملفين وروابط الأسرة قبل تأكيد الدمج.",
      "Review both files and family links before confirming the merge.",
    ],
    "patient-file": [
      "استعرض بيانات المريض وتابع زياراته ونتائجه السابقة.",
      "Find a patient and review the file sections available to your account.",
    ],
    clinical: [
      "راجع ملف الطفل ووثّق الرعاية وتابع زيارته.",
      "Review the child’s history, document care and follow up.",
    ],
    chat: [
      "محادثات داخل العيادة مرتبطة بالمرضى.",
      "Patient-related conversations within the clinic.",
    ],
  };
  return descriptions[page]?.[lang === "ar" ? 0 : 1];
}
