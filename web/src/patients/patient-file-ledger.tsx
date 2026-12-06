import { useSyncExternalStore, type ComponentProps } from "react";
import { Rows } from "../shared/ui";

const phoneQuery = "(max-width: 640px)";
const phoneSnapshot = () => window.matchMedia(phoneQuery).matches;
const subscribeToPhone = (changed: () => void) => {
  const media = window.matchMedia(phoneQuery);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};

export function PatientFileLedger({
  cardLabel,
  ...props
}: Pick<
  ComponentProps<typeof Rows>,
  "rows" | "columns" | "emptyContext" | "scrollLabel"
> & {
  cardLabel: string;
}) {
  const phone = useSyncExternalStore(
    subscribeToPhone,
    phoneSnapshot,
    () => false,
  );
  if (!phone || !props.rows.length) return <Rows {...props} />;
  return (
    <div className="file-ledger-cards" role="list" aria-label={cardLabel}>
      {props.rows.map((row, index) => (
        <article
          className="file-ledger-card"
          role="listitem"
          key={row.id || index}
        >
          <dl>
            {props.columns.map((column) => (
              <div key={column.key} data-field={column.key}>
                <dt>{column.title}</dt>
                <dd>
                  {column.render ? (
                    column.render(row)
                  ) : (
                    <bdi dir="auto">{String(row[column.key] ?? "—")}</bdi>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </article>
      ))}
    </div>
  );
}
