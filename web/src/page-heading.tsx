import { createContext, useContext, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, type LucideIcon } from "lucide-react";

export const PageHeadingTitleContext = createContext<string | undefined>(
  undefined,
);

type HeadingPresentation = {
  banner?: boolean;
  home?: { label: string; rtl: boolean; onClick: () => void };
};
const PageHeadingPresentationContext = createContext<HeadingPresentation>({});

export function PageHeadingScope({
  title,
  children,
  banner,
  home,
}: {
  title?: ReactNode;
  children: ReactNode;
} & HeadingPresentation) {
  return (
    <PageHeadingTitleContext.Provider
      value={typeof title === "string" ? title : undefined}
    >
      <PageHeadingPresentationContext.Provider value={{ banner, home }}>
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
  const presentation = useContext(PageHeadingPresentationContext);
  const banner = level === 1 && presentation.banner;
  const home = banner ? presentation.home : undefined;
  const Back = home?.rtl ? ArrowRight : ArrowLeft;
  return (
    <header
      className={`page-heading workspace-page-heading ${className}`}
      data-banner={banner || undefined}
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
      {(actions || home) && (
        <div className="page-heading-actions">
          {actions}
          {home && (
            <button
              type="button"
              className="page-heading-home"
              onClick={home.onClick}
            >
              <Back size={20} aria-hidden="true" />
              {home.label}
            </button>
          )}
        </div>
      )}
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
    "guardian-portal": [
      "اربط ولي الأمر بعد التحقق الحضوري، وراجع طلبات تسجيل الأطفال وأدر حسابات الدخول.",
      "Verify guardian links in person, review child registration requests and manage account access.",
    ],
    "patient-file": [
      "استعرض بيانات المريض وتابع زياراته ونتائجه السابقة.",
      "Find a patient and review the file sections available to your account.",
    ],
    clinical: [
      "راجع ملف المريض ووثّق الرعاية وتابع زيارته.",
      "Review the patient’s history, document care and follow up.",
    ],
    chat: [
      "محادثات داخل العيادة مرتبطة بالمرضى.",
      "Patient-related conversations within the clinic.",
    ],
  };
  return descriptions[page]?.[lang === "ar" ? 0 : 1];
}
