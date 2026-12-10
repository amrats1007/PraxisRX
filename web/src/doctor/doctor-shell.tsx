import { ArrowLeft, ArrowRight } from "lucide-react";
import { MessagesCardCounters } from "../messages/messages-badge";
import { useApp } from "../shared/ui";
import { useWorkspaceShellRole } from "../workspaces/active-workspace";
import {
  readWorkspaceLocation,
  workspaceNavigation,
  workspacePageTitle,
} from "../workspaces/workspace-model";
import "./doctor-workspace.css";
import "../clinical/clinical-doctor.css";
import "./doctor-page-fidelity.css";
import "../clinical/clinical-overview.css";

export function DoctorApplications() {
  const { actor, lang, t, navigate, workspaceLocation } = useApp();
  const role = useWorkspaceShellRole();
  const { page } = workspaceLocation || readWorkspaceLocation();
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const descriptions: Record<string, [string, string]> = {
    clinical:
      role === "clinician"
        ? [
            "الحجز وتسجيل المرضى والكشف عليهم",
            "Book, register and examine patients",
          ]
        : ["إجراء الكشف وتسجيل الزيارة", "Examine and document the visit"],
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
    // Reception applications that join the combined clinic workspace.
    "booking-requests": [
      "طلبات حجز متابعة الطبيب",
      "Doctor follow-up booking requests",
    ],
    "guardian-portal": [
      "حسابات أولياء الأمور وروابط الأطفال وطلبات الحجز",
      "Guardian accounts, child links and booking requests",
    ],
    "patient-merge": [
      "مراجعة السجلات المكررة ودمجها",
      "Review and merge duplicate records",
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
                {item.id === "messages" ? (
                  <span className="home-app-card-head">
                    <strong data-tooltip={title} aria-description={title}>
                      {title}
                    </strong>
                    <MessagesCardCounters />
                  </span>
                ) : (
                  <strong data-tooltip={title} aria-description={title}>
                    {title}
                  </strong>
                )}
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
