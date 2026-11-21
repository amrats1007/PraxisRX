import { useEffect, useState } from "react";

const pageSize = 10;

export function useListPage<T>(rows: T[], listKey: string) {
  const [selection, setSelection] = useState({ listKey, page: 1 });
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page =
    selection.listKey === listKey ? Math.min(selection.page, pages) : 1;
  useEffect(() => {
    setSelection((current) =>
      current.listKey === listKey && current.page === page
        ? current
        : { listKey, page },
    );
  }, [listKey, page]);
  return {
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    paginated: pages > 1,
    hasMore: page < pages,
    onPrevious: () => setSelection({ listKey, page: Math.max(1, page - 1) }),
    onNext: () => setSelection({ listKey, page: Math.min(pages, page + 1) }),
  };
}
