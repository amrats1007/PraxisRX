import { type Row } from "./api";
import { type useResource } from "./ui";
import { ClinicalHistorySummary } from "./clinical-history-summary";

export function ClinicalChronicConditions(props: {
  profile: ReturnType<typeof useResource<Row>>;
  draftProfiles: ReturnType<typeof useResource<Row[]>>;
  canRead: boolean;
}) {
  return <ClinicalHistorySummary kind="condition" {...props} />;
}
