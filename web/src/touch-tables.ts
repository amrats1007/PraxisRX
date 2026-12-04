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

/**
 * Treatment-plan documents have no header section, so a wide table becomes
 * cards only when its first row is plainly a heading: every title is bold and
 * the rows below are not. Any other wide table keeps its grid, because reading
 * a first medicine as a column name would change the plan's meaning.
 */
function labelPlanTable(table: HTMLTableElement) {
  const rows = Array.from(table.rows);
  const text = (cell: Element) =>
    (cell.textContent || "").replace(/\s+/g, " ").trim();
  const bold = (cell: Element) =>
    Array.from(cell.querySelectorAll<HTMLElement>("p > span"))
      .filter(text)
      .every((run) => run.style.fontWeight === "bold");
  const columns = rows[0]?.cells.length || 0;
  table.toggleAttribute("data-touch-blank", !text(table));
  if (
    columns < 3 ||
    rows.length < 2 ||
    rows.some(
      (row) =>
        row.cells.length !== columns ||
        Array.from(row.cells).some((cell) => cell.colSpan > 1),
    ) ||
    !Array.from(rows[0].cells).every((cell) => text(cell) && bold(cell)) ||
    rows
      .slice(1)
      .some((row) =>
        Array.from(row.cells).every((cell) => !text(cell) || bold(cell)),
      )
  )
    return;
  table.dataset.touchCards = "";
  const labels = Array.from(rows[0].cells, text);
  rows.forEach((row, index) => {
    if (!index) row.dataset.touchHead = "";
    else
      Array.from(row.cells).forEach((cell, column) => {
        cell.dataset.touchLabel = labels[column];
        cell.toggleAttribute("data-touch-blank", !text(cell));
      });
  });
}

function labelTable(table: HTMLTableElement) {
  // Reception lists, dialogs, and comparison grids have their own narrow layouts.
  if (
    table.closest(
      "[data-touch-table='keep'], .reception-list-table, .prescription-paper, .print-only, .merge-comparison-table, dialog, [role='dialog'], .modal, [class*='measurement-comparison']",
    )
  )
    return;
  if (table.closest(".plan-document")) {
    if (!table.closest(".plan-document-editor")) labelPlanTable(table);
    return;
  }
  const labels = headerLabels(table);
  if (!labels.length) return;
  table.dataset.touchCards = "";
  // A dose such as "5 ml" followed by Arabic wraps in the wrong order when it
  // is laid out left to right, so Arabic text keeps its own direction.
  table
    .querySelectorAll<HTMLElement>(".record-body-prescription td > bdi")
    .forEach((value) => {
      if (/[ؠ-ي]/.test(value.textContent || "")) value.dir = "rtl";
    });
  for (const row of Array.from(table.rows)) {
    if (row.parentElement === table.tHead) continue;
    let column = 0;
    for (const cell of Array.from(row.cells)) {
      const label =
        cell.dataset.label || (cell.colSpan === 1 ? labels[column] : "") || "";
      if (cell.dataset.touchLabel !== label) cell.dataset.touchLabel = label;
      // Cards may drop fields that hold nothing but a dash.
      cell.toggleAttribute(
        "data-touch-empty",
        /^[\s—–-]*$/.test(cell.textContent || "") &&
          !cell.querySelector("input, select, textarea, button, svg, img"),
      );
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
  ".patient-profile, .portal-actions-stack, .admin-editor-content, .print-template-editor, [data-touch-detail]";
const chooserSelector =
  "table tr.selectable, .portal-guardian-result, .admin-record-add, .portal-guardian-create";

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
      !control.matches(".row-select, .portal-guardian-select") &&
      !control.contains(row))
  )
    return;
  // The details may only appear once the choice has rendered.
  setTimeout(() => {
    let details: HTMLElement | undefined;
    for (
      let node: HTMLElement | null = row;
      node && node !== document.body && !details;
      node = node.parentElement
    )
      details = Array.from(node.parentElement?.children || []).find(
        (child) => child !== node && child.matches(detailSelector),
      ) as HTMLElement | undefined;
    if (!details?.getClientRects().length) return;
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
  observer.observe(document.body, {
    childList: true,
    characterData: true,
    subtree: true,
  });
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
