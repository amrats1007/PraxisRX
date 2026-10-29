import Modal, { type ModalProps } from "./modal";
import { useApp } from "./ui";
import "./clinical-details-modal.css";

/** One presentation for the visit summary's detail and history windows. */
export function ClinicalDetailsModal({
  className = "",
  closeAction = true,
  footer,
  ...props
}: ModalProps & { closeAction?: boolean }) {
  const { lang } = useApp();
  return (
    <Modal
      {...props}
      className={`clinical-summary-dialog clinical-details-dialog${className ? ` ${className}` : ""}`}
      footer={
        footer ??
        (closeAction ? (
          <footer className="clinical-summary-dialog-footer">
            <button type="button" className="primary" onClick={props.onClose}>
              {lang === "ar" ? "تم" : "Done"}
            </button>
          </footer>
        ) : undefined)
      }
    />
  );
}
