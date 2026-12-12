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
  History,
  KeyRound,
  LayoutPanelTop,
  MessageSquare,
  Pill,
  Printer,
  SlidersHorizontal,
  Stethoscope,
  Syringe,
  UploadCloud,
  Users,
  Workflow,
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
    { id: "clinic", title: ["العيادة والحجز", "Clinic & Booking"] },
    { id: "team", title: ["الفريق والأمان", "Team & Security"] },
    {
      id: "clinical",
      title: ["الإعداد الطبي", "Clinical Setup"],
    },
    { id: "workflow", title: ["سير العمل والسياسات", "Workflow & Policies"] },
    { id: "reports", title: ["التقارير", "Reports"] },
    {
      id: "system",
      title: ["المستندات وحماية البيانات", "Documents & Data Protection"],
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
    ["الحسابات والصلاحيات", "Accounts & Access"],
    [
      "راجع الحسابات والصلاحيات واستعد الوصول عند الحاجة.",
      "Review accounts, access and password recovery.",
    ],
  ),
  section(
    "new",
    ["حساب جديد", "New Account"],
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
    "Organize Your Clinic",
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
    ["بيانات العيادة", "Clinic Details"],
    ["البيانات والخدمات والتواصل", "Details, services and contact information"],
    Building2,
    undefined,
    [
      section(
        "identity",
        ["هوية العيادة", "Clinic Identity"],
        ["اسم العيادة والتخصص والشعار", "Clinic name, specialty and branding"],
        Building2,
      ),
      section(
        "services",
        ["خدمات العيادة", "Clinic Services"],
        ["الخدمات المنشورة في بوابة العيادة", "Published clinic services"],
        SlidersHorizontal,
      ),
      section(
        "contact",
        ["العنوان والتواصل", "Address & Contacts"],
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
    ["ساعات العمل", "Working Hours"],
    ["يوم تشغيل العيادة ومواعيد الحجز", "Clinic workday and booking hours"],
    Clock,
    undefined,
    [
      section(
        "workday",
        ["الإغلاق التلقائي للزيارات", "Automatic Visit Closure"],
        [
          "موعد إغلاق الزيارات وإتاحة تسجيل الحضور حتى موعد الإغلاق",
          "Visit closure time and attendance until the cutoff",
        ],
        Clock,
      ),
      section(
        "booking-hours",
        ["مواعيد العمل", "Working Hours"],
        [
          "المواعيد الأسبوعية المتاحة للحجز",
          "Weekly hours available for booking",
        ],
        CalendarDays,
      ),
      section(
        "holidays",
        ["أجازات العيادة", "Clinic Holidays"],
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
    ["أنواع الزيارات والأسعار", "Visit Types & Fees"],
    ["المدد والأجور", "Visit duration and fees"],
    CalendarDays,
  ),
  app(
    "booking-capacity",
    "clinic",
    ["سعة الحجز", "Booking Capacity"],
    [
      "السعة اليومية وحدود حجز بوابة ولي الأمر",
      "Daily capacity and guardian portal booking limits",
    ],
    Users,
  ),
  app(
    "registration-policy",
    "clinic",
    ["قواعد تسجيل وحجز الزيارات", "Registration & Booking Rules"],
    [
      "قواعد الحجز والتسجيل والتعارضات والتعديل والإلغاء",
      "Booking and registration rules, conflicts, edits and cancellation",
    ],
    ClipboardCheck,
  ),
  app(
    "registration-sources",
    "clinic",
    ["مصادر التسجيل والحجز", "Registration & Booking Sources"],
    [
      "الخيارات والترتيب والمصادر الافتراضية",
      "Choices, order and default sources",
    ],
    ClipboardList,
  ),
  app(
    "payment-methods",
    "clinic",
    ["طرق الدفع", "Payment Methods"],
    [
      "الطرق الرئيسية والطرق الفرعية الاختيارية",
      "Main methods and optional submethods",
    ],
    CreditCard,
  ),
  app(
    "roles",
    "team",
    ["إدارة الأدوار", "Role Management"],
    [
      "الأدوار وصلاحيات الحسابات المرتبطة بها",
      "Roles and shared account permissions",
    ],
    KeyRound,
    ["users.manage"],
  ),
  app(
    "team",
    "team",
    ["فريق العيادة", "Clinic Team"],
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
    "security",
    "team",
    ["أمان الجلسات والوصول", "Session & Access Security"],
    [
      "تشغيل بوابة ولي الأمر والجلسات والوصول الخارجي",
      "Guardian portal, sessions and remote access",
    ],
    KeyRound,
  ),
  app(
    "clinical-tabs",
    "clinical",
    ["عناصر الكشف على المرضى", "Patient Examination Items"],
    [
      "إظهار وإخفاء وترتيب وتسمية تابات الكشف وإضافة تابات جديدة",
      "Show, hide, order and rename examination tabs, and add new ones",
    ],
    LayoutPanelTop,
  ),
  app(
    "vitals",
    "clinical",
    [
      "الشكوى والقياسات والعلامات الحيوية",
      "Complaint, Measurements & Vital Signs",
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
        ["القياسات والعلامات الحيوية", "Measurements & Vital Signs"],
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
    ["مراجع ومعايير النمو", "Growth References & Standards"],
    [
      "المراجع الرسمية والخاصة وجداول النمو",
      "Official and custom references and growth tables",
    ],
    ChartLine,
  ),
  app(
    "medications",
    "clinical",
    ["دليل الأدوية", "Medicine Catalog"],
    ["القائمة السريرية المحلية", "Clinic medicine catalog"],
    Pill,
  ),
  app(
    "examination",
    "clinical",
    ["الفحص الطبى", "Medical Examination"],
    ["البنود وأنواع الإدخال والاختيارات", "Fields, input types and choices"],
    Stethoscope,
  ),
  app(
    "medical-history",
    "clinical",
    ["التاريخ المرضى", "Medical History"],
    [
      "بنود التاريخ العام والعائلي والجراحي",
      "General, family and surgical history fields",
    ],
    FileText,
  ),
  app(
    "vaccinations",
    "clinical",
    ["جدول التطعيمات", "Vaccination Schedule"],
    [
      "أسماء التطعيمات والجرعات والأعمار المستهدفة",
      "Vaccine names, doses and target ages",
    ],
    Syringe,
    undefined,
    [],
    ["جدول التطعيمات", "Vaccination Schedule"],
  ),
  app(
    "treatment-plans",
    "clinical",
    ["خطط العلاج الجاهزة", "Ready Treatment Plans"],
    [
      "خطط علاج مسجلة مسبقًا يختار منها الطبيب أثناء الكشف",
      "Saved treatment plans the doctor can pick during the examination",
    ],
    ClipboardList,
  ),
  app(
    "diagnoses",
    "clinical",
    ["دليل التشخيصات", "Diagnosis Catalog"],
    ["أسماء ورموز التشخيصات", "Diagnosis names and codes"],
    FileText,
  ),
  app(
    "investigations",
    "clinical",
    ["الفحوصات", "Investigation Catalog"],
    ["دليل أسماء الفحوص", "Investigation names"],
    FlaskConical,
  ),
  app(
    "notifications",
    "workflow",
    ["الإشعارات", "Notifications"],
    [
      "ما يصل إلى الجرس وطريقة التنبيه",
      "What reaches the bell and how people are alerted",
    ],
    Bell,
    undefined,
    [
      section(
        "settings",
        ["إعدادات الإشعارات", "Notification Settings"],
        [
          "تشغيل الإشعارات وأنواعها وطريقة التنبيه",
          "Turn notifications and their types on or off, and choose how people are alerted",
        ],
        Bell,
      ),
      section(
        "history",
        ["سجل الإشعارات", "Notification Log"],
        [
          "الإشعارات التي وصلت ولمن وصلت وهل قُرئت",
          "Notifications delivered, who received them and whether they were read",
        ],
        History,
      ),
    ],
    ["إشعارات تهمّ فريقك", "Notifications that matter to your team"],
  ),
  app(
    "portal-messages",
    "workflow",
    ["رسائل بوابة ولي الأمر", "Guardian Portal Messages"],
    [
      "تشغيل الرسائل والمرفقات المسموحة ومواعيد الإرسال",
      "Availability, allowed attachments and sending hours",
    ],
    MessageSquare,
  ),
  app(
    "workflow-mode",
    "workflow",
    ["طريقة العمل", "Workflow Mode"],
    [
      "مساحتا الطبيب والاستقبال أو مساحة العيادة المدمجة",
      "Separate doctor and reception workspaces or one combined clinic workspace",
    ],
    Workflow,
    ["settings.manage"],
  ),
  app(
    "policies",
    "workflow",
    ["سياسات العيادة", "Clinic Policies"],
    ["الخصوصية والشروط والاسترداد", "Privacy, terms and refund policies"],
    FileText,
    undefined,
    [
      section(
        "versions",
        ["السياسات المنشورة", "Policy Versions"],
        ["راجع السياسات وإصداراتها.", "Review policies and their versions."],
      ),
      section(
        "new",
        ["إصدار سياسة جديد", "New Policy Version"],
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
    ["التحصيل والزيارات", "Collections and Visits"],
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
    ["تقارير الزيارات والحضور", "Visits & Attendance Reports"],
    ["الزيارات وعدم الحضور", "Visits and no-shows"],
    FileBarChart,
    ["reports.read"],
  ),
  app(
    "report-queue",
    "reports",
    ["الانتظار واستخدام الغرفة", "Queue & Room Reports"],
    ["الانتظار والإشغال", "Waiting and room occupancy"],
    Clock,
    ["reports.read"],
  ),
  app(
    "report-clinical",
    "reports",
    ["التقارير السريرية", "Clinical Reports"],
    ["الأطباء والتشخيصات والتطعيمات", "Clinicians, diagnoses and vaccinations"],
    Stethoscope,
    ["reports.read"],
  ),
  app(
    "print-templates",
    "clinical",
    ["قوالب الطباعة", "Print Templates"],
    ["التصميم والمعاينة والاعتماد", "Design, preview and publish"],
    Printer,
    ["printing.manage"],
  ),
  app(
    "backups-local",
    "system",
    ["النسخ الاحتياطي المحلي", "Local Backups"],
    ["سجل النسخ وإنشاء نسخة", "Backup history and snapshots"],
    DatabaseBackup,
    ["backup.manage"],
  ),
  app(
    "backups-cloud",
    "system",
    ["النسخ الاحتياطي السحابي", "Cloud Backups"],
    ["التهيئة والرفع المشفر", "Configuration and encrypted upload"],
    UploadCloud,
    ["backup.manage"],
  ),
  app(
    "recovery-package",
    "system",
    ["حزمة الاسترداد", "Recovery Package"],
    ["تجهيز وتنزيل الحزمة", "Prepare and download recovery material"],
    Archive,
    ["backup.manage"],
  ),
  app(
    "backup-export",
    "system",
    ["تصدير النسخ المشفرة", "Encrypted Backup Export"],
    ["تنزيل النسخ الفعلية", "Download encrypted backup files"],
    Download,
    ["backup.manage"],
  ),
  app(
    "system-health",
    "system",
    ["حالة النظام والتخزين", "System & Storage Health"],
    ["متابعة صحة النظام", "Monitor system health"],
    Database,
  ),
  app(
    "internet-access",
    "system",
    ["الوصول عبر الإنترنت", "Internet Access"],
    [
      "إتاحة البوابتين عبر عنوان على الإنترنت",
      "Publish the portals on an internet address",
    ],
    Globe,
    ["settings.manage"],
  ),
];
export function administrationApplication(id: string) {
  return administrationApplications.find(
    (application) => application.id === id,
  );
}
export function administrationApplicationPermissionId(id: string) {
  return id === "collections" ? "report-finance" : id;
}
export function administrationApplicationPermissionIds(id: string) {
  return id === "team"
    ? ["team", "administrators"]
    : [administrationApplicationPermissionId(id)];
}
