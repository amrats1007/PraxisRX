import { LoaderCircle } from "lucide-react";
import { useLoadingPresentation } from "./use-loading-presentation";
import { useApp } from "./ui";
import "./data-loading.css";

export function DataLoadingIndicator({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const { t } = useApp();
  const visible = useLoadingPresentation(embedded ? "dialog" : "page");
  if (!visible) return null;
  const indicator = (
    <div
      className={embedded ? "dialog-data-loading" : "global-data-loading"}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <LoaderCircle className="spin" size={18} aria-hidden="true" />
      <span>{t("loading")}</span>
    </div>
  );
  return embedded ? (
    <div className="dialog-data-loading-slot">{indicator}</div>
  ) : (
    indicator
  );
}
