import {
  AlertTriangle,
  CalendarDays,
  Clock3,
  DoorOpen,
  Folder,
  MapPin,
  UserRound,
} from "lucide-react";
import type { Row } from "./api";
import { displayLocale, type Lang } from "./i18n";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { receptionAge, requestBookingDay } from "./reception-model";
import { ReceptionPill } from "./reception-record";

export function roomPatientDetailBadges(visit: Row, lang: Lang) {
  const ar = lang === "ar";
  const direct = visit.registrationOrigin === "direct";
  const at = direct ? visit.slotAt || visit.createdAt : visit.arrivedAt;
  const timestamp = new Date(at);
  const validTime = Number.isFinite(timestamp.getTime());
  const dob = visit.patientDob || visit.dob || "";
  const birthDate = new Date(dob + "T12:00:00Z");
  const validDOB =
    /^\d{4}-\d{2}-\d{2}$/.test(dob) &&
    Number.isFinite(birthDate.getTime()) &&
    birthDate.toISOString().slice(0, 10) === dob;
  const estimated = visit.patientDobEstimated || visit.dobEstimated;
  const gender = visit.patientGender || visit.gender;
  const address = String(visit.patientAddress || visit.address || "").trim();
  return [
    <ReceptionPill
      key="file"
      className="room-patient-file"
      Icon={Folder}
      title={ar ? "رقم الملف" : "Patient number"}
    >
      {visit.patientNumber || "—"}
    </ReceptionPill>,
    <ReceptionPill
      key="age"
      className="room-patient-age"
      Icon={UserRound}
      title={ar ? "السن" : "Age"}
    >
      {estimated ? "≈ " : ""}
      {validDOB
        ? receptionAge(
            dob,
            requestBookingDay(validTime ? at : new Date().toISOString()),
            lang,
          )
        : "—"}
    </ReceptionPill>,
    <ReceptionPill
      key="dob"
      className="room-patient-dob"
      Icon={CalendarDays}
      title={ar ? "تاريخ الميلاد" : "Date of birth"}
    >
      {validDOB ? (
        <>
          {estimated ? "≈ " : ""}
          <time dateTime={dob}>
            {new Intl.DateTimeFormat(displayLocale(lang), {
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
              timeZone: "UTC",
            }).format(birthDate)}
          </time>
        </>
      ) : (
        "—"
      )}
    </ReceptionPill>,
    <ReceptionPill
      key="gender"
      className="room-patient-gender"
      Icon={UserRound}
      title={ar ? "النوع" : "Gender"}
    >
      {gender === "male"
        ? ar
          ? "ذكر"
          : "Male"
        : gender === "female"
          ? ar
            ? "أنثى"
            : "Female"
          : "—"}
    </ReceptionPill>,
    <ReceptionPill
      key="address"
      className="room-patient-address"
      Icon={MapPin}
      title={
        address
          ? `${ar ? "العنوان" : "Address"}: ${address}`
          : ar
            ? "العنوان"
            : "Address"
      }
    >
      <bdi dir="auto">{address || "—"}</bdi>
    </ReceptionPill>,
    <ReceptionPill
      key="time"
      className="room-patient-time"
      Icon={Clock3}
      title={
        direct
          ? ar
            ? "وقت التسجيل"
            : "Registration time"
          : ar
            ? "وقت الحضور"
            : "Arrival time"
      }
    >
      {validTime ? (
        <time dateTime={at}>
          {new Intl.DateTimeFormat(displayLocale(lang), {
            timeStyle: "short",
            timeZone: "Africa/Cairo",
          }).format(timestamp)}
        </time>
      ) : (
        "—"
      )}
    </ReceptionPill>,
  ];
}

export function RoomPatientBadges({
  visit,
  lang,
  detailsOnly = false,
}: {
  visit: Row;
  lang: Lang;
  detailsOnly?: boolean;
}) {
  const ar = lang === "ar",
    arrived = new Date(visit.arrivedAt),
    valid = Number.isFinite(arrived.getTime());
  if (detailsOnly) return <>{roomPatientDetailBadges(visit, lang)}</>;
  return (
    <>
      {visit.priority === "urgent" && (
        <ReceptionPill Icon={AlertTriangle} tone="danger">
          {ar ? "عاجل" : "Urgent"}
        </ReceptionPill>
      )}
      <ReceptionPill Icon={Folder} title={ar ? "الملف" : "Record"}>
        {visit.patientNumber || "—"}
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
      <PatientNationalIdBadge patient={visit} />
    </>
  );
}
