import { emptyDataText } from "../shared/i18n";
import { useEffect, useState } from "react";
import { Check, Stethoscope, Timer, Users } from "lucide-react";
import { field, type Row } from "../shared/api";
import { PatientNameIcon } from "../patients/patient-name";
import { roomPatientDetailBadges } from "../reception/room-patient-badges";
import { ReceptionPill } from "../reception/reception-record";
import { More, State, useApp, useResource } from "../shared/ui";
import { FinishConsultation } from "./finish-consultation";
import { roomDuration } from "../reception/room-duration";

export function ClinicalRoomList({
  resource,
  visitTypes,
  selectedVisitId,
  onSelect,
  hasUnsaved,
}: {
  resource: ReturnType<typeof useResource<Row[]>>;
  visitTypes: Row[];
  selectedVisitId: string;
  onSelect: (visit: Row) => void;
  hasUnsaved?: (visit: Row) => boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  // Keep the server's visit order, shared with the home room preview.
  const visits = (resource.data || []).filter(
    (visit) => visit.status === "in_room" && visit.lifecycle !== "closed",
  );
  const selectedVisit = visits.find((visit) => visit.id === selectedVisitId);
  const [now, setNow] = useState(Date.now);
  const hasPatients = visits.length > 0;
  const singlePatient =
    visits.length === 1 &&
    !resource.hasMore &&
    !resource.loading &&
    !resource.error;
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
      data-single-patient={singlePatient || undefined}
      aria-label={ar ? "المرضى بالغرفة" : "Patients in the Room"}
    >
      <header>
        <div className="clinical-room-title">
          <h2>
            <Users size={18} />
            {ar ? "المرضى بالغرفة" : "Patients in the Room"}
          </h2>
          <span className="clinical-room-count">
            {visits.length}
            {resource.hasMore ? "+" : ""}
          </span>
        </div>
        {selectedVisit && (
          <span
            className="clinical-room-duration"
            data-tooltip={
              selectedVisit
                ? `${field(selectedVisit, "patientName")} · ${ar ? "الوقت بالغرفة" : "Time in Room"}`
                : ar
                  ? "اختر مريضًا لعرض وقته بالغرفة"
                  : "Select a patient to view their time in the room"
            }
            aria-description={
              selectedVisit
                ? `${field(selectedVisit, "patientName")} · ${ar ? "الوقت بالغرفة" : "Time in Room"}`
                : ar
                  ? "اختر مريضًا لعرض وقته بالغرفة"
                  : "Select a patient to view their time in the room"
            }
          >
            <Timer size={15} aria-hidden="true" />
            <span
              role="timer"
              aria-label={ar ? "الوقت بالغرفة" : "Time in Room"}
              dir="ltr"
            >
              {selectedVisit ? roomDuration(selectedVisit, now) : "—"}
            </span>
          </span>
        )}
      </header>
      <div className="clinical-room-patients">
        <div
          className="clinical-room-scroll"
          tabIndex={0}
          role="region"
          aria-label={ar ? "قائمة المرضى بالغرفة" : "Room Patient List"}
        >
          <State resource={{ ...resource, hasMore: false }}>
            <div className="clinical-room-items">
              {visits.map((visit) => {
                const selected = selectedVisitId === visit.id;
                const visitType = visitTypes.find(
                  (type) => type.id === visit.visitType,
                );
                const visitTypeName =
                  (ar ? visitType?.nameAr : visitType?.nameEn) ||
                  (ar ? visitType?.nameEn : visitType?.nameAr) ||
                  (visit.visitType
                    ? ar
                      ? "نوع زيارة غير متاح"
                      : "Visit Type Unavailable"
                    : "—");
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
                        <strong
                          data-tooltip={field(visit, "patientName")}
                          aria-description={field(visit, "patientName")}
                        >
                          {field(visit, "patientName")}
                        </strong>
                        {selected && (
                          <Check size={17} className="clinical-room-selected" />
                        )}
                      </span>
                    </button>
                    <div className="clinical-room-badges">
                      {roomPatientDetailBadges(visit, lang)}
                      <ReceptionPill
                        className="room-patient-visit-type"
                        Icon={Stethoscope}
                        title={ar ? "نوع الزيارة" : "Visit Type"}
                      >
                        <bdi dir="auto">{visitTypeName}</bdi>
                      </ReceptionPill>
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
              <p data-empty-state="true" className="clinical-overview-empty">
                {emptyDataText(ar, "clinicalPatientsInRoom")}
              </p>
            )}
            <More
              resource={resource}
              label={ar ? "تحميل مرضى إضافيين" : "Load More Patients"}
            />
          </State>
        </div>
      </div>
    </section>
  );
}
