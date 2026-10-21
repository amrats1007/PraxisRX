import { useSyncExternalStore } from "react";
import { LoaderCircle } from "lucide-react";
import { pendingDataLoads, subscribeDataLoading } from "./data-loading";
import { useApp } from "./ui";
import "./data-loading.css";

export function DataLoadingIndicator({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const { t } = useApp();
  const pending = useSyncExternalStore(subscribeDataLoading, pendingDataLoads);
  if (!pending) return null;
  return (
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
}
