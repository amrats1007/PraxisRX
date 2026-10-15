import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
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
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const descriptions: Record<string, [string, string]> = {
    reception: [
      "حجز وتسجيل حضور الطفل",
      "Book appointments and record arrivals",
    ],
    "booking-review": [
      "مراجعة طلبات الحجز وتأكيد المواعيد",
      "Review booking requests and confirm appointments",
    ],
    "assistant-tasks": [
      "تنفيذ أوامر الطبيب وتوثيقها",
      "Carry out and document doctor orders",
    ],
    "patient-file": [
      "بحث وتسجيل وربط ولي الأمر",
      "Search, registration and guardian access",
    ],
    "patient-merge": [
      "مراجعة السجلات المكررة ودمجها",
      "Review and merge duplicate records",
    ],
    "family-messages": [
      "رسائل ومرفقات مرتبطة بالطفل",
      "Child-related messages and attachments",
    ],
  };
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
        className="reception-app-cards"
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
              className="reception-app-card"
              aria-label={title}
              aria-current={location.page === item.id ? "page" : undefined}
              onClick={() => navigate?.(item.id)}
            >
              <item.icon size={24} aria-hidden="true" />
              <span className="reception-app-card-copy">
                <strong>
                  <span title={title}>{title}</span>
                  {count?.data && !count.error && !receptionAccessPending && (
                    <span
                      className="reception-app-count"
                      aria-hidden="true"
                      title={
                        count.hasMore
                          ? ar
                            ? "يوجد المزيد من العناصر"
                            : "More items are available"
                          : undefined
                      }
                    >
                      {count.data.length}
                      {count.hasMore ? "+" : ""}
                    </span>
                  )}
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
