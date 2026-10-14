import type { ReactNode } from "react";
import type { Row } from "./api";
import { useApp, useResource } from "./ui";
import { receptionCapabilities } from "./reception-model";
import {
  readWorkspaceLocation,
  workspaceNavigation,
  workspacePageTitle,
} from "./workspace-model";
import "./reception.css";
export function ReceptionShell({ children }: { children: ReactNode }) {
  const { actor, lang, t, navigate, receptionAccessPending } = useApp();
  const location = readWorkspaceLocation();
  const c = receptionCapabilities(actor);
  const requests = useResource<Row[]>(
    c.review && !receptionAccessPending
      ? "/staff/booking-requests?status=pending&limit=200"
      : null,
  );
  const tasks = useResource<Row[]>(
    c.tasks && !receptionAccessPending
      ? "/staff/tasks?status=pending&limit=200"
      : null,
  );
  return (
    <>
      <nav
        className="reception-app-strip"
        aria-label={
          lang === "ar" ? "تطبيقات الاستقبال" : "Reception applications"
        }
      >
        {workspaceNavigation(actor, "work").map((item) => {
          const count =
            item.id === "booking-review"
              ? requests
              : item.id === "assistant-tasks"
                ? tasks
                : null;
          const title = workspacePageTitle(item.id, lang, t);
          return (
            <button
              key={item.id}
              aria-label={title}
              aria-current={location.page === item.id ? "page" : undefined}
              onClick={() => navigate?.(item.id)}
            >
              <item.icon size={19} />
              <span>{title}</span>
              {count?.data && !count.error && !receptionAccessPending && (
                <span
                  className="reception-app-count"
                  aria-hidden="true"
                  title={
                    count.hasMore
                      ? lang === "ar"
                        ? "يوجد المزيد من العناصر"
                        : "More items are available"
                      : undefined
                  }
                >
                  {count.data.length}
                  {count.hasMore ? "+" : ""}
                </span>
              )}
            </button>
          );
        })}
      </nav>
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
        {location.page === "reception" ? (
          children
        ) : (
          <section className="reception-app-page">
            <h1>{workspacePageTitle(location.page, lang, t)}</h1>
            {children}
          </section>
        )}
      </fieldset>
    </>
  );
}
