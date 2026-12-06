import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  FileText,
  FlaskConical,
  UserRound,
  UsersRound,
  Wallet,
} from "lucide-react";
import { useApp } from "../shared/ui";

export function PatientFileOverview({
  tabs,
  onSelect,
}: {
  tabs: { id: string; label: string }[];
  onSelect: (id: string) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const descriptions: Record<
    string,
    { icon: typeof UserRound; copy: [string, string]; action: [string, string] }
  > = {
    details: {
      icon: UserRound,
      copy: [
        "بيانات الهوية والتواصل وجهات الاتصال.",
        "Identity and contacts.",
      ],
      action: ["البيانات الأساسية", "Basic Details"],
    },
    visits: {
      icon: FileText,
      copy: [
        "الزيارات السابقة وسجلات الكشف المحفوظة.",
        "Previous visits and saved clinical records.",
      ],
      action: ["عرض الزيارات", "View Visits"],
    },
    appointments: {
      icon: CalendarDays,
      copy: [
        "مواعيد المريض المسجلة وحالة كل موعد.",
        "The patient's appointments and their status.",
      ],
      action: ["عرض المواعيد", "View Appointments"],
    },
    results: {
      icon: FlaskConical,
      copy: [
        "طلبات الفحوص والنتائج والملفات المرفقة.",
        "Test orders, results and attached files.",
      ],
      action: ["عرض النتائج والمرفقات", "View Results and Attachments"],
    },
    account: {
      icon: Wallet,
      copy: [
        "الرسوم والمدفوعات والرصيد المتاح.",
        "Charges, payments and available credit.",
      ],
      action: ["عرض حساب المريض", "View Patient Account"],
    },
    family: {
      icon: UsersRound,
      copy: [
        "روابط أولياء الأمر والتحقق وإدارة حساباتهم.",
        "Guardian relationships, verification and account access.",
      ],
      action: ["روابط الأسرة", "Family Links"],
    },
  };
  return (
    <div className="file-overview-grid">
      {tabs
        .filter((tab) => descriptions[tab.id])
        .map((tab) => {
          const item = descriptions[tab.id],
            Icon = item.icon;
          return (
            <article className="file-panel file-overview-card" key={tab.id}>
              <Icon size={25} aria-hidden="true" />
              <h2>{tab.label}</h2>
              <p>{item.copy[ar ? 0 : 1]}</p>
              <button type="button" onClick={() => onSelect(tab.id)}>
                {item.action[ar ? 0 : 1]}
                <Arrow size={17} aria-hidden="true" />
              </button>
            </article>
          );
        })}
    </div>
  );
}
