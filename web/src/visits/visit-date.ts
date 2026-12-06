import type { Row } from "../shared/api";

/** The visit's booked/registered day, independently of attendance and record saves. */
export function visitDateValue(visit?: Row, projectedOrderDate = "") {
  return (
    visit?.bookingDay ||
    visit?.bookingStartAt ||
    visit?.appointmentStartAt ||
    visit?.visitDate ||
    visit?.slotAt ||
    visit?.startAt ||
    projectedOrderDate ||
    visit?.arrivedAt ||
    visit?.createdAt ||
    ""
  );
}
