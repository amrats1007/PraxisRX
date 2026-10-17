import {
  AlertTriangle,
  Check,
  Clock3,
  DoorOpen,
  Folder,
  Users,
  UserRound,
} from "lucide-react";
import { field, type Row } from "./api";
import { receptionAge, requestBookingDay } from "./reception-model";
import { ReceptionPill } from "./reception-record";
import { displayLocale } from "./i18n";
import { More, State, useApp, useResource } from "./ui";

export function ClinicalRoomList({
  resource,
  selectedVisitId,
  onSelect,
}: {
  resource: ReturnType<typeof useResource<Row[]>>;
  selectedVisitId: string;
  onSelect: (visit: Row) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const visits = (resource.data || []).filter(
    (visit) => visit.status === "in_room",
  );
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
        <span className="clinical-room-count">
          {visits.length}
          {resource.hasMore ? "+" : ""}
        </span>
      </header>
      <State resource={{ ...resource, hasMore: false }}>
        <div className="clinical-room-items">
          {visits.map((visit) => {
            const selected = selectedVisitId === visit.id;
            const arrived = new Date(visit.arrivedAt);
            const valid = Number.isFinite(arrived.getTime());
            return (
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
                  <span className="clinical-room-avatar">
                    <UserRound size={21} />
                  </span>
                  <strong title={field(visit, "patientName")}>
                    {field(visit, "patientName")}
                  </strong>
                  {selected && (
                    <Check size={17} className="clinical-room-selected" />
                  )}
                  {visit.priority === "urgent" && (
                    <ReceptionPill Icon={AlertTriangle} tone="danger">
                      {ar ? "عاجل" : "Urgent"}
                    </ReceptionPill>
                  )}
                </span>
                <span className="clinical-room-badges">
                  <ReceptionPill Icon={Folder}>
                    {ar ? "ملف" : "Record"} {visit.patientNumber || "—"}
                  </ReceptionPill>
                  {(visit.patientDob || visit.dob) && (
                    <ReceptionPill Icon={UserRound}>
                      {receptionAge(
                        visit.patientDob || visit.dob,
                        requestBookingDay(visit.arrivedAt),
                        lang,
                      )}
                    </ReceptionPill>
                  )}
                  <ReceptionPill Icon={DoorOpen}>
                    {ar ? "بالغرفة" : "In room"}
                  </ReceptionPill>
                  {valid && (
                    <ReceptionPill Icon={Clock3}>
                      <time dateTime={visit.arrivedAt}>
                        {new Intl.DateTimeFormat(displayLocale(lang), {
                          timeStyle: "short",
                          timeZone: "Africa/Cairo",
                        }).format(arrived)}
                      </time>
                    </ReceptionPill>
                  )}
                </span>
              </button>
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
    </section>
  );
}
