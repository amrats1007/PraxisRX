import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  FileBarChart,
  DatabaseBackup,
  Printer,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Wallet,
  Package,
  Building2,
  HeartPulse,
  type LucideIcon,
} from "lucide-react";
import { useApp } from "./ui";
import { hasPermission } from "./workspace-model";

export function AdministrationHome() {
  const { actor, lang, navigate } = useApp();
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const areas: {
    id: string;
    title: [string, string];
    description: [string, string];
    permission: string;
    icon: LucideIcon;
    group: string;
  }[] = [
    {
      id: "settings?section=users",
      title: ["الحسابات والصلاحيات", "Accounts & access"],
      description: [
        "أنشئ حسابات مستقلة وحدد مساحة العمل وصلاحيات كل شخص.",
        "Create individual accounts and define each person's workspace and permissions.",
      ],
      permission: "users.manage",
      icon: Users,
      group: "team",
    },
    {
      id: "settings?section=clinic",
      title: ["هوية العيادة", "Clinic identity"],
      description: [
        "بيانات العيادة والخدمات ووسائل التواصل في البوابات.",
        "Manage the clinic details, services and contact information on your portals.",
      ],
      permission: "settings.manage",
      icon: Building2,
      group: "clinic",
    },
    {
      id: "settings?section=schedule",
      title: ["المواعيد وسعة الحجز", "Schedule & capacity"],
      description: [
        "نظّم ساعات العمل وأنواع الزيارات وحدود الحجز.",
        "Configure working hours, visit types and booking limits.",
      ],
      permission: "settings.manage",
      icon: CalendarDays,
      group: "clinic",
    },
    {
      id: "settings?section=workflow",
      title: ["سير العمل والأمان", "Workflow & security"],
      description: [
        "اضبط قواعد التشغيل والحسابات بما يناسب فريق العيادة.",
        "Configure clinic workflow and account security settings.",
      ],
      permission: "settings.manage",
      icon: SlidersHorizontal,
      group: "clinic",
    },
    {
      id: "settings?section=policies",
      title: ["سياسات العيادة", "Clinic policies"],
      description: [
        "راجع السياسات المنشورة وإصداراتها المعتمدة.",
        "Review published policies and their approved versions.",
      ],
      permission: "settings.manage",
      icon: ShieldCheck,
      group: "clinic",
    },
    {
      id: "reports",
      title: ["التقارير", "Reports"],
      description: [
        "راجع نشاط العيادة والتقارير المالية وفق صلاحياتك.",
        "Review clinic activity and financial reports within your access.",
      ],
      permission: "reports.read",
      icon: FileBarChart,
      group: "oversight",
    },
    {
      id: "finance",
      title: ["اعتماد الاسترداد", "Refund approvals"],
      description: [
        "راجع طلبات الاسترداد ونفذ الإجراءات المصرح بها.",
        "Review refund requests and perform authorized approvals or execution.",
      ],
      permission: "refunds.approve",
      icon: Wallet,
      group: "oversight",
    },
    {
      id: "stock",
      title: ["إدارة المخزون", "Inventory management"],
      description: [
        "تابع الدُفعات والصلاحية وحركة مخزون العيادة.",
        "Manage batches, expiry and clinic inventory movements.",
      ],
      permission: "stock.manage",
      icon: Package,
      group: "oversight",
    },
    {
      id: "settings?section=printing",
      title: ["قوالب الطباعة", "Print templates"],
      description: [
        "جهّز قوالب المستندات الصادرة من العيادة.",
        "Configure templates for clinic documents.",
      ],
      permission: "printing.manage",
      icon: Printer,
      group: "system",
    },
    {
      id: "settings?section=growth",
      title: ["مراجع النمو", "Growth references"],
      description: [
        "راجع مجموعات القياسات والمراجع المعتمدة.",
        "Review measurement sets and approved growth references.",
      ],
      permission: "growth.manage",
      icon: HeartPulse,
      group: "system",
    },
    {
      id: "settings?section=backup",
      title: ["النسخ الاحتياطي والاستعادة", "Backup & recovery"],
      description: [
        "تابع النسخ الاحتياطية ومواد الاستعادة من مكان واحد.",
        "Manage backups and recovery material in one place.",
      ],
      permission: "backup.manage",
      icon: DatabaseBackup,
      group: "system",
    },
  ];
  const visible = areas.filter(
    (area) =>
      hasPermission(actor, area.permission) ||
      (area.id === "finance" && hasPermission(actor, "refunds.execute")),
  );
  return (
    <div className="administration-home">
      <section className="workspace-welcome administration-welcome">
        <div>
          <span className="workspace-eyebrow">
            <ShieldCheck size={16} aria-hidden="true" />
            {ar ? "إدارة العيادة" : "Clinic administration"}
          </span>
          <h2>
            {ar
              ? "كل أدوات الإدارة، في مساحة واحدة"
              : "Every management tool, in one workspace"}
          </h2>
          <p>
            {ar
              ? "اختر المهمة الإدارية التي تريد إنجازها. تظهر لك الأدوات المصرح بها لحسابك فقط."
              : "Choose the management task you need. Your account's permissions determine the available tools."}
          </p>
        </div>
        <div className="administration-identity">
          <ShieldCheck size={34} aria-hidden="true" />
          <strong>{actor?.name}</strong>
          <span>
            {ar
              ? `${visible.length} أدوات متاحة`
              : `${visible.length} available tools`}
          </span>
        </div>
      </section>
      {[
        ["team", ar ? "الفريق والوصول" : "People & access"],
        ["clinic", ar ? "إعداد العيادة" : "Clinic setup"],
        ["oversight", ar ? "المتابعة الإدارية" : "Management oversight"],
        [
          "system",
          ar ? "المستندات وحماية البيانات" : "Documents & data protection",
        ],
      ].map(([group, title]) => {
        const items = visible.filter((area) => area.group === group);
        return (
          items.length > 0 && (
            <section key={group} className="administration-group">
              <h2>{title}</h2>
              <div className="administration-grid">
                {items.map((area) => (
                  <button
                    key={area.id}
                    className="administration-tool"
                    onClick={() => navigate?.(area.id)}
                  >
                    <span className="workspace-tool-icon">
                      <area.icon size={23} aria-hidden="true" />
                    </span>
                    <span>
                      <strong>{area.title[ar ? 0 : 1]}</strong>
                      <small>{area.description[ar ? 0 : 1]}</small>
                    </span>
                    <Arrow size={18} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )
        );
      })}
      {visible.length === 0 && (
        <p className="callout">
          {ar
            ? "لا توجد مهام إدارية مصرح بها لهذا الحساب. تواصل مع مسؤول العيادة."
            : "This account has no available administrative tasks. Contact the clinic administrator."}
        </p>
      )}
    </div>
  );
}
