import { emptyDataText } from "./i18n";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Timer, Users } from "lucide-react";
import { field, type Row } from "./api";
import { PatientNameIcon } from "./patient-name";
import { roomPatientDetailBadges } from "./room-patient-badges";
import { ReceptionBadgeStrip } from "./reception-record";
import { More, State, useApp, useResource } from "./ui";
import { FinishConsultation } from "./finish-consultation";
import { roomDuration } from "./room-duration";

export function ClinicalRoomList({
  resource,
  selectedVisitId,
  onSelect,
  hasUnsaved,
}: {
  resource: ReturnType<typeof useResource<Row[]>>;
  selectedVisitId: string;
  onSelect: (visit: Row) => void;
  hasUnsaved?: (visit: Row) => boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const visits = (resource.data || []).filter(
    (visit) => visit.status === "in_room" && visit.lifecycle !== "closed",
  );
  const selectedVisit = visits.find((visit) => visit.id === selectedVisitId);
  const [now, setNow] = useState(Date.now);
  const listId = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const [navigation, setNavigation] = useState({ left: false, right: false });
  const measureNavigation = () => {
    const node = viewport.current;
    if (!node) return;
    const limit = node.scrollWidth - node.clientWidth;
    const offset = Math.abs(node.scrollLeft);
    const start = offset > 1;
    const end = offset < limit - 1;
    const left = ar ? end : start;
    const right = ar ? start : end;
    setNavigation((previous) =>
      previous.left === left && previous.right === right
        ? previous
        : { left, right },
    );
  };
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    measureNavigation();
    const observer = new ResizeObserver(measureNavigation);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    node
      .querySelectorAll(".clinical-room-item")
      .forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [resource.data, resource.hasMore, lang]);
  const move = (left: boolean) => {
    const node = viewport.current;
    if (!node) return;
    node.scrollBy({
      left: (left ? -1 : 1) * Math.max(1, node.clientWidth - 24),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  const patientArrow = (left: boolean) => {
    const label = ar
      ? left
        ? "إظهار المرضى جهة اليسار"
        : "إظهار المرضى جهة اليمين"
      : left
        ? "Show patients to the left"
        : "Show patients to the right";
    const Icon = left ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        className="reception-badge-arrow"
        aria-label={label}
        title={label}
        aria-controls={listId}
        disabled={left ? !navigation.left : !navigation.right}
        onClick={() => move(left)}
      >
        <Icon size={14} aria-hidden="true" />
      </button>
    );
  };
  const hasPatients = visits.length > 0;
  useEffect(() => {
    if (!hasPatients) return;
    const update = () => setNow(Date.now());
    update();
    const interval = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, [hasPatients]);
  return (
    <section
      className="clinical-room-list"
      aria-label={ar ? "المرضى بالغرفة" : "Patients in the room"}
    >
      <header>
        <div className="clinical-room-title">
          <h2>
            <Users size={18} />
            {ar ? "المرضى بالغرفة" : "Patients in the room"}
          </h2>
          <span className="clinical-room-count">
            {visits.length}
            {resource.hasMore ? "+" : ""}
          </span>
        </div>
        {selectedVisit && (
          <span
            className="clinical-room-duration"
            title={
              selectedVisit
                ? `${field(selectedVisit, "patientName")} · ${ar ? "الوقت بالغرفة" : "Time in room"}`
                : ar
                  ? "اختر مريضًا لعرض وقته بالغرفة"
                  : "Select a patient to view their time in the room"
            }
          >
            <Timer size={15} aria-hidden="true" />
            <span
              role="timer"
              aria-label={ar ? "الوقت بالغرفة" : "Time in room"}
              dir="ltr"
            >
              {selectedVisit ? roomDuration(selectedVisit, now) : "—"}
            </span>
          </span>
        )}
      </header>
      <div
        className="clinical-room-patients"
        data-overflow={navigation.left || navigation.right}
      >
        {(navigation.left || navigation.right) && patientArrow(true)}
        <div
          ref={viewport}
          id={listId}
          className="clinical-room-scroll"
          onScroll={measureNavigation}
          tabIndex={0}
          role="region"
          aria-label={ar ? "قائمة المرضى بالغرفة" : "Room patient list"}
        >
          <State resource={{ ...resource, hasMore: false }}>
            <div className="clinical-room-items">
              {visits.map((visit) => {
                const selected = selectedVisitId === visit.id;
                return (
                  <div
                    className="clinical-room-item"
                    key={visit.id}
                    onClick={(event) => {
                      if (
                        event.currentTarget.contains(event.target as Node) &&
                        !(event.target as Element).closest("button")
                      )
                        onSelect(visit);
                    }}
                  >
                    <button
                      type="button"
                      className="clinical-room-option"
                      key={visit.id}
                      data-visit-id={visit.id}
                      data-priority={visit.priority}
                      aria-pressed={selected}
                      onClick={() => onSelect(visit)}
                      aria-label={`${field(visit, "patientName")} · ${ar ? "ملف" : "Record"} ${visit.patientNumber || "—"}`}
                    >
                      <span className="clinical-room-name">
                        <PatientNameIcon className="clinical-room-avatar" />
                        <strong title={field(visit, "patientName")}>
                          {field(visit, "patientName")}
                        </strong>
                        {selected && (
                          <Check size={17} className="clinical-room-selected" />
                        )}
                      </span>
                    </button>
                    <div className="clinical-room-badges">
                      <ReceptionBadgeStrip lang={lang}>
                        {roomPatientDetailBadges(visit, lang)}
                      </ReceptionBadgeStrip>
                    </div>
                    <FinishConsultation
                      visit={visit}
                      hasUnsaved={() => hasUnsaved?.(visit) || false}
                    />
                  </div>
                );
              })}
            </div>
            {!visits.length && (
              <p className="clinical-overview-empty">{emptyDataText(ar)}</p>
            )}
            <More
              resource={resource}
              label={ar ? "تحميل مرضى إضافيين" : "Load more patients"}
            />
          </State>
        </div>
        {(navigation.left || navigation.right) && patientArrow(false)}
      </div>
    </section>
  );
}
