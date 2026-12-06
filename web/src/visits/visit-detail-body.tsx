import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useDeviceClass } from "../shared/device-class";

export type VisitDetail = [string, ReactNode];
export const hasVisitDetail = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  (typeof value !== "string" || (value.trim() !== "" && value.trim() !== "—"));

/** Pack pairs at the actual panel width, promoting only values that need it. */
export function VisitDetailBody({
  groups,
  prefix,
  heading,
  singleColumnBelow = 0,
  rowPerGroup = false,
}: {
  groups: VisitDetail[][];
  prefix: string;
  heading?: string;
  singleColumnBelow?: number;
  /** Start every group on its own row so related pairs stay side by side. */
  rowPerGroup?: boolean;
}) {
  // Phones and tablets show each pair as its own tile (touch-portal.css).
  const tiles = useDeviceClass() !== "desktop";
  const body = useRef<HTMLTableSectionElement>(null);
  const [wide, setWide] = useState<Set<number>>(() => new Set());
  const [singleColumn, setSingleColumn] = useState(false);
  const measured = useRef(new Map<number, { key: string; wide: boolean }>());
  let next = 0;
  const populated = groups.flatMap((group, groupIndex) =>
    group
      .filter(([, value]) => hasVisitDetail(value))
      .map(([label, value]) => ({
        label,
        value,
        index: next++,
        group: groupIndex,
      })),
  );
  useLayoutEffect(() => {
    const node = body.current,
      table = node?.closest("table");
    if (!node || !table) return;
    let frame = 0;
    const measure = () => {
      const tableWidth = table.getBoundingClientRect().width;
      if (tableWidth <= 0) return;
      const narrow =
        tiles || (singleColumnBelow > 0 && tableWidth <= singleColumnBelow);
      setSingleColumn(narrow);
      const valueColumn = table.querySelector("colgroup col:nth-child(2)");
      const width =
        valueColumn?.getBoundingClientRect().width || table.clientWidth * 0.29;
      if (width <= 0) return;
      const expanded = new Set<number>();
      const indices = new Set<number>();
      const pending: { index: number; key: string; probe: HTMLElement }[] = [];
      const probes = document.createDocumentFragment();
      for (const cell of node.querySelectorAll<HTMLElement>(
        "td[data-visit-detail-index]",
      )) {
        const index = Number(cell.dataset.visitDetailIndex);
        indices.add(index);
        if (narrow || /[\r\n]/.test(cell.textContent || "")) {
          expanded.add(index);
          continue;
        }
        const style = getComputedStyle(cell);
        const key = JSON.stringify([
          width,
          cell.innerHTML,
          style.fontFamily,
          style.fontSize,
          style.fontWeight,
          style.fontStyle,
          style.fontStretch,
          style.lineHeight,
          style.letterSpacing,
          style.wordSpacing,
          style.whiteSpace,
          style.wordBreak,
          style.overflowWrap,
          style.textTransform,
          style.direction,
        ]);
        const cached = measured.current.get(index);
        if (cached?.key === key) {
          if (cached.wide) expanded.add(index);
          continue;
        }
        // Measure every value at its candidate half-row width, even when its
        // current row spans. This prevents resize/observer oscillation.
        const probe = cell.cloneNode(true) as HTMLElement;
        probe.removeAttribute("id");
        probe.removeAttribute("headers");
        probe.setAttribute("aria-hidden", "true");
        probe.inert = true;
        probe.style.cssText = `display:block;position:fixed;inset:0 auto auto 0;width:${width}px;min-width:0;max-width:none;height:auto;max-height:none;visibility:hidden;pointer-events:none;box-sizing:border-box;`;
        probes.append(probe);
        pending.push({ index, key, probe });
      }
      // Mount all probes before reading any geometry. Alternating each append,
      // measurement and removal forces a document layout for every value.
      if (pending.length) {
        table.parentElement!.append(probes);
        try {
          for (const { index, key, probe } of pending) {
            const style = getComputedStyle(probe);
            const extras = [
              style.paddingTop,
              style.paddingBottom,
              style.borderTopWidth,
              style.borderBottomWidth,
            ].reduce((sum, value) => sum + (parseFloat(value) || 0), 0);
            const line =
              parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
            const wide =
              probe.getBoundingClientRect().height - extras > line + 1;
            measured.current.set(index, { key, wide });
            if (wide) expanded.add(index);
          }
        } finally {
          for (const { probe } of pending) probe.remove();
        }
      }
      for (const index of measured.current.keys())
        if (!indices.has(index)) measured.current.delete(index);
      setWide((current) =>
        current.size === expanded.size &&
        [...current].every((index) => expanded.has(index))
          ? current
          : expanded,
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const fontChanged = () => {
      measured.current.clear();
      schedule();
    };
    measure();
    const size = new ResizeObserver(schedule);
    size.observe(table);
    const content = new MutationObserver(schedule);
    content.observe(node, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    document.fonts.addEventListener("loadingdone", fontChanged);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      content.disconnect();
      document.fonts.removeEventListener("loadingdone", fontChanged);
    };
  }, [groups, singleColumnBelow, tiles]);
  const rows: (typeof populated)[] = [];
  let pending: typeof populated = [];
  for (const entry of populated) {
    if (rowPerGroup && pending.length && pending[0].group !== entry.group) {
      rows.push(pending);
      pending = [];
    }
    if (wide.has(entry.index)) {
      if (pending.length) rows.push(pending);
      pending = [];
      rows.push([entry]);
    } else {
      pending.push(entry);
      if (pending.length === 2) {
        rows.push(pending);
        pending = [];
      }
    }
  }
  if (pending.length) rows.push(pending);
  return (
    <tbody ref={body} data-single-column={singleColumn || undefined}>
      {heading && (
        <tr className="patient-directory-measurements-heading">
          <th colSpan={4} scope="colgroup">
            {heading}
          </th>
        </tr>
      )}
      {rows.map((row) => (
        <tr key={row[0].index}>
          {row.map(({ label, value, index }) => (
            <Fragment key={index}>
              <th scope="row" id={`${prefix}-${index}`}>
                {label}
              </th>
              <td
                className="visit-detail-value"
                data-visit-detail-index={index}
                headers={`${prefix}-${index}`}
                colSpan={wide.has(index) ? 3 : 1}
              >
                {value}
              </td>
            </Fragment>
          ))}
          {row.length === 1 && !wide.has(row[0].index) && (
            <td colSpan={2} aria-hidden="true" />
          )}
        </tr>
      ))}
    </tbody>
  );
}
