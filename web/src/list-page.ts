import { useEffect, useState } from "react";

const pageSize = 10;

export function useListPage<T>(
  rows: T[],
  listKey: string,
  focus?: { id: string; index: number },
) {
  const [selection, setSelection] = useState({
    listKey,
    page: 1,
    focusId: undefined as string | undefined,
  });
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const focusId = focus?.id ?? selection.focusId;
  const page =
    focus && focusId !== selection.focusId
      ? Math.floor(focus.index / pageSize) + 1
      : selection.listKey === listKey
        ? Math.min(selection.page, pages)
        : 1;
  useEffect(() => {
    setSelection((current) =>
      current.listKey === listKey &&
      current.page === page &&
      current.focusId === focusId
        ? current
        : { listKey, page, focusId },
    );
  }, [listKey, page, focusId]);
  return {
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    paginated: pages > 1,
    hasMore: page < pages,
    onPrevious: () =>
      setSelection({ listKey, page: Math.max(1, page - 1), focusId }),
    onNext: () =>
      setSelection({ listKey, page: Math.min(pages, page + 1), focusId }),
  };
}
