import type { Lang } from "../shared/i18n";

export function guardianPageDescription(page: string, lang: Lang) {
  const copy: Record<string, [string, string]> = {
    home: [
      "رعاية عائلتك ومواعيدها وخدمات العيادة في مكان واحد.",
      "Your family’s care, appointments and clinic services in one place.",
    ],
    children: [
      "تابع المرضى المرتبطين بحسابك وطلبات الإضافة وحدّث بيانات التواصل.",
      "Manage linked patients, registration requests and contact details.",
    ],
    appointments: [
      "اطلب موعدًا وتابع رد العيادة وراجع حجوزاتك المؤكدة.",
      "Request an appointment, follow the clinic’s response and review confirmed bookings.",
    ],
    visits: [
      "راجع زيارات العيادة السابقة والحالية وتفاصيل كل زيارة.",
      "Review past and current clinic visits and the details of each one.",
    ],
    records: [
      "اطّلع على السجلات المحفوظة والتاريخ المرضي ونتائج الفحوصات.",
      "Review saved records, medical history and received test results.",
    ],
    documents: [
      "نزّل المستندات الصادرة أو صدّر السجل الزمني للمريض المختار.",
      "Download issued documents or export the selected patient’s timeline.",
    ],
    finance: [
      "تابع الرسوم والمدفوعات والرصيد وطلبات الاسترداد لكل مريض.",
      "Review each patient’s charges, payments, balance and refund requests.",
    ],
  };
  return copy[page]?.[lang === "ar" ? 0 : 1];
}
