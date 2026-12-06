import { type Row } from "../shared/api";
import { HistoricalMeasurements } from "./clinical-tab-history";
import { summaryMeasurements } from "./clinical-summary-history-model";

/** Read historical observations independently of today's preparation queue. */
export function SummaryVisitMeasurements({
  visit,
  fields,
}: {
  visit: Row;
  fields: Row[];
}) {
  return (
    <HistoricalMeasurements
      visit={{
        ...visit,
        observations: Object.fromEntries(summaryMeasurements(visit, fields)),
      }}
      fields={fields}
      tab="measurements"
    />
  );
}
