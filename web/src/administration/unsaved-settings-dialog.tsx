import { useEffect, useState } from "react";
import Modal from "../shared/modal";

type Request = { lang: string; resolve: (leave: boolean) => void };

export function UnsavedSettingsDialog() {
  const [request, setRequest] = useState<Request | null>(null);
  useEffect(() => {
    const show = (event: Event) =>
      setRequest((event as CustomEvent<Request>).detail);
    window.addEventListener("praxisrx-confirm-leave-settings", show);
    return () =>
      window.removeEventListener("praxisrx-confirm-leave-settings", show);
  }, []);
  if (!request) return null;
  const ar = request.lang === "ar";
  const finish = (leave: boolean) => {
    setRequest(null);
    request.resolve(leave);
  };
  return (
    <Modal
      className="unsaved-settings-dialog"
      title={ar ? "تعديلات غير محفوظة" : "Unsaved Changes"}
      subtitle={
        ar
          ? "احفظ التعديلات أو تجاهلها قبل المغادرة"
          : "Save or discard your changes before leaving"
      }
      closeLabel={ar ? "إغلاق" : "Close"}
      onClose={() => finish(false)}
      footer={
        <div className="form-actions">
          <button type="button" onClick={() => finish(false)}>
            {ar ? "البقاء في الصفحة" : "Stay on Page"}
          </button>
          <button
            type="button"
            data-action="delete"
            onClick={() => finish(true)}
          >
            {ar ? "تجاهل التعديلات والمغادرة" : "Discard and Leave"}
          </button>
        </div>
      }
    >
      <p>
        {ar
          ? "توجد تعديلات غير محفوظة. هل تريد تجاهلها ومغادرة الصفحة؟"
          : "You have unsaved changes. Discard them and leave this page?"}
      </p>
    </Modal>
  );
}
