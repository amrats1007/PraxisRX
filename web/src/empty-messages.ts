import { clinicalEmptyMessages } from "./empty-messages-clinical";
import { patientEmptyMessages } from "./empty-messages-patient";
import { operationsEmptyMessages } from "./empty-messages-operations";

export const emptyMessages = {
  records: ["لا توجد سجلات لعرضها.", "There are no records to display."],
  accessRoles: [
    "لم تُضف أدوار صلاحيات بعد.",
    "No access roles have been added yet.",
  ],
  accessRoleSearch: [
    "لا توجد أدوار صلاحيات تطابق البحث.",
    "No access roles match your search.",
  ],
  accounts: ["لا توجد حسابات لعرضها.", "There are no accounts to display."],
  accountSearch: [
    "لا توجد حسابات تطابق البحث والتصفية.",
    "No accounts match the search and filters.",
  ],
  administrationRecordSearch: [
    "لا توجد نتائج تطابق البحث والتصفية.",
    "No results match the search and filters.",
  ],
  diagnosisCatalog: [
    "لا توجد تشخيصات في الدليل.",
    "No diagnoses are in the catalog.",
  ],
  diagnosisCatalogSearch: [
    "لا توجد بنود مطابقة للبحث.",
    "No entries match your search.",
  ],
  visitTypes: [
    "أضف أول نوع زيارة لتحديد مدته وأسعاره.",
    "Add your first visit type to set its duration and fees.",
  ],
  visitTypeSearch: [
    "لا توجد أنواع مطابقة للبحث والتصفية.",
    "No visit types match the search and filters.",
  ],
  printLayouts: [
    "لم تُضف قوالب طباعة بعد.",
    "No print templates have been added yet.",
  ],
  paymentAllocations: [
    "لم تُوزّع هذه الدفعة على رسوم بعد.",
    "This payment has not been allocated to any charges yet.",
  ],
  settledPayments: [
    "لا توجد مدفوعات مؤكدة لعرضها.",
    "There are no settled payments to display.",
  ],
  patientSettledPayments: [
    "لا توجد مدفوعات مؤكدة لهذا المريض.",
    "There are no settled payments for this patient.",
  ],
  charges: ["لم تُسجَّل رسوم بعد.", "No charges have been recorded yet."],
  patientCharges: [
    "لم تُسجَّل رسوم لهذا المريض.",
    "No charges have been recorded for this patient.",
  ],
  guardianFinanceSelection: [
    "اختر مريضًا لعرض بياناته المالية.",
    "Select a patient to view their financial details.",
  ],
  settingsUnavailable: [
    "هذا القسم غير متاح لحسابك.",
    "This section is not available to your account.",
  ],
  registrationSourceSettings: [
    "لم تُضبط مصادر التسجيل بعد.",
    "Registration sources have not been configured yet.",
  ],
  growthReferenceSettings: [
    "لم تُضبط إعدادات مراجع النمو بعد.",
    "Growth reference settings have not been configured yet.",
  ],
  holidayCalendarSettings: [
    "لم يُضبط جدول الأجازات بعد.",
    "The holiday calendar has not been configured yet.",
  ],
  workdaySettings: [
    "لم تُضبط مواعيد يوم العمل بعد.",
    "Workday hours have not been configured yet.",
  ],
  clinicPolicies: [
    "لم تُضف سياسات للعيادة بعد.",
    "No clinic policies have been added yet.",
  ],
  savedBackups: ["لا توجد نسخ احتياطية محفوظة.", "There are no saved backups."],
  attachmentFiles: [
    "لا توجد مرفقات في هذا القسم.",
    "There are no attachments in this section.",
  ],
  reportDiagnoses: [
    "لم تُسجَّل تشخيصات ضمن الفترة المحددة.",
    "No diagnoses were recorded in the selected period.",
  ],
  reportDoctorWorkload: [
    "لا توجد زيارات مكتملة للأطباء ضمن الفترة المحددة.",
    "There are no completed physician visits in the selected period.",
  ],
  reportVaccinations: [
    "لم تُسجَّل تطعيمات منفّذة ضمن الفترة المحددة.",
    "No administered vaccinations were recorded in the selected period.",
  ],
  linkedChildrenAndRequests: [
    "لا يوجد مرضى مرتبطون بحسابك أو طلبات ربط لعرضها.",
    "There are no linked patients or patient-link requests to display.",
  ],
  ...clinicalEmptyMessages,
  ...patientEmptyMessages,
  ...operationsEmptyMessages,
} as const;

export type EmptyMessageContext = keyof typeof emptyMessages;
