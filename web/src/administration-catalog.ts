import {
  Archive,
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ChartLine,
  ChartNoAxesCombined,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Clock,
  Database,
  DatabaseBackup,
  Download,
  FileBarChart,
  FileText,
  FlaskConical,
  Globe,
  HeartPulse,
  KeyRound,
  Pill,
  Printer,
  SlidersHorizontal,
  Stethoscope,
  Syringe,
  UploadCloud,
  Users,
  type LucideIcon,
} from "lucide-react";

export type AdministrationText = [string, string];
export type AdministrationSection = {
  id: string;
  title: AdministrationText;
  description: AdministrationText;
  icon?: LucideIcon;
  applicationId?: string;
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
  applicationId?: string,
): AdministrationSection => ({ id, title, description, icon, applicationId });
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
export const administrationApplications: AdministrationApplication[] = [
  app(
    "clinic",
    "clinic",
    ["بيانات العيادة", "Clinic details"],
    ["البيانات والخدمات والتواصل", "Details, services and contact information"],
    Building2,
    undefined,
    [
      section(
        "identity",
        ["هوية العيادة", "Clinic identity"],
        ["اسم العيادة والتخصص والشعار", "Clinic name, specialty and branding"],
        Building2,
      ),
      section(
        "services",
        ["خدمات العيادة", "Clinic services"],
        ["الخدمات المنشورة في بوابة العيادة", "Published clinic services"],
        SlidersHorizontal,
      ),
      section(
        "contact",
        ["العنوان والتوصيل", "Address & delivery"],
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
        ["مواعيد العمل", "Working hours"],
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
    "booking-capacity",
    "clinic",
    ["سعة الحجز", "Booking capacity"],
    [
      "السعة اليومية وحدود حجز بوابة ولي الأمر",
      "Daily capacity and guardian portal booking limits",
    ],
    Users,
    undefined,
    [
      section(
        "daily",
        ["السعة اليومية", "Daily capacity"],
        [
          "حدود الحجز حسب اليوم ونوع الزيارة",
          "Booking limits by day and visit type",
        ],
        Users,
        "daily-capacity",
      ),
      section(
        "portal",
        ["حجز بوابة ولي الأمر", "Guardian portal booking"],
        [
          "الحدود اليومية والإجمالية للحجز الإلكتروني",
          "Daily and total online booking limits",
        ],
        CalendarDays,
        "portal-capacity",
      ),
    ],
    [
      "نظّم سعة الحجز في العيادة والبوابة",
      "Manage clinic and portal booking capacity",
    ],
  ),
  app(
    "registration-policy",
    "clinic",
    ["قواعد تسجيل الزيارات والحجز", "Registration & booking rules"],
    [
      "قواعد الحجز والتسجيل والتعارضات والتعديل والإلغاء",
      "Booking and registration rules, conflicts, edits and cancellation",
    ],
    ClipboardCheck,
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
    "payment-methods",
    "clinic",
    ["طرق الدفع", "Payment methods"],
    [
      "الطرق الرئيسية والطرق الفرعية الاختيارية",
      "Main methods and optional submethods",
    ],
    CreditCard,
  ),
  app(
    "team",
    "team",
    ["فريق العيادة", "Clinic team"],
    [
      "حسابات الأطباء والاستقبال والإدارة وصلاحياتها",
      "Doctor, reception and administrator accounts and access",
    ],
    Users,
    ["users.manage"],
    accounts,
    ["فريق بصلاحيات واضحة", "Access for your team"],
  ),
  app(
    "roles",
    "team",
    ["إدارة الأدوار", "Role management"],
    [
      "الأدوار وصلاحيات الحسابات المرتبطة بها",
      "Roles and shared account permissions",
    ],
    KeyRound,
    ["users.manage"],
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
    "vitals",
    "clinical",
    [
      "الشكوى والقياسات والعلامات الحيوية",
      "Complaint, measurements & vital signs",
    ],
    ["الحقول والوحدات", "Measurement fields and units"],
    HeartPulse,
    undefined,
    [
      section(
        "complaint",
        ["الشكوى", "Complaint"],
        [
          "إعداد حقل الشكوى الرئيسية وتسجيلها مع الزيارة",
          "Configure the chief complaint recorded with each visit",
        ],
        ClipboardList,
      ),
      section(
        "measurements",
        ["القياسات والعلامات الحيوية", "Measurements & vital signs"],
        [
          "إدارة القياسات والوحدات والحقول المرتبطة",
          "Manage measurements, units and linked fields",
        ],
        HeartPulse,
      ),
    ],
    [
      "إعداد الشكوى والقياسات والعلامات الحيوية",
      "Manage complaint, measurements & vital signs",
    ],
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
    "vaccinations",
    "clinical",
    ["جدول التطعيمات", "Vaccination schedule"],
    [
      "أسماء التطعيمات والجرعات والأعمار المستهدفة",
      "Vaccine names, doses and target ages",
    ],
    Syringe,
    undefined,
    [],
    ["جدول التطعيمات", "Vaccination schedule"],
  ),
  app(
    "diagnoses",
    "clinical",
    ["دليل التشخيصات", "Diagnosis catalog"],
    ["أسماء ورموز التشخيصات", "Diagnosis names and codes"],
    FileText,
  ),
  app(
    "investigations",
    "clinical",
    ["الفحوصات", "Investigation catalog"],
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
    "collections",
    "reports",
    ["التحصيل والزيارات", "Collections and visits"],
    [
      "ملخص الزيارات والمدفوعات والاستردادات",
      "Visits, payments and refunds at a glance",
    ],
    ChartNoAxesCombined,
    ["reports.read"],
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
    "report-clinical",
    "reports",
    ["التقارير السريرية", "Clinical reports"],
    ["الأطباء والتشخيصات والتطعيمات", "Clinicians, diagnoses and vaccinations"],
    Stethoscope,
    ["reports.read"],
  ),
  app(
    "print-templates",
    "clinical",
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
export function administrationApplicationPermissionId(id: string) {
  if (id === "booking-capacity") return "daily-capacity";
  return id === "collections" ? "report-finance" : id;
}
export function administrationApplicationPermissionIds(id: string) {
  if (id === "booking-capacity") return ["daily-capacity", "portal-capacity"];
  return id === "team"
    ? ["team", "administrators"]
    : [administrationApplicationPermissionId(id)];
}
