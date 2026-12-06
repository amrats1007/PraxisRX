import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  FilePenLine,
  Pill,
  Stethoscope,
  Syringe,
} from "lucide-react";
import type { Row } from "../shared/api";
import { State, useApp, useResource } from "../shared/ui";
import { ClinicalTabHistory } from "../clinical/clinical-tab-history";
import { PatientResultHistory } from "./patient-file-sections";
import { hasPermission } from "../workspaces/workspace-model";
import { GrowthPanel } from "../growth/growth";
import { PatientFilePanel } from "./patient-file-panel";
import { VaccinationScheduleEncounter } from "../vaccination/vaccination-schedule-encounter";

export const patientClinicalTabs = (
  ar: boolean,
  t: (key: string) => string,
) => [
  {
    id: "visitIntake",
    label: ar ? "القياسات" : "Measurements and Vital Signs",
    icon: Stethoscope,
  },
  {
    id: "clinicalProfile",
    label: ar ? "التاريخ المرضى" : "Medical History",
    icon: ClipboardList,
  },
  {
    id: "medicalExamination",
    label: ar ? "الفحص الطبى" : "Medical Examination",
    icon: Stethoscope,
  },
  { id: "diagnosis", label: t("diagnosis"), icon: ClipboardList },
  { id: "growth", label: ar ? "النمو" : "Growth", icon: BarChart3 },
  { id: "vaccine", label: t("vaccine"), icon: Syringe },
  { id: "test", label: ar ? "الفحوصات" : "Tests", icon: Stethoscope },
  { id: "prescription", label: ar ? "الروشتة" : "Prescription", icon: Pill },
  {
    id: "treatmentPlan",
    label: ar ? "خطة العلاج" : "Treatment Plan",
    icon: FilePenLine,
  },
  { id: "followup", label: t("followup"), icon: CalendarDays },
];

export function PatientFileClinical({
  patientId,
  patient,
  tab,
  visitResource,
}: {
  patientId: string;
  patient?: Row;
  tab: string;
  visitResource?: ReturnType<typeof useResource<Row[]>>;
}) {
  const { actor, receptionAccessPending } = useApp();
  // Guardians reuse this history through their bound-patient endpoints.
  const guardian = actor?.portal === "guardian";
  const clinical =
    guardian ||
    (hasPermission(actor, "clinical.read") && !receptionAccessPending);
  const loadedVisits = useResource<Row[]>(
    clinical && !visitResource
      ? `${guardian ? "/guardian" : "/staff"}/visits?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
  const visits = visitResource ?? loadedVisits;
  const orders = useResource<Row[]>(null);
  const demographicVisit = visits.data?.find(
    (visit) =>
      visit.patientDob && ["male", "female"].includes(visit.patientGender),
  );
  const growthPatient =
    patient ||
    (demographicVisit
      ? {
          dob: demographicVisit.patientDob,
          dobEstimated: demographicVisit.patientDobEstimated,
          gender: demographicVisit.patientGender,
        }
      : undefined);
  if (receptionAccessPending && !guardian) return null;
  if (tab === "test")
    return (
      <PatientResultHistory patientId={patientId} visits={visits.data || []} />
    );
  if (!clinical) return null;
  return (
    <div className="file-section-stack file-clinical-section">
      {tab === "growth" && (
        <GrowthPanel patientId={patientId} patient={growthPatient} />
      )}
      {tab === "vaccine" && (
        <PatientFilePanel className="file-vaccination-schedule">
          <VaccinationScheduleEncounter
            patientId={patientId}
            visitId=""
            birthDate={
              patient?.dob ||
              visits.data?.find((visit) => visit.patientDob)?.patientDob ||
              ""
            }
            patientName={patient?.name || visits.data?.[0]?.patientName || ""}
            patientNumber={
              patient?.patientNumber || visits.data?.[0]?.patientNumber
            }
            readOnly
            showStatus={false}
          />
        </PatientFilePanel>
      )}
      {/* The visit history below already presents this read's state. */}
      {tab === "growth" && (
        <State resource={{ ...visits, hasMore: false }}>{null}</State>
      )}
      {tab !== "growth" && tab !== "vaccine" && (
        <ClinicalTabHistory
          patientId={patientId}
          currentVisit={{ id: "patient-file-all-visits" }}
          tab={tab}
          visits={visits.data || []}
          visitResource={visits}
          ordersResource={orders}
          allVisits
        />
      )}
    </div>
  );
}
