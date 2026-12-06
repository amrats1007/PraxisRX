import Modal, { type ModalProps } from "../shared/modal";
import { ActionButton } from "../shared/action-button";
import { useApp } from "../shared/ui";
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
      className={`clinical-summary-dialog clinical-details-dialog clinical-details-content${className ? ` ${className}` : ""}`}
      footer={
        footer ??
        (closeAction ? (
          <footer className="clinical-summary-dialog-footer">
            <ActionButton
              action="confirm"
              type="button"
              primary
              onClick={props.onClose}
            >
              {lang === "ar" ? "تم" : "Done"}
            </ActionButton>
          </footer>
        ) : undefined)
      }
    />
  );
}
