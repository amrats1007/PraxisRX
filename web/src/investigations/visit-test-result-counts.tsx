import type { Row } from "../shared/api";
import { useApp } from "../shared/ui";

export function VisitTestResultCounts({ orders }: { orders: readonly Row[] }) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const recorded = orders.filter((order) => order.status === "resulted").length;
  const pending = orders.filter((order) => order.status === "ordered").length;
  return (
    <span className="visit-test-result-counts">
      <span className="visit-result-status" data-result-state="recorded">
        <bdi dir="ltr">{recorded}</bdi>{" "}
        {ar
          ? "نتيجة مسجلة"
          : recorded === 1
            ? "Recorded Result"
            : "Recorded Results"}
      </span>
      <span className="visit-result-status" data-result-state="pending">
        <bdi dir="ltr">{pending}</bdi>{" "}
        {ar ? "بانتظار النتيجة" : "Awaiting Result"}
      </span>
    </span>
  );
}
