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
    focusPage: undefined as number | undefined,
  });
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const focusId = focus?.id ?? selection.focusId;
  const focusPage = focus ? Math.floor(focus.index / pageSize) + 1 : undefined;
  const focusMoved =
    selection.listKey === listKey &&
    selection.page === selection.focusPage &&
    focusPage !== selection.focusPage;
  const page =
    focusPage && (focusId !== selection.focusId || focusMoved)
      ? focusPage
      : selection.listKey === listKey
        ? Math.min(selection.page, pages)
        : 1;
  useEffect(() => {
    setSelection((current) =>
      current.listKey === listKey &&
      current.page === page &&
      current.focusId === focusId &&
      current.focusPage === focusPage
        ? current
        : { listKey, page, focusId, focusPage },
    );
  }, [listKey, page, focusId, focusPage]);
  return {
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    paginated: pages > 1,
    hasMore: page < pages,
    onPrevious: () =>
      setSelection({
        listKey,
        page: Math.max(1, page - 1),
        focusId,
        focusPage,
      }),
    onNext: () =>
      setSelection({
        listKey,
        page: Math.min(pages, page + 1),
        focusId,
        focusPage,
      }),
  };
}
