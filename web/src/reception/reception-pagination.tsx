import { ArrowLeft, ArrowRight } from "lucide-react";
import { useApp } from "../shared/ui";
import { displayLocale } from "../shared/i18n";
import "./reception-pagination.css";

export function ReceptionPagination({
  page,
  hasPrevious = page > 1,
  hasMore,
  loading = false,
  onPrevious,
  onNext,
  previousLabel,
  nextLabel,
}: {
  page: number;
  hasPrevious?: boolean;
  hasMore: boolean;
  loading?: boolean;
  onPrevious: () => void;
  onNext: () => void;
  previousLabel?: string;
  nextLabel?: string;
}) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const PreviousIcon = ar ? ArrowRight : ArrowLeft;
  const NextIcon = ar ? ArrowLeft : ArrowRight;
  const previous = previousLabel || t("previousPage");
  const next = nextLabel || t("nextPage");
  const number = new Intl.NumberFormat(displayLocale(lang)).format(page);
  return (
    <nav
      className="reception-pagination"
      aria-label={ar ? "ترقيم الصفحات" : "Pagination"}
    >
      <button
        type="button"
        aria-label={previous}
        data-tooltip={previous}
        disabled={!hasPrevious || loading}
        onClick={onPrevious}
      >
        <PreviousIcon size={16} aria-hidden="true" />
      </button>
      <span
        className="reception-page-number"
        aria-label={`${ar ? "الصفحة" : "Page"} ${number}`}
        aria-live="polite"
        aria-atomic="true"
      >
        {number}
      </span>
      <button
        type="button"
        aria-label={next}
        data-tooltip={next}
        disabled={!hasMore || loading}
        onClick={onNext}
      >
        <NextIcon size={16} aria-hidden="true" />
      </button>
    </nav>
  );
}
