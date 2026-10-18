import { ArrowLeft, ArrowRight } from "lucide-react";
import { useApp } from "./ui";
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
  const { actor, lang, t, navigate } = useApp();
  const { page } = readWorkspaceLocation();
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const descriptions: Record<string, [string, string]> = {
    dashboard: ["نظرة عامة على يوم العمل", "Your workday at a glance"],
    clinical: ["إجراء الكشف وتسجيل الزيارة", "Examine and document the visit"],
    "patient-file": [
      "بحث واستعراض ملف المريض",
      "Find and review patient files",
    ],
  };
  return (
    <nav
      className="doctor-app-cards"
      aria-label={ar ? "تطبيقات الطبيب" : "Doctor applications"}
    >
      {workspaceNavigation(actor, "work").map((item) => {
        const title = workspacePageTitle(item.id, lang, t);
        return (
          <button
            key={item.id}
            className="doctor-app-card"
            aria-label={title}
            aria-current={page === item.id ? "page" : undefined}
            onClick={() => navigate?.(item.id)}
          >
            <item.icon size={20} aria-hidden="true" />
            <span className="doctor-app-card-copy">
              <strong title={title}>{title}</strong>
              <small title={descriptions[item.id]?.[ar ? 0 : 1]}>
                {descriptions[item.id]?.[ar ? 0 : 1]}
              </small>
            </span>
            <Arrow size={14} aria-hidden="true" />
          </button>
        );
      })}
    </nav>
  );
}
