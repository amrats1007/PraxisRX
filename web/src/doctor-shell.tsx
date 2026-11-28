import { ArrowLeft, ArrowRight } from "lucide-react";
import { useApp } from "./ui";
import { useActiveWorkspaceRole } from "./active-workspace";
import {
  readWorkspaceLocation,
  workspaceNavigation,
  workspacePageTitle,
} from "./workspace-model";
import "./doctor-workspace.css";
import "./clinical-doctor.css";
import "./doctor-page-fidelity.css";
import "./clinical-overview.css";

export function DoctorApplications() {
  const { actor, lang, t, navigate, workspaceLocation } = useApp();
  const role = useActiveWorkspaceRole();
  const { page } = workspaceLocation || readWorkspaceLocation();
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const descriptions: Record<string, [string, string]> = {
    clinical: ["إجراء الكشف وتسجيل الزيارة", "Examine and document the visit"],
    patients: [
      "بحث وتسجيل وإدارة بيانات المرضى",
      "Find, register and manage patients",
    ],
    "patient-file": [
      "بحث واستعراض ملف المريض",
      "Find and review patient files",
    ],
    messages: [
      "محادثات أولياء الأمور مع فريق العيادة",
      "Conversations between guardians and the clinic team",
    ],
  };
  return (
    <nav
      className="doctor-app-cards home-app-cards"
      aria-label={ar ? "تطبيقات الطبيب" : "Doctor Applications"}
    >
      {workspaceNavigation(actor, "work", role)
        .filter((item) => item.id !== "dashboard")
        .map((item) => {
          const title = workspacePageTitle(item.id, lang, t);
          return (
            <button
              key={item.id}
              className="doctor-app-card home-app-card"
              data-primary={item.id === "clinical" ? "true" : undefined}
              aria-label={title}
              aria-current={page === item.id ? "page" : undefined}
              onClick={() => navigate?.(item.id)}
            >
              <item.icon size={20} aria-hidden="true" />
              <span className="doctor-app-card-copy home-app-card-copy">
                <strong data-tooltip={title} aria-description={title}>
                  {title}
                </strong>
                <small
                  data-tooltip={descriptions[item.id]?.[ar ? 0 : 1]}
                  aria-description={descriptions[item.id]?.[ar ? 0 : 1]}
                >
                  {descriptions[item.id]?.[ar ? 0 : 1]}
                </small>
              </span>
              <Arrow
                className="home-app-card-arrow"
                size={14}
                aria-hidden="true"
              />
            </button>
          );
        })}
    </nav>
  );
}
