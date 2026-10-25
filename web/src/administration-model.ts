import { resourceAccess } from "./permissions";
import {
  Archive,
  Banknote,
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ChartLine,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Database,
  DatabaseBackup,
  Download,
  FileBarChart,
  FileText,
  FlaskConical,
  Globe,
  HeartPulse,
  History,
  KeyRound,
  Layers,
  Package,
  Pill,
  Printer,
  Receipt,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
  Syringe,
  Truck,
  UploadCloud,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Actor } from "./api";

export type AdministrationText = [string, string];
export type AdministrationSection = {
  id: string;
  title: AdministrationText;
  description: AdministrationText;
  icon?: LucideIcon;
};
export type AdministrationApplication = {
  id: string;
  group: string;
  title: AdministrationText;
  description: AdministrationText;
  icon: LucideIcon;
  homeTitle: AdministrationText;
  permissions: string[];
  allPermissions?: string[];
  sections: AdministrationSection[];
};
export const administrationGroups: { id: string; title: AdministrationText }[] =
  [
    { id: "clinic", title: ["العيادة والحجز", "Clinic & booking"] },
    { id: "team", title: ["الفريق والأمان", "Team & security"] },
    {
      id: "clinical",
      title: ["الإعداد الطبي", "Clinical setup"],
    },
    { id: "workflow", title: ["سير العمل والسياسات", "Workflow & policies"] },
    { id: "finance", title: ["الإدارة المالية", "Financial administration"] },
    { id: "stock", title: ["المخزون", "Inventory"] },
    { id: "reports", title: ["التقارير", "Reports"] },
    {
      id: "system",
      title: ["المستندات وحماية البيانات", "Documents & data protection"],
    },
  ];
const section = (
  id: string,
  title: AdministrationText,
  description: AdministrationText,
  icon?: LucideIcon,
): AdministrationSection => ({ id, title, description, icon });
const accounts = [
  section(
    "accounts",
    ["الحسابات والصلاحيات", "Accounts & access"],
    [
      "راجع الحسابات والصلاحيات واستعد الوصول عند الحاجة.",
      "Review accounts, access and password recovery.",
    ],
  ),
  section(
    "new",
    ["حساب جديد", "New account"],
    [
      "أنشئ حسابًا مستقلاً بالصلاحيات المناسبة.",
      "Create an individual account with appropriate access.",
    ],
  ),
];
const app = (
  id: string,
  group: string,
  title: AdministrationText,
  description: AdministrationText,
  icon: LucideIcon,
  permissions = ["settings.manage"],
  sections: AdministrationSection[] = [],
  homeTitle: AdministrationText = [
    "إدارة منظمة لعيادتك",
    "Organize your clinic",
  ],
): AdministrationApplication => ({
  id,
  group,
  title,
  description,
  icon,
  homeTitle,
  permissions,
  sections,
});
const financePermissions = [
  "refunds.approve",
  "refunds.execute",
  "refunds.read",
];
export const administrationApplications: AdministrationApplication[] = [
  app(
    "clinic",
    "clinic",
    ["هوية العيادة", "Clinic identity"],
    ["البيانات والخدمات والتواصل", "Details, services and contact information"],
    Building2,
    undefined,
    [
      section(
        "identity",
        ["البيانات والهوية", "Identity & details"],
        ["اسم العيادة والتخصص والشعار", "Clinic name, specialty and branding"],
        Building2,
      ),
      section(
        "services",
        ["الخدمات", "Services"],
        ["الخدمات المنشورة في بوابة العيادة", "Published clinic services"],
        SlidersHorizontal,
      ),
      section(
        "contact",
        ["التواصل والموقع", "Contact & location"],
        [
          "أرقام الاتصال والعنوان ووسائل التواصل",
          "Phone numbers, address and contact details",
        ],
        Globe,
      ),
    ],
    ["هوية واضحة لعيادتك", "A clear identity for your clinic"],
  ),
  app(
    "hours",
    "clinic",
    ["ساعات العمل", "Working hours"],
    ["يوم تشغيل العيادة ومواعيد الحجز", "Clinic workday and booking hours"],
    Clock,
    undefined,
    [
      section(
        "workday",
        ["الإغلاق التلقائي للزيارات", "Automatic visit closure"],
        [
          "موعد إغلاق الزيارات وإتاحة تسجيل الحضور حتى موعد الإغلاق",
          "Visit closure time and attendance until the cutoff",
        ],
        Clock,
      ),
      section(
        "booking-hours",
        ["أيام وساعات الحجز", "Booking days and hours"],
        [
          "المواعيد الأسبوعية المتاحة للحجز",
          "Weekly hours available for booking",
        ],
        CalendarDays,
      ),
      section(
        "holidays",
        ["أجازات العيادة", "Clinic holidays"],
        [
          "أيام الأجازة وقواعد التسجيل والحجز خلالها",
          "Holiday dates and the registration and booking rules that apply",
        ],
        CalendarDays,
      ),
    ],
    ["نظّم يوم العيادة", "Plan your clinic day"],
  ),
  app(
    "visit-types",
    "clinic",
    ["أنواع الزيارات والأسعار", "Visit types & fees"],
    ["المدد والأجور", "Visit duration and fees"],
    CalendarDays,
  ),
  app(
    "daily-capacity",
    "clinic",
    ["سعة الحجز اليومية", "Daily booking capacity"],
    ["حدود الحجز حسب اليوم", "Booking limits by day"],
    Users,
  ),
  app(
    "registration-sources",
    "clinic",
    ["مصادر التسجيل والحجز", "Registration & booking sources"],
    [
      "الخيارات والترتيب والمصادر الافتراضية",
      "Choices, order and default sources",
    ],
    ClipboardList,
  ),
  app(
    "portal-capacity",
    "clinic",
    ["حجز بوابة العائلة", "Family portal booking"],
    ["سعة الحجز الإلكتروني", "Online booking capacity"],
    CalendarDays,
  ),
  app(
    "team",
    "team",
    ["فريق العيادة", "Clinic team"],
    ["الحسابات والصلاحيات", "Accounts and access"],
    Users,
    ["users.manage"],
    accounts,
    ["فريق بصلاحيات واضحة", "Access for your team"],
  ),
  app(
    "administrators",
    "team",
    ["حسابات الإدارة", "Administrator accounts"],
    ["الحسابات الإدارية المستقلة", "Dedicated administrator accounts"],
    ShieldCheck,
    ["users.manage"],
    accounts,
    ["وصول إداري منظم", "Organized administrator access"],
  ),
  app(
    "security",
    "team",
    ["أمان الجلسات والوصول", "Session & access security"],
    [
      "تشغيل بوابة ولي الأمر والجلسات والوصول الخارجي",
      "Guardian portal, sessions and remote access",
    ],
    KeyRound,
  ),
  app(
    "roles",
    "team",
    ["إدارة الأدوار", "Role management"],
    [
      "الأدوار المرتبطة ومستويات التطبيقات",
      "Live roles and application levels",
    ],
    KeyRound,
    ["users.manage"],
  ),
  app(
    "vitals",
    "clinical",
    [
      "الشكوى والقياسات والعلامات الحيوية",
      "Complaint, measurements & vital signs",
    ],
    ["الحقول والوحدات", "Measurement fields and units"],
    HeartPulse,
  ),
  app(
    "growth-standards",
    "clinical",
    ["مراجع ومعايير النمو", "Growth references & standards"],
    [
      "المراجع الرسمية والخاصة وجداول النمو",
      "Official and custom references and growth tables",
    ],
    ChartLine,
  ),
  app(
    "medications",
    "clinical",
    ["دليل الأدوية", "Medication catalog"],
    ["القائمة السريرية المحلية", "Clinic medication catalog"],
    Pill,
  ),
  app(
    "examination",
    "clinical",
    ["الفحص الطبى", "Medical examination"],
    ["البنود وأنواع الإدخال والاختيارات", "Fields, input types and choices"],
    Stethoscope,
  ),
  app(
    "medical-history",
    "clinical",
    ["التاريخ المرضى", "Medical history"],
    [
      "بنود التاريخ العام والعائلي والجراحي",
      "General, family and surgical history fields",
    ],
    FileText,
  ),
  app(
    "allergy-conditions",
    "clinical",
    ["الحساسية والأمراض المزمنة", "Allergies & chronic conditions"],
    [
      "إعداد قسمَي الحساسية والأمراض المزمنة",
      "Configure allergy and chronic-condition assessments",
    ],
    ShieldCheck,
  ),
  app(
    "vaccinations",
    "clinical",
    ["التطعيمات", "Vaccinations"],
    [
      "بنود التسجيل والتطعيم القادم وجدول الطبيب",
      "Recording fields, next vaccination and doctor schedule",
    ],
    Syringe,
    undefined,
    [
      section(
        "administration",
        ["بنود تسجيل التطعيم", "Vaccination recording fields"],
        [
          "إعداد الحقول وأنواع الإدخال المستخدمة لتسجيل التطعيمات",
          "Configure fields and input types for vaccination records",
        ],
        Syringe,
      ),
      section(
        "recommendation",
        ["بنود التطعيم القادم", "Next vaccination fields"],
        [
          "إعداد حقول نموذج التطعيم القادم",
          "Configure the next vaccination form fields",
        ],
        CalendarClock,
      ),
      section(
        "schedule",
        ["جدول التطعيمات", "Vaccination schedule"],
        [
          "أسماء التطعيمات والجرعات والأعمار المستهدفة",
          "Manage vaccine names, doses and target ages",
        ],
        CalendarDays,
      ),
    ],
    ["إعداد التطعيمات", "Manage vaccination settings"],
  ),
  app(
    "diagnoses",
    "clinical",
    ["دليل التشخيصات", "Diagnosis catalog"],
    ["أسماء ورموز التشخيصات", "Diagnosis names and codes"],
    FileText,
  ),
  app(
    "allergens",
    "clinical",
    ["مسببات الحساسية", "Allergen catalog"],
    ["القائمة المعتمدة بالعيادة", "Clinic allergen catalog"],
    ShieldCheck,
  ),
  app(
    "investigations",
    "clinical",
    ["الفحوص والتحاليل", "Investigation catalog"],
    ["دليل أسماء الفحوص", "Investigation names"],
    FlaskConical,
  ),
  app(
    "notifications",
    "workflow",
    ["الإشعارات", "Notifications"],
    [
      "القنوات والمستلمون وقواعد الإشعارات",
      "Notification channels, recipients and rules",
    ],
    Bell,
  ),
  app(
    "policies",
    "workflow",
    ["سياسات العيادة", "Clinic policies"],
    ["الخصوصية والشروط والاسترداد", "Privacy, terms and refund policies"],
    FileText,
    undefined,
    [
      section(
        "versions",
        ["السياسات المنشورة", "Policy versions"],
        ["راجع السياسات وإصداراتها.", "Review policies and their versions."],
      ),
      section(
        "new",
        ["إصدار سياسة جديد", "New policy version"],
        [
          "جهّز إصدارًا جديدًا واعتمده للنشر.",
          "Prepare and publish a new policy version.",
        ],
      ),
    ],
    ["قواعد واضحة للجميع", "Clear rules for everyone"],
  ),
  app(
    "payment-channels",
    "finance",
    ["قنوات الدفع", "Payment channels"],
    ["الحسابات وتعليمات الدفع", "Accounts and payment instructions"],
    Banknote,
  ),
  app(
    "payments",
    "finance",
    ["مراجعة المدفوعات", "Payment review"],
    ["المقبوضات المؤكدة", "Settled receipts"],
    Wallet,
    [...financePermissions, "payments.read"],
  ),
  app(
    "charges",
    "finance",
    ["الرسوم والأرصدة", "Charges & balances"],
    ["الرسوم والرصيد المقدم", "Charges and advance credit"],
    Receipt,
    [...financePermissions, "payments.read"],
  ),
  app(
    "refunds",
    "finance",
    ["اعتماد وتنفيذ الاسترداد", "Refund approvals"],
    ["مراجعة طلبات الاسترداد", "Review refund requests"],
    History,
    financePermissions,
  ),
  app(
    "refund-policy",
    "finance",
    ["قواعد اعتماد الاسترداد", "Refund approval rules"],
    ["الاعتماد والتعليمات", "Approval and instructions"],
    ShieldCheck,
  ),
  app(
    "products",
    "stock",
    ["المنتجات", "Products"],
    ["الأصناف ووحدات العبوة", "Products and container units"],
    Package,
    ["stock.manage"],
  ),
  app(
    "stock-receipts",
    "stock",
    ["التوريدات والدفعات", "Stock receipts & batches"],
    ["الاستلام والصلاحية", "Receiving and expiry"],
    Truck,
    ["stock.manage"],
  ),
  app(
    "containers",
    "stock",
    ["العبوات والعزل", "Containers & quarantine"],
    ["العزل ورفع العزل", "Quarantine and release"],
    Layers,
    ["stock.manage"],
  ),
  app(
    "stock-reconciliation",
    "stock",
    ["الجرد والتسويات", "Counts & reconciliation"],
    ["مراجعة فروق المخزون", "Review inventory discrepancies"],
    ClipboardList,
    ["stock.manage"],
  ),
  app(
    "stock-movements",
    "stock",
    ["الهالك وحركة المخزون", "Waste & stock movements"],
    ["تسجيل ومراجعة الحركات", "Record and review movements"],
    History,
    ["stock.manage"],
  ),
  app(
    "expiry-alerts",
    "stock",
    ["تنبيهات الصلاحية", "Expiry alerts"],
    ["إعداد فترة التنبيه", "Configure expiry warning period"],
    Clock,
  ),
  app(
    "report-visits",
    "reports",
    ["تقارير الزيارات والحضور", "Visits & attendance reports"],
    ["الزيارات وعدم الحضور", "Visits and no shows"],
    FileBarChart,
    ["reports.read"],
  ),
  app(
    "report-queue",
    "reports",
    ["الانتظار واستخدام الغرفة", "Queue & room reports"],
    ["الانتظار والإشغال", "Waiting and room occupancy"],
    Clock,
    ["reports.read"],
  ),
  app(
    "report-finance",
    "reports",
    ["التقارير المالية", "Financial reports"],
    ["المقبوضات والأرصدة", "Receipts and balances"],
    FileBarChart,
    ["reports.read"],
  ),
  app(
    "report-clinical",
    "reports",
    ["التقارير السريرية", "Clinical reports"],
    ["الأطباء والتشخيصات والتطعيمات", "Clinicians, diagnoses and vaccinations"],
    Stethoscope,
    ["reports.read"],
  ),
  app(
    "report-stock",
    "reports",
    ["تقارير المخزون", "Inventory reports"],
    ["الاستخدام والفروق والصلاحية", "Usage, discrepancies and expiry"],
    Package,
    ["reports.read"],
  ),
  app(
    "print-templates",
    "system",
    ["قوالب الطباعة", "Print templates"],
    ["التصميم والمعاينة والاعتماد", "Design, preview and publish"],
    Printer,
    ["printing.manage"],
  ),
  app(
    "backups-local",
    "system",
    ["النسخ الاحتياطي المحلي", "Local backups"],
    ["سجل النسخ وإنشاء نسخة", "Backup history and snapshots"],
    DatabaseBackup,
    ["backup.manage"],
  ),
  app(
    "backups-cloud",
    "system",
    ["النسخ الاحتياطي السحابي", "Cloud backups"],
    ["التهيئة والرفع المشفر", "Configuration and encrypted upload"],
    UploadCloud,
    ["backup.manage"],
  ),
  app(
    "recovery-package",
    "system",
    ["حزمة الاسترداد", "Recovery package"],
    ["تجهيز وتنزيل الحزمة", "Prepare and download recovery material"],
    Archive,
    ["backup.manage"],
  ),
  app(
    "backup-export",
    "system",
    ["تصدير النسخ المشفرة", "Encrypted backup export"],
    ["تنزيل النسخ الفعلية", "Download actual encrypted backups"],
    Download,
    ["backup.manage"],
  ),
  app(
    "system-health",
    "system",
    ["حالة النظام والتخزين", "System & storage health"],
    ["متابعة صحة النظام", "Monitor system health"],
    Database,
  ),
];
export function administrationApplication(id: string) {
  return administrationApplications.find(
    (application) => application.id === id,
  );
}
export function administrationApplicationAllowed(
  actor: Actor | null,
  application: AdministrationApplication,
) {
  if (actor?.applicationLevels)
    return (
      actor.portal === "staff" &&
      (actor.applicationLevels[application.id] || 0) >= 1
    );
  const has = (permission: string) => resourceAccess(actor, permission);
  return (
    actor?.portal === "staff" &&
    application.permissions.some(has) &&
    (application.allPermissions || []).every(has)
  );
}
export function visibleAdministrationApplications(actor: Actor | null) {
  return administrationApplications.filter((application) =>
    administrationApplicationAllowed(actor, application),
  );
}

// Preserve bookmarks to the former grouped pages without exposing unrelated sections.
export function legacyAdministrationApplication(
  page: string,
  section?: string,
): { page: string; section?: string } | undefined {
  if (["growth-references", "growth-metrics"].includes(page))
    return { page: "vitals" };
  if (page === "stock") return { page: "products" };
  if (page === "reports") return { page: "report-visits" };
  if (page === "finance") return { page: "refunds" };
  if (page !== "settings") return undefined;
  const settings: Record<string, string> = {
    clinic: "clinic",
    schedule: "hours",
    vitals: "vitals",
    clinicalMasterData: "medications",
    stock: "expiry-alerts",
    paymentChannels: "payment-channels",
    users: "team",
    policies: "policies",
    printing: "print-templates",
    growth: "vitals",
    backup: "backups-local",
  };
  return { page: settings[section || ""] || "administration" };
}
