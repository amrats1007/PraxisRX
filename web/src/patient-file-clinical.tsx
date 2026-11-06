import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  FilePenLine,
  Pill,
  Stethoscope,
  Syringe,
} from "lucide-react";
import type { Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { ClinicalTabHistory } from "./clinical-tab-history";
import { PatientResultHistory } from "./patient-file-sections";
import { hasPermission } from "./workspace-model";
import { GrowthPanel } from "./growth";
import { PatientFilePanel } from "./patient-file-panel";
import { VaccinationScheduleEncounter } from "./vaccination-schedule-encounter";

export const patientClinicalTabs = (
  ar: boolean,
  t: (key: string) => string,
) => [
  {
    id: "visitIntake",
    label: ar ? "القياسات والعلامات الحيوية" : "Measurements and vital signs",
    icon: Stethoscope,
  },
  {
    id: "clinicalProfile",
    label: ar ? "التاريخ المرضى" : "Medical history",
    icon: ClipboardList,
  },
  {
    id: "medicalExamination",
    label: ar ? "الفحص الطبى" : "Medical examination",
    icon: Stethoscope,
  },
  { id: "diagnosis", label: t("diagnosis"), icon: ClipboardList },
  {
    id: "treatmentPlan",
    label: ar ? "خطة العلاج" : "Treatment plan",
    icon: FilePenLine,
  },
  { id: "growth", label: ar ? "النمو" : "Growth", icon: BarChart3 },
  { id: "vaccine", label: t("vaccine"), icon: Syringe },
  { id: "test", label: ar ? "الفحوصات" : "Tests", icon: Stethoscope },
  { id: "prescription", label: ar ? "الروشتة" : "Prescription", icon: Pill },
  { id: "followup", label: t("followup"), icon: CalendarDays },
];

export function PatientFileClinical({
  patientId,
  patient,
  tab,
}: {
  patientId: string;
  patient?: Row;
  tab: string;
}) {
  const { actor, lang, receptionAccessPending } = useApp();
  const clinical =
    hasPermission(actor, "clinical.read") && !receptionAccessPending;
  const visits = useResource<Row[]>(
    clinical
      ? `/staff/visits?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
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
  if (receptionAccessPending) return null;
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
        <PatientFilePanel
          title={lang === "ar" ? "جدول التطعيمات" : "Vaccination schedule"}
          icon={Syringe}
          className="file-vaccination-schedule"
        >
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
      {tab !== "vaccine" && (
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
