import { useEffect, useState } from "react";
import { Check, Timer, Users } from "lucide-react";
import { field, type Row } from "./api";
import { PatientNameIcon } from "./patient-name";
import { RoomPatientBadges } from "./room-patient-badges";
import { More, State, useApp, useResource } from "./ui";
import { FinishConsultation } from "./finish-consultation";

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
        <h2>
          <Users size={18} />
          {ar ? "المرضى بالغرفة" : "Patients in the room"}
        </h2>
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
        <span className="clinical-room-count">
          {visits.length}
          {resource.hasMore ? "+" : ""}
        </span>
      </header>
      <div
        className="clinical-room-scroll"
        tabIndex={0}
        role="region"
        aria-label={ar ? "قائمة المرضى بالغرفة" : "Room patient list"}
      >
        <State resource={{ ...resource, hasMore: false }}>
          <div className="clinical-room-items">
            {visits.map((visit) => {
              const selected = selectedVisitId === visit.id;
              return (
                <div className="clinical-room-item" key={visit.id}>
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
                    <span className="clinical-room-badges">
                      <RoomPatientBadges
                        visit={visit}
                        lang={lang}
                        detailsOnly
                      />
                    </span>
                  </button>
                  <FinishConsultation
                    visit={visit}
                    hasUnsaved={() => hasUnsaved?.(visit) || false}
                  />
                </div>
              );
            })}
          </div>
          {!visits.length && (
            <p className="clinical-overview-empty">
              {ar
                ? "لا يوجد مرضى بالغرفة حاليًا."
                : "No patients are in the room."}
            </p>
          )}
          <More
            resource={resource}
            label={ar ? "تحميل مرضى إضافيين" : "Load more patients"}
          />
        </State>
      </div>
    </section>
  );
}

function roomDuration(visit: Row, now: number) {
  const session = [...(visit.roomSessions || [])]
    .reverse()
    .find((session) => !session.exitedAt);
  const enteredAt = session?.enteredAt ? Date.parse(session.enteredAt) : NaN;
  if (!Number.isFinite(enteredAt)) return "—";
  const seconds = Math.max(0, Math.floor((now - enteredAt) / 1000));
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}
