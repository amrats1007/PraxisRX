import { useEffect, useId, useState, type ReactNode } from "react";
import { type Row } from "../shared/api";
import { LocalizedDateTime } from "../shared/localized-date-time";
import { State, useApp, type useResource } from "../shared/ui";
import { ClinicalDetailsModal } from "./clinical-details-modal";

export type SummaryHistoryResource = ReturnType<typeof useResource<Row[]>>;

/** Look beyond sparse/replaced pages before deciding there is only one entry. */
export function useSummaryHistoryScan(
  resource: SummaryHistoryResource,
  count: number,
) {
  useEffect(() => {
    if (
      count < 2 &&
      !resource.loading &&
      !resource.error &&
      resource.hasMore &&
      !resource.loadingMore
    )
      resource.loadMore();
  }, [
    count,
    resource.data,
    resource.loading,
    resource.error,
    resource.hasMore,
    resource.loadingMore,
  ]);
}

export function ClinicalSummaryHistory({
  label,
  entries,
  resource,
  dateOf,
  renderEntry,
}: {
  label: string;
  entries: Row[];
  resource: SummaryHistoryResource;
  dateOf: (entry: Row) => string;
  renderEntry: (entry: Row) => ReactNode;
}) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const [opened, setOpened] = useState(false);
  const id = useId();
  if (entries.length < 2 && !resource.error) return null;
  return (
    <>
      {resource.error && !opened ? (
        <button
          type="button"
          className="clinical-overview-link"
          data-tooltip={resource.error}
          aria-description={resource.error}
          onClick={resource.reload}
        >
          {ar ? "إعادة تحميل السجل" : "Retry History"}
        </button>
      ) : (
        <button
          type="button"
          className="clinical-overview-link clinical-summary-history-trigger"
          data-tooltip={label}
          aria-description={label}
          aria-haspopup="dialog"
          aria-expanded={opened}
          aria-controls={opened ? id : undefined}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setOpened(true);
          }}
        >
          {ar ? "الكل" : "All"}
        </button>
      )}
      {opened && (
        <ClinicalDetailsModal
          id={id}
          title={label}
          subtitle={
            ar ? "السجلات السابقة من الأحدث" : "Earlier records, newest first"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          className="clinical-summary-history-dialog"
          onClose={() => setOpened(false)}
        >
          <State
            resource={resource}
            moreLabel={ar ? "تحميل سجلات أقدم" : "Load Older Records"}
          >
            <div className="clinical-summary-history-list">
              {entries.map((entry) => (
                <article
                  className="clinical-summary-history-entry"
                  key={entry.id}
                >
                  <header>
                    <LocalizedDateTime value={dateOf(entry)} lang={lang} />
                    {entry.kind && (
                      <span className="clinical-history-source">
                        {t(entry.status)}
                      </span>
                    )}
                  </header>
                  {renderEntry(entry)}
                </article>
              ))}
            </div>
          </State>
        </ClinicalDetailsModal>
      )}
    </>
  );
}
