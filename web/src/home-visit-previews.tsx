import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  DoorOpen,
  Stethoscope,
  Users,
} from "lucide-react";
import type { Row } from "./api";
import { displayLocale, emptyDataText } from "./i18n";
import { PatientName } from "./patient-name";
import { RoomPatientBadges } from "./room-patient-badges";
import { receptionAge } from "./reception-model";
import { ReceptionPill } from "./reception-record";
import { useApp } from "./ui";
import { ReceptionPagination } from "./reception-pagination";
import { useHomeListPage } from "./home-list-page";

type Workspace = "reception" | "doctor";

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
  const typeName = (visit: Row) => {
    const label = visitType(visit.visitType || "");
    return (
      visit[ar ? "visitTypeNameAr" : "visitTypeNameEn"] ||
      visit[ar ? "visitTypeNameEn" : "visitTypeNameAr"] ||
      (label && label !== visit.visitType
        ? label
        : visit.visitType
          ? ar
            ? "نوع زيارة غير متاح"
            : "Visit type unavailable"
          : "—")
    );
  };
  return (
    <section
      className={`reception-home-panel reception-home-room${workspace === "doctor" ? " doctor-home-room" : ""}`}
      aria-labelledby={titleId}
    >
      <header>
        <h2 id={titleId}>
          {ar ? "غرفة الكشف الآن" : "Examination room now"}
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
                  title={ar ? "نوع الزيارة" : "Visit type"}
                >
                  <bdi dir="auto">{typeName(visit)}</bdi>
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
}: {
  rows: Row[];
  count: number;
  day: string;
  serverNow?: string;
  visitType: (id: string) => string;
  workspace?: Workspace;
}) {
  const { lang, navigate } = useApp();
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const numbers = new Intl.NumberFormat(displayLocale(lang));
  const minutes = new Intl.NumberFormat(displayLocale(lang), {
    style: "unit",
    unit: "minute",
    unitDisplay: "long",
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
  const pagination = useHomeListPage(allWaiting, day);
  const waiting = pagination.rows;
  const titleId = `${workspace}-home-waiting-title`;
  return (
    <section
      className={`reception-home-panel reception-home-waiting${workspace === "doctor" ? " doctor-home-waiting" : ""}`}
      aria-labelledby={titleId}
    >
      <header>
        <h2 id={titleId}>
          {ar ? "قائمة الانتظار" : "Waiting list"}
          <span className="reception-home-panel-count">
            {numbers.format(count)}
          </span>
        </h2>
        <Users size={22} aria-hidden="true" />
      </header>
      {waiting.length ? (
        <div className="reception-home-table-scroll">
          <table aria-label={ar ? "قائمة الانتظار" : "Waiting list"}>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="reception-home-order-column"
                  aria-label={ar ? "الدور" : "Queue position"}
                >
                  <span aria-hidden="true">#</span>
                </th>
                <th scope="col">{ar ? "اسم المريض" : "Patient name"}</th>
                <th scope="col" className="reception-home-age-column">
                  {ar ? "السن" : "Age"}
                </th>
                <th scope="col" className="reception-home-visit-column">
                  {ar ? "نوع الزيارة" : "Visit type"}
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
                  <td>
                    <span className="reception-home-queue-order">
                      {row.queueOrder ? numbers.format(row.queueOrder) : "—"}
                    </span>
                  </td>
                  <td>
                    <strong>
                      <PatientName>{row.patientName}</PatientName>
                    </strong>
                  </td>
                  <td className="reception-home-age-column">
                    {(row.patientDobEstimated || row.dobEstimated ? "≈ " : "") +
                      receptionAge(row.patientDob || row.dob, day, lang)}
                  </td>
                  <td className="reception-home-visit-column">
                    {visitType(row.visitType)}
                  </td>
                  <td className="reception-home-duration-column">
                    {waitingDuration(row.arrivedAt)}
                  </td>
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
      {workspace === "reception" && (
        <button
          className="reception-home-desk-link"
          onClick={() => navigate?.("reception")}
        >
          {ar ? "عرض قائمة الانتظار كاملة" : "View the full waiting list"}
          <Arrow size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
