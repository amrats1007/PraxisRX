/**
 * Phones show data tables as cards (touch-tables.css). Each cell needs its
 * column name next to the value, so this labels every cell from the table's
 * own header row and marks the table. Nothing changes on tablet or desktop.
 *
 * A table opts out with data-touch-table="keep" (for example a printed paper
 * preview or a grid whose layout is the content).
 */
const tableSelector = "main.workspace-main table";

function headerLabels(table: HTMLTableElement): string[] {
  const head = table.tHead;
  const row = head?.rows[head.rows.length - 1];
  if (!row) return [];
  const labels: string[] = [];
  for (const cell of Array.from(row.cells)) {
    const text = (cell.getAttribute("aria-label") || cell.textContent || "")
      .replace(/\s+/g, " ")
      .trim();
    for (let span = 0; span < Math.max(1, cell.colSpan); span++)
      labels.push(text);
  }
  return labels;
}

function labelTable(table: HTMLTableElement) {
  // Reception lists, dialogs, and comparison grids have their own narrow layouts.
  if (
    table.closest(
      "[data-touch-table='keep'], .reception-list-table, .prescription-paper, .print-only, dialog, [role='dialog'], .modal, [class*='measurement-comparison']",
    )
  )
    return;
  const labels = headerLabels(table);
  if (!labels.length) return;
  table.dataset.touchCards = "";
  for (const row of Array.from(table.rows)) {
    if (row.parentElement === table.tHead) continue;
    let column = 0;
    for (const cell of Array.from(row.cells)) {
      const label =
        cell.dataset.label || (cell.colSpan === 1 ? labels[column] : "") || "";
      if (cell.dataset.touchLabel !== label) cell.dataset.touchLabel = label;
      column += Math.max(1, cell.colSpan);
    }
  }
}

let observer: MutationObserver | null = null;
let frame = 0;

function labelAll() {
  frame = 0;
  document
    .querySelectorAll<HTMLTableElement>(tableSelector)
    .forEach(labelTable);
}

/**
 * List-and-details pages show the details after the list on a phone. Choosing
 * a row then brings its details into view instead of changing something far
 * below the screen.
 */
const detailSelector =
  ".patient-profile, .portal-actions-stack, .admin-editor-content, [data-touch-detail]";
const chooserSelector = "table tr.selectable, .portal-guardian-result";

function revealDetails(event: MouseEvent) {
  const target = event.target as HTMLElement | null;
  const row = target?.closest<HTMLElement>(chooserSelector);
  // Controls inside a row (reorder arrows, toggles) act in place; only the
  // row itself or its select button opens the details.
  const control = target?.closest(
    "a, input, select, textarea, button, [data-touch-stay]",
  );
  if (
    !row ||
    (control &&
      control !== row &&
      !control.matches(".row-select") &&
      !control.contains(row))
  )
    return;
  let details: HTMLElement | undefined;
  for (
    let node: HTMLElement | null = row;
    node && node !== document.body && !details;
    node = node.parentElement
  ) {
    const parent = node.parentElement;
    if (!parent) break;
    details = Array.from(parent.children).find(
      (child) => child !== node && child.matches(detailSelector),
    ) as HTMLElement | undefined;
  }
  if (!details) return;
  setTimeout(() => {
    const header =
      parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--system-header-height",
        ),
      ) || 0;
    // Details already on screen (side by side with the list) stay put.
    const top = details.getBoundingClientRect().top;
    if (top >= header && top < window.innerHeight * 0.6) return;
    window.scrollTo({
      top: details.getBoundingClientRect().top + window.scrollY - header - 8,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }, 120);
}

/**
 * Starts revealing details on list choices and, when `cards` is set (phones),
 * labelling tables as cards; returns a function that stops both.
 */
export function installTouchTables(cards = true): () => void {
  document.addEventListener("click", revealDetails, true);
  if (!cards)
    return () => document.removeEventListener("click", revealDetails, true);
  labelAll();
  observer?.disconnect();
  observer = new MutationObserver(() => {
    if (!frame) frame = requestAnimationFrame(labelAll);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener("click", revealDetails, true);
    observer?.disconnect();
    observer = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    document
      .querySelectorAll<HTMLTableElement>("table[data-touch-cards]")
      .forEach((table) => delete table.dataset.touchCards);
  };
}
