import { CakeSlice, Clock3, Stethoscope } from "lucide-react";
import { PatientName } from "../patients/patient-name";
import { displayLocale, type Lang } from "../shared/i18n";
import { formatDateTime } from "../shared/date-time";
import { date } from "../shared/ui";

export function HomeVisitRowCells({
  lang,
  phone,
  name,
  order,
  orderLabel,
  age,
  visitType,
  detail,
}: {
  lang: Lang;
  phone: boolean;
  name: string;
  order: string;
  orderLabel: string;
  age: string;
  visitType: string;
  detail:
    | { kind: "duration"; value: string }
    | { kind: "booking-time"; createdAt?: string };
}) {
  const ar = lang === "ar";
  const orderBadge = (
    <span className="reception-home-queue-order">{order}</span>
  );
  const patient = <PatientName icon={false}>{name}</PatientName>;
  const bookedAt =
    detail.kind === "booking-time" &&
    typeof detail.createdAt === "string" &&
    Number.isFinite(Date.parse(detail.createdAt))
      ? detail.createdAt
      : undefined;
  const detailValue =
    detail.kind === "duration"
      ? detail.value
      : bookedAt
        ? formatDateTime(new Date(bookedAt), displayLocale(lang), {
            dateStyle: "short",
          })
        : "—";
  const facts = [
    { key: "age", label: ar ? "السن" : "Age", value: age, Icon: CakeSlice },
    {
      key: "visit",
      label: ar ? "نوع الزيارة" : "Visit Type",
      value: visitType,
      Icon: Stethoscope,
    },
    {
      key: detail.kind,
      label:
        detail.kind === "booking-time"
          ? ar
            ? "وقت الحجز"
            : "Booking Time"
          : ar
            ? "منذ"
            : "Waiting",
      value: detailValue,
      tooltip: bookedAt ? date(bookedAt, lang) : undefined,
      content: bookedAt ? (
        <time dateTime={bookedAt}>{detailValue}</time>
      ) : (
        detailValue
      ),
      Icon: Clock3,
    },
  ];
  if (phone) {
    return (
      <td colSpan={5} className="reception-home-summary-cell">
        <div className="reception-home-summary-heading">
          <span data-tooltip={`${orderLabel} · ${order}`}>
            <span className="visually-hidden">{orderLabel} </span>
            {orderBadge}
          </span>
          <strong data-tooltip={name}>{patient}</strong>
        </div>
        <div className="reception-home-summary-facts">
          {facts.map(({ key, label, value, tooltip, content, Icon }) => (
            <span
              key={key}
              className={`reception-home-summary-badge reception-home-${key}-column`}
              data-tooltip={`${label} · ${tooltip ?? value}`}
            >
              <Icon size={12} aria-hidden="true" />
              <span className="visually-hidden">{label} </span>
              <bdi className="reception-home-summary-value" dir="auto">
                {content ?? value}
              </bdi>
            </span>
          ))}
        </div>
      </td>
    );
  }
  return (
    <>
      <td>{orderBadge}</td>
      <td>
        <strong>{patient}</strong>
      </td>
      {facts.map(({ key, value, tooltip, content }) => (
        <td
          key={key}
          className={`reception-home-${key}-column`}
          data-tooltip={tooltip}
        >
          {content ?? value}
        </td>
      ))}
    </>
  );
}
