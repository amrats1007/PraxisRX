import { ActionButton } from "../shared/action-button";
import { useState, type ReactNode } from "react";
import type { Row } from "../shared/api";
import Modal from "../shared/modal";
import { receptionCapabilities } from "./reception-model";
import { PreparationForm } from "../visits/visit-preparation-form";
import { Field, useApp } from "../shared/ui";
import { useApplicationMutation } from "../access/application-access";

export function RoomExitForm({
  visitId,
  version,
  submitTarget,
  onSaved,
}: {
  visitId: string;
  version: number;
  submitTarget?: HTMLElement | null;
  onSaved: (result: Row) => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  return (
    <PreparationForm
      formId={"reception-exit-" + visitId}
      submitTarget={submitTarget}
      submitClassName="primary"
      draftKey={"preparation:" + visitId}
      stage="visit.exit"
      section="exit"
      version={version}
      initial={{ status: "post_consultation" }}
      path={"/staff/visits/" + visitId + "/room-exit"}
      label={ar ? "خروج من الغرفة" : "Exit Room"}
      body={(values) => ({ version: values.__version, status: values.status })}
      onSaved={onSaved}
    >
      <p className="wide">
        {ar
          ? "هل تريد تحويل الزيارة إلى «تم الكشف» أم إرجاعها إلى «منتظر» بعد خروج المريض من الغرفة؟"
          : "After the patient leaves the room, mark the visit as consulted or return it to waiting?"}
      </p>
      <div className="wide">
        <Field
          name="status"
          defaultValue="post_consultation"
          label={ar ? "حالة الزيارة بعد الخروج" : "Visit Status After Exit"}
          required
          options={[
            {
              value: "post_consultation",
              label: ar ? "تم الكشف" : "Consulted",
            },
            {
              value: "waiting",
              label: ar ? "إرجاع إلى منتظر" : "Return to Waiting",
            },
          ]}
        />
      </div>
    </PreparationForm>
  );
}

export function RoomExitAction({
  visitId,
  version,
  patientName,
  children,
  onDone,
}: {
  visitId: string;
  version: number;
  patientName?: string;
  children: ReactNode;
  onDone?: (result: Row) => void;
}) {
  const { actor, lang, online, receptionAccessPending } = useApp();
  const applicationWritable = useApplicationMutation("visits");
  const [open, setOpen] = useState(false);
  const [submitTarget, setSubmitTarget] = useState<HTMLElement | null>(null);
  const ar = lang === "ar";
  if (!receptionCapabilities(actor).queueManage || receptionAccessPending)
    return null;
  return (
    <>
      <button
        type="button"
        disabled={!online || !applicationWritable}
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {open && (
        <Modal
          title={ar ? "خروج من الغرفة" : "Exit Room"}
          subtitle={
            ar
              ? "اختر ما يحدث للزيارة عند الخروج"
              : "Choose what happens to the visit"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setOpen(false)}
        >
          <RoomExitForm
            visitId={visitId}
            version={version}
            submitTarget={submitTarget}
            onSaved={(result) => {
              setOpen(false);
              onDone?.(result);
            }}
          />
          <div className="reception-dialog-footer">
            <ActionButton
              action="cancel"
              type="button"
              onClick={() => setOpen(false)}
            >
              {ar ? "إلغاء" : "Cancel"}
            </ActionButton>
            <div ref={setSubmitTarget} />
          </div>
        </Modal>
      )}
    </>
  );
}
