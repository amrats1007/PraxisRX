import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useApp } from "./ui";
import {
  readWorkspaceLocation,
  workspaceNavigation,
  workspacePageTitle,
} from "./workspace-model";
import "./reception.css";
export function ReceptionApplications({ exclude }: { exclude?: string } = {}) {
  const { actor, lang, t, navigate, receptionAccessPending } = useApp();
  const location = readWorkspaceLocation();
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const descriptions: Record<string, [string, string]> = {
    dashboard: ["ملخص اليوم والوصول السريع", "Your day at a glance"],
    reception: [
      "الحجز وتسجيل الحضور ومتابعة الزيارات",
      "Bookings, arrivals and visit follow-up",
    ],
    patients: [
      "بحث وتسجيل وإدارة بيانات المرضى",
      "Find, register and manage patients",
    ],
    "booking-requests": [
      "متابعات الطبيب واستكمال حجز الزيارات",
      "Doctor follow-ups and visit booking",
    ],
    "patient-file": [
      "بيانات المريض وزياراته وسجلاته",
      "Patient details, visits and records",
    ],
    "patient-merge": [
      "مراجعة السجلات المكررة ودمجها",
      "Review and merge duplicate records",
    ],
  };
  return (
    <nav
      className="reception-app-cards"
      aria-label={
        lang === "ar" ? "تطبيقات الاستقبال" : "Reception applications"
      }
    >
      {workspaceNavigation(actor, "work")
        .filter((item) => item.id !== "dashboard" && item.id !== exclude)
        .map((item) => {
          const title = workspacePageTitle(item.id, lang, t);
          return (
            <button
              key={item.id}
              disabled={receptionAccessPending}
              className="reception-app-card"
              data-primary={item.id === "reception" || undefined}
              aria-label={title}
              aria-current={location.page === item.id ? "page" : undefined}
              onClick={() => navigate?.(item.id)}
            >
              <item.icon size={24} aria-hidden="true" />
              <span className="reception-app-card-copy">
                <strong>
                  <span title={title}>{title}</span>
                </strong>
                <small title={descriptions[item.id]?.[ar ? 0 : 1]}>
                  {descriptions[item.id]?.[ar ? 0 : 1]}
                </small>
              </span>
              <Arrow
                className="reception-app-card-arrow"
                size={16}
                aria-hidden="true"
              />
            </button>
          );
        })}
    </nav>
  );
}
export function ReceptionShell({ children }: { children: ReactNode }) {
  const { lang, t, receptionAccessPending } = useApp();
  const location = readWorkspaceLocation();
  return (
    <>
      {receptionAccessPending && (
        <p role="status">
          {lang === "ar" ? "جارٍ تحديث الصلاحيات…" : "Refreshing access…"}
        </p>
      )}
      <fieldset
        className="reception-access-boundary"
        data-page={location.page}
        disabled={receptionAccessPending}
      >
        {["dashboard", "reception"].includes(location.page) ? (
          children
        ) : (
          <section className="reception-app-page">
            {location.page !== "patient-file" && (
              <h1>{workspacePageTitle(location.page, lang, t)}</h1>
            )}
            {location.page === "patients" && (
              <p className="reception-page-description">
                {lang === "ar"
                  ? "ابحث عن المرضى وأدر بياناتهم وتابع زياراتهم السابقة"
                  : "Find patients, manage their details and review previous visits."}
              </p>
            )}
            {children}
          </section>
        )}
      </fieldset>
    </>
  );
}
