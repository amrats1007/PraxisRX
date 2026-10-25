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
  printLayouts: [
    "لم تُضف قوالب طباعة بعد.",
    "No print layouts have been added yet.",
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
  stockLots: [
    "لم تُسجَّل تشغيلات أو توريدات للمخزون بعد.",
    "No inventory lots or receipts have been recorded yet.",
  ],
  stockContainers: [
    "لم تُسجَّل عبوات في المخزون بعد.",
    "No inventory containers have been recorded yet.",
  ],
  stockMovements: [
    "لا توجد حركات مخزون تطابق خيارات العرض الحالية.",
    "No inventory movements match the current view.",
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
  messageThreads: ["لا توجد محادثات بعد.", "There are no conversations yet."],
  messageThreadSearch: [
    "لا توجد محادثات تطابق البحث.",
    "No conversations match your search.",
  ],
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
  reportStockFlow: [
    "لا توجد حركة لوحدات المخزون ضمن الفترة المحددة.",
    "There is no stock unit flow in the selected period.",
  ],
  reportInventory: [
    "لا توجد أصناف مخزون لعرضها ضمن التقرير.",
    "There are no inventory products to display in this report.",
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
