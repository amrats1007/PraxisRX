import {
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  FileHeart,
  HeartHandshake,
  MessageCircle,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import { useApp } from "./ui";
import "./portal-guide.css";

type GuideStep = {
  icon: LucideIcon;
  title: string;
  description: string;
  tips: string[];
};

export function PortalGuide({ portal }: { portal: "staff" | "guardian" }) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const guardian = portal === "guardian";
  const GuideIcon = guardian ? HeartHandshake : ClipboardCheck;
  const steps: GuideStep[] = guardian
    ? [
        {
          icon: ClipboardList,
          title: ar ? "قبل الموعد" : "Before your appointment",
          description: ar
            ? "جهّز ما تريد مناقشته مع الطبيب."
            : "Prepare what you would like to discuss.",
          tips: ar
            ? [
                "دوّن سبب الزيارة والأسئلة التي تريد طرحها.",
                "جهّز أسماء الأدوية ونتائج الفحوصات السابقة إن وجدت.",
              ]
            : [
                "Note the reason for the visit and any questions you have.",
                "Have medication names and any previous test results ready.",
              ],
        },
        {
          icon: CalendarDays,
          title: ar ? "يوم الزيارة" : "On the day",
          description: ar
            ? "رتّب حضورك وتابع حالة الحجز."
            : "Plan your arrival and check your booking.",
          tips: ar
            ? [
                "راجع تاريخ الموعد وحالة الحجز من حسابك.",
                "تواصل مع العيادة إذا احتجت إلى تعديل الموعد.",
              ]
            : [
                "Check the appointment date and booking status in your account.",
                "Contact the clinic if you need to change your appointment.",
              ],
        },
        {
          icon: FileHeart,
          title: ar ? "بعد الزيارة" : "After your visit",
          description: ar
            ? "احتفظ بتفاصيل الرعاية في متناولك."
            : "Keep care details within reach.",
          tips: ar
            ? [
                "راجع ما أتيح لك من سجل المريض ونتائج الفحوصات.",
                "تابع طلبات الحجز ورسائل العيادة من البوابة.",
              ]
            : [
                "Review the records and test results shared with you.",
                "Follow booking requests and clinic messages in the portal.",
              ],
        },
      ]
    : [
        {
          icon: ClipboardList,
          title: ar ? "استقبال واضح" : "An organised reception",
          description: ar
            ? "ابدأ ببيانات دقيقة وقائمة مرتبة."
            : "Start with accurate details and an orderly queue.",
          tips: ar
            ? [
                "راجع هوية المريض وبيانات التواصل قبل تسجيل الزيارة.",
                "تابع الحضور وترتيب الانتظار من مساحة الاستقبال.",
              ]
            : [
                "Check patient identity and contact details before registration.",
                "Follow attendance and queue order in the reception workspace.",
              ],
        },
        {
          icon: Stethoscope,
          title: ar ? "توثيق يجمع الصورة" : "A clear clinical picture",
          description: ar
            ? "اجعل تفاصيل الزيارة سهلة الرجوع."
            : "Make visit details easy to find again.",
          tips: ar
            ? [
                "اختر المريض من قائمة المرضى بالغرفة لبدء الكشف.",
                "سجّل تفاصيل الزيارة وراجع بيانات الزيارات السابقة عند الحاجة.",
              ]
            : [
                "Select a patient from the room list to begin the consultation.",
                "Record the visit and refer to previous visits when needed.",
              ],
        },
        {
          icon: MessageCircle,
          title: ar ? "متابعة متصلة" : "Connected follow-up",
          description: ar
            ? "أكمل التنسيق بعد انتهاء الزيارة."
            : "Keep coordinating beyond the visit.",
          tips: ar
            ? [
                "راجع طلبات المتابعة والحجز المتاحة لحسابك.",
                "استخدم محادثات العيادة للتنسيق مع الفريق وفق صلاحياتك.",
              ]
            : [
                "Review the follow-up and booking requests available to you.",
                "Use clinic conversations to coordinate within your permissions.",
              ],
        },
      ];

  return (
    <section className="portal-guide" aria-labelledby="portal-guide-title">
      <div className="portal-guide-heading">
        <div className="portal-guide-heading-title">
          <span className="portal-guide-icon">
            <GuideIcon size={26} aria-hidden="true" />
          </span>
          <div>
            <span className="portal-guide-kicker">
              {guardian
                ? ar
                  ? "دليل ولي الأمر"
                  : "The guardian guide"
                : ar
                  ? "دليل الفريق"
                  : "The team guide"}
            </span>
            <h2 id="portal-guide-title">
              {guardian
                ? ar
                  ? "زيارة أهدأ تبدأ من هنا"
                  : "A calmer visit starts here"
                : ar
                  ? "يوم منظم، ورعاية متصلة"
                  : "An organised day. Connected care."}
            </h2>
            <p>
              {ar
                ? "افتح كل بطاقة للاطلاع على خطوات بسيطة تساعدك."
                : "Open a card for a few simple steps to help you along."}
            </p>
          </div>
        </div>
      </div>
      <div className="portal-guide-steps">
        {steps.map((step, index) => (
          <details className="portal-guide-step" key={index}>
            <summary>
              <span className="portal-guide-step-icon" aria-hidden="true">
                <step.icon size={23} />
              </span>
              <span className="portal-guide-step-copy">
                <span className="portal-guide-step-title">
                  <strong>{step.title}</strong>
                  <ChevronDown size={18} aria-hidden="true" />
                </span>
                <span className="portal-guide-step-description">
                  {step.description}
                </span>
              </span>
              <span className="portal-guide-step-number" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
            </summary>
            <ul>
              {step.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  );
}
