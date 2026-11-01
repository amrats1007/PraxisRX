import { ResourceLoadingText } from "./resource-loading-boundary";
import { loadingDataText } from "./i18n";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useApp } from "./ui";
import { useActiveWorkspaceRole } from "./active-workspace";
import {
  readWorkspaceLocation,
  workspaceNavigation,
  workspacePageTitle,
} from "./workspace-model";
import "./reception.css";
export function ReceptionApplications({ exclude }: { exclude?: string } = {}) {
  const { actor, lang, t, navigate, receptionAccessPending } = useApp();
  const role = useActiveWorkspaceRole();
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
      "طلبات متابعة الطبيب وبوابة ولي الأمر",
      "Doctor follow-up and guardian portal requests",
    ],
    "guardian-portal": [
      "ربط أولياء الأمور وطلبات تسجيل الأطفال وإدارة الدخول",
      "Guardian links, child registration and account access",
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
      className="reception-app-cards home-app-cards"
      aria-label={
        lang === "ar" ? "تطبيقات الاستقبال" : "Reception applications"
      }
    >
      {workspaceNavigation(actor, "work", role)
        .filter((item) => item.id !== "dashboard" && item.id !== exclude)
        .map((item) => {
          const title = workspacePageTitle(item.id, lang, t);
          return (
            <button
              key={item.id}
              disabled={receptionAccessPending}
              className="reception-app-card home-app-card"
              data-primary={item.id === "reception" || undefined}
              aria-label={title}
              aria-current={location.page === item.id ? "page" : undefined}
              onClick={() => navigate?.(item.id)}
            >
              <item.icon size={24} aria-hidden="true" />
              <span className="reception-app-card-copy home-app-card-copy">
                <strong>
                  <span data-tooltip={title} aria-description={title}>
                    {title}
                  </span>
                </strong>
                <small
                  data-tooltip={descriptions[item.id]?.[ar ? 0 : 1]}
                  aria-description={descriptions[item.id]?.[ar ? 0 : 1]}
                >
                  {descriptions[item.id]?.[ar ? 0 : 1]}
                </small>
              </span>
              <Arrow
                className="reception-app-card-arrow home-app-card-arrow"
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
  const { lang, receptionAccessPending } = useApp();
  const location = readWorkspaceLocation();
  return (
    <>
      {receptionAccessPending && (
        <ResourceLoadingText>
          {loadingDataText(lang === "ar")}
        </ResourceLoadingText>
      )}
      <fieldset
        className="reception-access-boundary"
        data-page={location.page}
        disabled={receptionAccessPending}
      >
        {["dashboard", "reception"].includes(location.page) ? (
          children
        ) : (
          <section className="reception-app-page">{children}</section>
        )}
      </fieldset>
    </>
  );
}
