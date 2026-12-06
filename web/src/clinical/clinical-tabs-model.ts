import {
  Activity,
  Apple,
  BarChart3,
  Baby,
  Bone,
  Brain,
  CalendarDays,
  ClipboardList,
  Droplet,
  Ear,
  Eye,
  FilePenLine,
  FileText,
  FlaskConical,
  HeartPulse,
  Microscope,
  NotebookPen,
  Pill,
  Ruler,
  ShieldPlus,
  Smile,
  Stethoscope,
  Syringe,
  Thermometer,
  Wind,
  type LucideIcon,
} from "lucide-react";
import type { Row } from "../shared/api";
import { activeExaminationFields } from "./examination-values";

// Keep these lists aligned with internal/config/clinical_tabs.go.
export const clinicalTabIcons: Record<string, LucideIcon> = {
  stethoscope: Stethoscope,
  clipboard: ClipboardList,
  file: FileText,
  chart: BarChart3,
  pen: FilePenLine,
  pill: Pill,
  syringe: Syringe,
  calendar: CalendarDays,
  heart: HeartPulse,
  activity: Activity,
  brain: Brain,
  eye: Eye,
  ear: Ear,
  baby: Baby,
  thermometer: Thermometer,
  bone: Bone,
  smile: Smile,
  notebook: NotebookPen,
  microscope: Microscope,
  droplet: Droplet,
  wind: Wind,
  apple: Apple,
  ruler: Ruler,
  flask: FlaskConical,
  shield: ShieldPlus,
};

export type BuiltinClinicalTab = {
  id: string;
  nameAr: string;
  nameEn: string;
  icon: string;
  descriptionAr: string;
  descriptionEn: string;
};

// The physician workspace order before any administrator customization.
export const builtinClinicalTabs: BuiltinClinicalTab[] = [
  {
    id: "visitIntake",
    nameAr: "القياسات والعلامات الحيوية",
    nameEn: "Measurements and Vital Signs",
    icon: "stethoscope",
    descriptionAr: "قياسات الزيارة ومقارنتها بالزيارات السابقة",
    descriptionEn: "Visit measurements compared with earlier visits",
  },
  {
    id: "clinicalProfile",
    nameAr: "التاريخ المرضى",
    nameEn: "Medical History",
    icon: "clipboard",
    descriptionAr: "الحساسية والأمراض المزمنة والتاريخ المرضى",
    descriptionEn: "Allergies, chronic conditions and history",
  },
  {
    id: "medicalExamination",
    nameAr: "الفحص الطبى",
    nameEn: "Medical Examination",
    icon: "stethoscope",
    descriptionAr: "بنود الفحص المعدة فى تطبيق الفحص الطبى",
    descriptionEn: "Fields configured for the medical examination",
  },
  {
    id: "diagnosis",
    nameAr: "التشخيص",
    nameEn: "Diagnosis",
    icon: "clipboard",
    descriptionAr: "الشكوى والتشخيص",
    descriptionEn: "Complaint and diagnosis",
  },
  {
    id: "growth",
    nameAr: "النمو",
    nameEn: "Growth",
    icon: "chart",
    descriptionAr: "منحنيات ومؤشرات النمو",
    descriptionEn: "Growth charts and indicators",
  },
  {
    id: "vaccine",
    nameAr: "التطعيم",
    nameEn: "Vaccination",
    icon: "syringe",
    descriptionAr: "تسجيل التطعيمات والجرعات القادمة",
    descriptionEn: "Vaccination records and next doses",
  },
  {
    id: "test",
    nameAr: "الفحوصات",
    nameEn: "Tests",
    icon: "stethoscope",
    descriptionAr: "طلب الفحوصات ونتائجها",
    descriptionEn: "Test requests and results",
  },
  {
    id: "prescription",
    nameAr: "الروشتة",
    nameEn: "Prescription",
    icon: "pill",
    descriptionAr: "الأدوية والجرعات",
    descriptionEn: "Medicines and doses",
  },
  {
    id: "treatmentPlan",
    nameAr: "خطة العلاج",
    nameEn: "Treatment Plan",
    icon: "pen",
    descriptionAr: "تعليمات وخطة العلاج",
    descriptionEn: "Treatment instructions and plan",
  },
  {
    id: "followup",
    nameAr: "متابعة",
    nameEn: "Follow-Up",
    icon: "calendar",
    descriptionAr: "موعد ونوع المتابعة",
    descriptionEn: "Follow-up type and date",
  },
];

export const customClinicalTabKindPrefix = "custom_tab:";
export const isCustomClinicalTab = (id: string) => id.startsWith("custom-");
export const customClinicalTabKind = (id: string) =>
  customClinicalTabKindPrefix + id;
export const isCustomClinicalTabKind = (kind: unknown) =>
  typeof kind === "string" && kind.startsWith(customClinicalTabKindPrefix);

export function newCustomClinicalTabId() {
  const random = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  return "custom-" + random.toLowerCase();
}

export type ClinicalTabSetting = {
  id: string;
  custom?: boolean;
  enabled: boolean;
  nameAr?: string;
  nameEn?: string;
  icon?: string;
  fields?: Row[];
};
export type ClinicalTabsSetting = {
  defaultTab?: string;
  tabs: ClinicalTabSetting[];
};

/** Every configurable tab in display order, including unlisted built-ins. */
export function editableClinicalTabs(
  setting?: ClinicalTabsSetting | null,
): ClinicalTabSetting[] {
  const listed = Array.isArray(setting?.tabs) ? setting!.tabs : [];
  const known = new Set(builtinClinicalTabs.map((tab) => tab.id));
  const result = listed.filter(
    (tab) => tab.custom || known.has(tab.id),
  ) as ClinicalTabSetting[];
  const present = new Set(result.map((tab) => tab.id));
  for (const tab of builtinClinicalTabs)
    if (!present.has(tab.id)) result.push({ id: tab.id, enabled: true });
  return result.map((tab) => ({ ...tab }));
}

export type ResolvedClinicalTab = {
  id: string;
  custom: boolean;
  nameAr: string;
  nameEn: string;
  icon: LucideIcon;
  fields: Row[];
};

export function clinicalTabName(tab: ClinicalTabSetting, ar: boolean) {
  const builtin = builtinClinicalTabs.find((item) => item.id === tab.id);
  const own = (ar ? tab.nameAr : tab.nameEn)?.trim();
  const other = (ar ? tab.nameEn : tab.nameAr)?.trim();
  if (own) return own;
  if (builtin) return ar ? builtin.nameAr : builtin.nameEn;
  return other || "";
}

export function clinicalTabIcon(tab: ClinicalTabSetting): LucideIcon {
  const builtin = builtinClinicalTabs.find((item) => item.id === tab.id);
  return (
    clinicalTabIcons[tab.icon || ""] ||
    clinicalTabIcons[builtin?.icon || ""] ||
    (tab.custom ? NotebookPen : Stethoscope)
  );
}

/**
 * Applies the administrator layout to the tabs this user may open. Built-in
 * tabs outside `available` stay hidden; custom tabs need `allowCustom`.
 */
export function resolveClinicalTabs(
  setting: ClinicalTabsSetting | null | undefined,
  available: string[],
  allowCustom: boolean,
): ResolvedClinicalTab[] {
  const ordered = editableClinicalTabs(setting);
  const configured = new Set(ordered.map((tab) => tab.id));
  // Tabs not managed by the layout (for example "records") keep their place first.
  const unmanaged = available
    .filter((id) => !configured.has(id))
    .map((id) => ({ id, enabled: true }) as ClinicalTabSetting);
  return [...unmanaged, ...ordered]
    .filter(
      (tab) =>
        tab.enabled &&
        (tab.custom
          ? allowCustom &&
            isCustomClinicalTab(tab.id) &&
            activeExaminationFields(tab.fields).length > 0
          : available.includes(tab.id)),
    )
    .map((tab) => ({
      id: tab.id,
      custom: !!tab.custom,
      nameAr: clinicalTabName(tab, true),
      nameEn: clinicalTabName(tab, false),
      icon: clinicalTabIcon(tab),
      fields: activeExaminationFields(tab.fields),
    }));
}

export function initialClinicalTab(
  setting: ClinicalTabsSetting | null | undefined,
  tabs: { id: string }[],
) {
  const preferred = setting?.defaultTab;
  return (
    (preferred && tabs.find((tab) => tab.id === preferred)?.id) ||
    tabs[0]?.id ||
    ""
  );
}

/** The tab name saved with a custom-tab record, or undefined for other kinds. */
export function customTabRecordTitle(record: Row, ar: boolean) {
  if (!isCustomClinicalTabKind(record?.kind)) return undefined;
  let body: Row = {};
  try {
    body =
      typeof record.body === "string"
        ? JSON.parse(record.body)
        : record.body || {};
  } catch {
    body = {};
  }
  return (
    (ar ? body.tabNameAr : body.tabNameEn) || body.tabNameAr || body.tabNameEn
  );
}
