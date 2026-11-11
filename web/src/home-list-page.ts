import { useEffect, useState } from "react";

export function useHomeListPage<T>(rows: T[], day: string) {
  const [selection, setSelection] = useState({ day, page: 1 });
  const pages = Math.max(1, Math.ceil(rows.length / 10));
  const page = selection.day === day ? Math.min(selection.page, pages) : 1;
  useEffect(() => {
    setSelection((current) =>
      current.day === day && current.page === page ? current : { day, page },
    );
  }, [day, page]);
  return {
    rows: rows.slice((page - 1) * 10, page * 10),
    page,
    paginated: pages > 1,
    hasMore: page < pages,
    onPrevious: () => setSelection({ day, page: Math.max(1, page - 1) }),
    onNext: () => setSelection({ day, page: Math.min(pages, page + 1) }),
  };
}
