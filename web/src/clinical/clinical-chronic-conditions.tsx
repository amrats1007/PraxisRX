import { type Row } from "../shared/api";
import { type useResource } from "../shared/ui";
import { ClinicalHistorySummary } from "./clinical-history-summary";

export function ClinicalChronicConditions(props: {
  profile: ReturnType<typeof useResource<Row>>;
  history: ReturnType<typeof useResource<Row[]>>;
  canRead: boolean;
}) {
  return <ClinicalHistorySummary kind="condition" {...props} />;
}
