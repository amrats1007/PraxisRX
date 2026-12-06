import { useLayoutEffect, useRef, useState } from "react";
import { emptyValueProps } from "../shared/empty-value";
import { useApp } from "../shared/ui";

export type VaccinationDetail = {
  id?: string;
  label: string;
  value: string;
  date?: boolean;
};

export function ClinicalVaccinationDetails({
  fields,
}: {
  fields: VaccinationDetail[];
}) {
  const { lang } = useApp();
  const gridRef = useRef<HTMLDListElement>(null);
  const [fullRows, setFullRows] = useState<Set<number>>(new Set());

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    let frame = 0;
    let measuredWidth = 0;
    const measure = () => {
      measuredWidth = grid.getBoundingClientRect().width;
      const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
      const width = (grid.clientWidth - gap) / 2;
      if (width <= 0) return;
      // Always measure at half width, including fields currently spanning both columns.
      const probes = Array.from(grid.children).map((field) => {
        const probe = field.cloneNode(true) as HTMLElement;
        probe.removeAttribute("data-full-row");
        probe.setAttribute("aria-hidden", "true");
        probe.inert = true;
        probe.style.cssText = `position:fixed;inset:0 auto auto 0;width:${width}px;min-width:0;max-width:none;visibility:hidden;pointer-events:none;box-sizing:border-box`;
        return probe;
      });
      const fragment = document.createDocumentFragment();
      probes.forEach((probe) => fragment.append(probe));
      grid.append(fragment);
      const next = new Set<number>();
      probes.forEach((probe, index) => {
        const wraps = Array.from(probe.children).some((field) => {
          const style = getComputedStyle(field);
          const contentHeight =
            field.getBoundingClientRect().height -
            parseFloat(style.paddingTop) -
            parseFloat(style.paddingBottom) -
            parseFloat(style.borderTopWidth) -
            parseFloat(style.borderBottomWidth);
          return contentHeight > parseFloat(style.lineHeight) + 1;
        });
        if (wraps) next.add(index);
      });
      probes.forEach((probe) => probe.remove());
      setFullRows((current) =>
        current.size === next.size &&
        [...current].every((index) => next.has(index))
          ? current
          : next,
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(() => {
      if (Math.abs(grid.getBoundingClientRect().width - measuredWidth) > 0.5)
        schedule();
    });
    observer.observe(grid);
    document.fonts.addEventListener("loadingdone", schedule);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", schedule);
    };
  }, [fields]);

  return (
    <div className="clinical-summary-vaccination-details">
      <dl ref={gridRef}>
        {fields.map(({ id, label, value, date }, index) => (
          <div
            key={id || label}
            data-field-id={id}
            data-full-row={fullRows.has(index) || undefined}
          >
            <dt>{label}</dt>
            <dd {...emptyValueProps(value, lang)}>
              <bdi dir={date ? "ltr" : "auto"}>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
