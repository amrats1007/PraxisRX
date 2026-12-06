import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  DoorOpen,
  Stethoscope,
  Users,
} from "lucide-react";
import type { Row } from "../shared/api";
import { displayLocale, emptyDataText } from "../shared/i18n";
import { PatientName } from "../patients/patient-name";
import { RoomPatientBadges } from "../reception/room-patient-badges";
import { receptionAge } from "../reception/reception-model";
import { ReceptionPill } from "../reception/reception-record";
import { useApp } from "../shared/ui";
import { ReceptionPagination } from "../reception/reception-pagination";
import { useListPage } from "../shared/list-page";
import { useDeviceClass } from "../shared/device-class";
import { HomeVisitRowCells } from "./home-visit-row-cells";

type Workspace = "reception" | "doctor";

// The server sends each record's stored names, including types disabled after
// booking; the clinic's list only holds enabled ones. Never show a raw type ID.
export function homeVisitTypeName(
  record: Row,
  visitType: (id: string) => string,
  ar: boolean,
) {
  const label = visitType(record.visitType || "");
  return (
    record[ar ? "visitTypeNameAr" : "visitTypeNameEn"] ||
    record[ar ? "visitTypeNameEn" : "visitTypeNameAr"] ||
    (label && label !== record.visitType
      ? label
      : record.visitType
        ? ar
          ? "نوع زيارة غير متاح"
          : "Visit Type Unavailable"
        : "—")
  );
}

export function HomeRoomPreview({
  rooms,
  count,
  visitType,
  workspace = "reception",
}: {
  rooms: Row[];
  count: number;
  visitType: (id: string) => string;
  workspace?: Workspace;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const numbers = new Intl.NumberFormat(displayLocale(lang));
  const titleId = `${workspace}-home-room-title`;
  return (
    <section
      className={`reception-home-panel reception-home-room${workspace === "doctor" ? " doctor-home-room" : ""}`}
      aria-labelledby={titleId}
    >
      <header>
        <h2 id={titleId}>
          {ar ? "غرفة الكشف الآن" : "Examination Room Now"}
          <span className="reception-home-panel-count">
            {numbers.format(count)}
          </span>
        </h2>
        <DoorOpen size={22} aria-hidden="true" />
      </header>
      {rooms.length ? (
        rooms.map((visit) => (
          <div
            className={`reception-home-room-patient${workspace === "doctor" ? " doctor-home-room-row" : ""}`}
            key={visit.visitId || visit.id}
            data-visit-id={visit.visitId || visit.id}
            data-priority={visit.priority}
          >
            <div>
              <h3>
                <PatientName>{visit.patientName}</PatientName>
              </h3>
              <div className="reception-home-room-badges">
                <RoomPatientBadges visit={visit} lang={lang} detailsOnly />
                <ReceptionPill
                  className="room-patient-visit-type"
                  Icon={Stethoscope}
                  title={ar ? "نوع الزيارة" : "Visit Type"}
                >
                  <bdi dir="auto">
                    {homeVisitTypeName(visit, visitType, ar)}
                  </bdi>
                </ReceptionPill>
              </div>
            </div>
          </div>
        ))
      ) : (
        <div className="reception-home-empty" data-empty-state="true">
          <p data-empty-state="true">{emptyDataText(ar, "homeRoomPatients")}</p>
        </div>
      )}
    </section>
  );
}

export function HomeWaitingPreview({
  rows,
  count,
  day,
  serverNow,
  visitType,
  workspace = "reception",
  deskTarget = workspace === "reception" ? "reception" : undefined,
}: {
  rows: Row[];
  count: number;
  day: string;
  serverNow?: string;
  visitType: (id: string) => string;
  workspace?: Workspace;
  deskTarget?: string;
}) {
  const { lang, navigate } = useApp();
  const phone = useDeviceClass() === "phone";
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const numbers = new Intl.NumberFormat(displayLocale(lang));
  const minutes = new Intl.NumberFormat(displayLocale(lang), {
    style: "unit",
    unit: "minute",
    unitDisplay: phone ? "narrow" : "long",
  });
  const clock = useMemo(() => {
    const timestamp = Date.parse(serverNow || "");
    return {
      serverNow: Number.isFinite(timestamp) ? timestamp : Date.now(),
      receivedAt: performance.now(),
    };
  }, [serverNow]);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((value) => value + 1), 30000);
    return () => clearInterval(timer);
  }, []);
  const currentTime = clock.serverNow + performance.now() - clock.receivedAt;
  const waitingDuration = (arrival?: string) => {
    const duration = currentTime - Date.parse(arrival || "");
    if (!Number.isFinite(duration) || duration < 0) return "—";
    const count = Math.floor(duration / 60000);
    return count ? minutes.format(count) : ar ? "الآن" : "Just now";
  };
  const allWaiting = rows.filter((row) => row.status === "waiting");
  const pagination = useListPage(allWaiting, day);
  const waiting = pagination.rows;
  const titleId = `${workspace}-home-waiting-title`;
  return (
    <section
      className={`reception-home-panel reception-home-waiting${workspace === "doctor" ? " doctor-home-waiting" : ""}`}
      aria-labelledby={titleId}
    >
      <header>
        <h2 id={titleId}>
          {ar ? "قائمة الانتظار" : "Waiting List"}
          <span className="reception-home-panel-count">
            {numbers.format(count)}
          </span>
        </h2>
        <Users size={22} aria-hidden="true" />
      </header>
      {waiting.length ? (
        <div className="reception-home-table-scroll">
          <table
            data-touch-table="keep"
            aria-label={ar ? "قائمة الانتظار" : "Waiting List"}
          >
            <thead>
              <tr>
                <th
                  scope="col"
                  className="reception-home-order-column"
                  aria-label={ar ? "الدور" : "Queue Position"}
                >
                  <span aria-hidden="true">#</span>
                </th>
                <th scope="col">{ar ? "اسم المريض" : "Patient Name"}</th>
                <th scope="col" className="reception-home-age-column">
                  {ar ? "السن" : "Age"}
                </th>
                <th scope="col" className="reception-home-visit-column">
                  {ar ? "نوع الزيارة" : "Visit Type"}
                </th>
                <th scope="col" className="reception-home-duration-column">
                  {ar ? "منذ" : "Waiting"}
                </th>
              </tr>
            </thead>
            <tbody>
              {waiting.map((row) => (
                <tr
                  key={row.id}
                  data-priority={row.priority}
                  className={
                    workspace === "doctor"
                      ? "doctor-home-waiting-row"
                      : undefined
                  }
                >
                  <HomeVisitRowCells
                    lang={lang}
                    phone={phone}
                    name={row.patientName}
                    order={
                      row.queueOrder ? numbers.format(row.queueOrder) : "—"
                    }
                    orderLabel={ar ? "الدور" : "Queue Position"}
                    age={receptionAge(
                      row.patientDob || row.dob,
                      day,
                      lang,
                      phone,
                    )}
                    visitType={homeVisitTypeName(row, visitType, ar)}
                    detail={{
                      kind: "duration",
                      value: waitingDuration(row.arrivedAt),
                    }}
                  />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="reception-home-empty" data-empty-state="true">
          <p data-empty-state="true">
            {emptyDataText(ar, "homeWaitingPatients")}
          </p>
        </div>
      )}
      {pagination.paginated && <ReceptionPagination {...pagination} />}
      {deskTarget && (
        <button
          className="reception-home-desk-link"
          onClick={() => navigate?.(deskTarget)}
        >
          {ar ? "عرض قائمة الانتظار كاملة" : "View the Full Waiting List"}
          <Arrow size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
