import { useState } from "react";
import { children, download, type Row } from "./api";
import { ClinicalTimelineExport } from "./clinical-timeline-export";
import { Card, SelectPatient, State, date, useApp, useResource } from "./ui";

export function GuardianDocuments() {
  const { lang, notify } = useApp();
  const [patientId, setPatientId] = useState("");
  const patients = useResource<Row>("/guardian/children?limit=25");
  const issued = useResource<Row[]>(
    patientId
      ? `/guardian/print-artifacts?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
  return (
    <div className="guardian-documents">
      <State
        resource={patients}
        moreLabel={lang === "ar" ? "تحميل مرضى إضافيين" : "Load more patients"}
      >
        <div className="toolbar">
          <SelectPatient
            patients={children(patients.data)}
            value={patientId}
            onChange={setPatientId}
            searchable
          />
        </div>
      </State>
      {patientId && (
        <>
          <Card
            title={lang === "ar" ? "المستندات الصادرة" : "Issued documents"}
          >
            <State
              resource={issued}
              moreLabel={
                lang === "ar" ? "تحميل مستندات أقدم" : "Load older documents"
              }
            >
              {!issued.data?.length && (
                <p className="muted">
                  {lang === "ar"
                    ? "لا توجد مستندات صادرة متاحة."
                    : "No issued documents are available."}
                </p>
              )}
              <div className="row-actions">
                {(issued.data || []).map((item) => (
                  <button
                    key={item.id}
                    onClick={() =>
                      download(
                        `/guardian/print-artifacts/${item.id}`,
                        `PraxisRX-record-${item.id}.pdf`,
                      ).catch((error) => notify(error.message, true))
                    }
                  >
                    {lang === "ar"
                      ? "تنزيل نسخة PDF صادرة"
                      : "Download issued PDF"}{" "}
                    · {date(item.createdAt, lang)}
                  </button>
                ))}
              </div>
            </State>
          </Card>
          <ClinicalTimelineExport
            key={patientId}
            prefix="/guardian"
            patientId={patientId}
          />
        </>
      )}
    </div>
  );
}
