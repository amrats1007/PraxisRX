import type { ReactNode } from "react";
import { useApp } from "./ui";
import {
  readWorkspaceLocation,
  workspaceNavigation,
  workspacePageTitle,
} from "./workspace-model";
import "./reception.css";
export function ReceptionShell({ children }: { children: ReactNode }) {
  const { actor, lang, t, navigate, receptionAccessPending } = useApp();
  const location = readWorkspaceLocation();
  return (
    <>
      <nav
        className="reception-app-strip"
        aria-label={
          lang === "ar" ? "تطبيقات الاستقبال" : "Reception applications"
        }
      >
        {workspaceNavigation(actor, "work").map((item) => (
          <button
            key={item.id}
            aria-current={location.page === item.id ? "page" : undefined}
            onClick={() => navigate?.(item.id)}
          >
            <item.icon size={19} />
            <span>{workspacePageTitle(item.id, lang, t)}</span>
          </button>
        ))}
      </nav>
      {receptionAccessPending && (
        <p role="status">
          {lang === "ar" ? "جارٍ تحديث الصلاحيات…" : "Refreshing access…"}
        </p>
      )}
      <fieldset
        className="reception-access-boundary"
        disabled={receptionAccessPending}
      >
        {location.page !== "reception" && (
          <h1>{workspacePageTitle(location.page, lang, t)}</h1>
        )}
        {children}
      </fieldset>
    </>
  );
}
