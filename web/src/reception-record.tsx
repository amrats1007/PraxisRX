import {
  Children,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  StickyNote,
  CalendarX2,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";

export type ReceptionPresentation = "compact" | "ledger";
export type ReceptionTone = "neutral" | "teal" | "blue" | "warning" | "danger";

export function ReceptionPill({
  children,
  Icon,
  tone = "neutral",
  title,
  label,
  className = "",
}: {
  children: ReactNode;
  Icon?: LucideIcon;
  tone?: ReceptionTone;
  title?: string;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={`reception-status reception-pill ${className}`}
      data-tone={tone}
      title={title}
      aria-label={label}
    >
      {Icon && <Icon size={14} aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

export function ReceptionFact({
  children,
  Icon,
  title,
  className = "",
}: {
  children: ReactNode;
  Icon?: LucideIcon;
  title?: string;
  className?: string;
}) {
  return (
    <span
      className={`reception-fact ${className}`}
      title={title ?? (typeof children === "string" ? children : undefined)}
    >
      {Icon && <Icon size={14} aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

export function ReceptionPriorityBadge({
  priority,
  lang,
}: {
  priority?: string;
  lang: string;
}) {
  return priority === "urgent" ? (
    <ReceptionPill className="reception-urgent-badge" Icon={TriangleAlert}>
      {lang === "ar" ? "عاجلة" : "Urgent"}
    </ReceptionPill>
  ) : null;
}

export function ReceptionVisitNotes({
  notes,
  lang,
  cancellationReason,
  priority,
}: {
  notes: unknown;
  lang: string;
  cancellationReason?: string;
  priority?: string;
}) {
  const text = typeof notes === "string" ? notes.trim() : "";
  const reason = cancellationReason?.trim();
  const noteRow = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = noteRow.current;
    const row = node?.closest("tr");
    const reference = row?.querySelector<HTMLElement>(
      ".reception-patient-reference",
    );
    if (
      !node ||
      !row ||
      !reference ||
      row.closest("table")?.dataset.presentation !== "ledger"
    )
      return;
    // Full names and optional columns can move the file badge within the table.
    const measure = () => {
      const bounds = row.getBoundingClientRect();
      const badge = reference.getBoundingClientRect();
      const start =
        lang === "ar" ? bounds.right - badge.right : badge.left - bounds.left;
      node.style.setProperty(
        "--reception-notes-start",
        `${Math.max(0, start)}px`,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(reference);
    for (const cell of row.cells) observer.observe(cell);
    return () => {
      observer.disconnect();
      node.style.removeProperty("--reception-notes-start");
    };
  });
  if (!text && !reason && priority !== "urgent") return null;
  const label = lang === "ar" ? "ملاحظات" : "Notes";
  const reasonLabel = lang === "ar" ? "سبب الإلغاء" : "Cancellation reason";
  return (
    <div
      ref={noteRow}
      className="reception-row-notes"
      role="note"
      aria-label={reason ? `${label} · ${reasonLabel}` : label}
    >
      <ReceptionPriorityBadge priority={priority} lang={lang} />
      {text && (
        <ReceptionFact
          Icon={StickyNote}
          className="reception-visit-notes"
          title={text}
        >
          <bdi dir="auto">{text}</bdi>
        </ReceptionFact>
      )}
      {reason && (
        <span aria-label={`${reasonLabel}: ${reason}`}>
          <ReceptionFact
            Icon={CalendarX2}
            className="reception-visit-cancellation"
            title={`${reasonLabel}: ${reason}`}
          >
            <bdi dir="auto">{reason}</bdi>
          </ReceptionFact>
        </span>
      )}
    </div>
  );
}

export function ReceptionBadgeStrip({
  children,
  lang,
}: {
  children: ReactNode;
  lang: string;
}) {
  const id = useId(),
    shell = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null);
  const badges = Children.toArray(children),
    rtl = lang === "ar";
  const widths = useRef<number[]>([]);
  const [page, setPage] = useState({
    start: 0,
    end: badges.length,
    nextStart: badges.length,
    overflow: false,
  });
  useLayoutEffect(() => {
    const root = shell.current!,
      row = viewport.current!;
    let active = true;
    const measure = () => {
      if (!active || !root.clientWidth) return;
      const items = Array.from(row.children) as HTMLElement[];
      // Measure full badges before filling the page and previewing the next one.
      // Hidden badges stay measurable, but do not take space or enter the accessibility tree.
      for (const item of items) {
        item.style.width = "max-content";
        item.style.maxWidth = "none";
      }
      const sizes = items.map((item) => item.getBoundingClientRect().width);
      for (const item of items) {
        item.style.removeProperty("width");
        item.style.removeProperty("max-width");
      }
      widths.current = sizes;
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const total =
        sizes.reduce((sum, size) => sum + size, 0) +
        Math.max(0, sizes.length - 1) * gap;
      root.style.setProperty(
        "--reception-badge-content-width",
        `${Math.ceil(total)}px`,
      );
      const overflow = total > root.clientWidth + 1;
      const rootStyle = getComputedStyle(root);
      const available =
        root.clientWidth -
        (overflow
          ? 2 *
            ((parseFloat(
              rootStyle.getPropertyValue("--reception-badge-arrow-size"),
            ) || 24) +
              (parseFloat(rootStyle.columnGap) || 0))
          : 0);
      const start = overflow
        ? Math.min(page.start, Math.max(0, sizes.length - 1))
        : 0;
      let end = start,
        used = 0;
      while (end < sizes.length) {
        const next = sizes[end] + (end > start ? gap : 0);
        if (end > start && used + next > available + 1) break;
        used += next;
        end++;
      }
      // The next page starts with the clipped badge so its beginning is not skipped.
      const nextStart = end;
      if (end < sizes.length && used + gap < available) end++;
      setPage((current) =>
        current.start === start &&
        current.end === end &&
        current.nextStart === nextStart &&
        current.overflow === overflow
          ? current
          : { start, end, nextStart, overflow },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(row);
    document.fonts.ready.then(measure);
    document.fonts.addEventListener("loadingdone", measure);
    return () => {
      active = false;
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, [children, lang, page.start]);
  const advance = () =>
    setPage((current) => ({ ...current, start: current.nextStart }));
  const back = () => {
    const row = viewport.current!;
    const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
    let start = page.start - 1,
      used = widths.current[start] || 0;
    while (
      start > 0 &&
      used + gap + widths.current[start - 1] <= row.clientWidth + 1
    ) {
      used += gap + widths.current[--start];
    }
    setPage((current) => ({ ...current, start: Math.max(0, start) }));
  };
  const arrow = (left: boolean) => {
    const next = left === rtl;
    const label = rtl
      ? left
        ? "إظهار الشارات جهة اليسار"
        : "إظهار الشارات جهة اليمين"
      : left
        ? "Show badges to the left"
        : "Show badges to the right";
    const Icon = left ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        className={`reception-badge-arrow reception-badge-arrow--${left ? "left" : "right"}`}
        aria-label={label}
        title={label}
        aria-controls={id}
        disabled={next ? page.nextStart >= badges.length : page.start === 0}
        onClick={next ? advance : back}
      >
        <Icon size={14} aria-hidden="true" />
      </button>
    );
  };
  return (
    <div
      ref={shell}
      className="reception-badge-strip"
      data-overflow={page.overflow}
    >
      {page.overflow && arrow(true)}
      <div
        ref={viewport}
        id={id}
        className="reception-row-secondary"
        dir={rtl ? "rtl" : "ltr"}
      >
        {badges.map((badge, index) => (
          <span
            key={(badge as { key?: string }).key ?? index}
            className="reception-badge-item"
            data-visible={index >= page.start && index < page.end}
            data-partial={
              (index === page.nextStart && index < page.end) || undefined
            }
            aria-hidden={index < page.start || index >= page.end || undefined}
            inert={index < page.start || index >= page.end}
          >
            {badge}
          </span>
        ))}
      </div>
      {page.overflow && arrow(false)}
    </div>
  );
}

// Keep the disclosure anchored to its row while its panel escapes table scroll
// clipping. Native summary keyboard behavior and ordinary buttons remain usable.
export function ReceptionActionMenu({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLDetailsElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) trigger.current?.querySelector("summary")?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const anchor = trigger.current?.getBoundingClientRect();
    const menu = panel.current?.getBoundingClientRect();
    if (anchor && menu) {
      setPosition({
        left: Math.max(
          8,
          Math.min(anchor.right - menu.width, innerWidth - menu.width - 8),
        ),
        top:
          anchor.bottom + menu.height + 8 <= innerHeight
            ? anchor.bottom + 5
            : Math.max(8, anchor.top - menu.height - 5),
      });
    }
    panel.current
      ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus({ preventScroll: true });
    const outside = (event: PointerEvent | FocusEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !trigger.current?.contains(target) &&
        !panel.current?.contains(target)
      )
        close();
    };
    const move = (event: Event) => {
      if (event.target instanceof Node && panel.current?.contains(event.target))
        return;
      const currentAnchor = trigger.current?.getBoundingClientRect();
      // Opening an offscreen trigger can deliver an earlier scroll event after
      // the menu is positioned. Dismiss only when its anchor actually moves.
      if (
        event.type === "scroll" &&
        anchor &&
        currentAnchor &&
        Math.abs(currentAnchor.top - anchor.top) < 1 &&
        Math.abs(currentAnchor.left - anchor.left) < 1
      )
        return;
      close();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("scroll", move, true);
    window.addEventListener("resize", move);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("scroll", move, true);
      window.removeEventListener("resize", move);
    };
  }, [open]);
  return (
    <details ref={trigger} className="reception-action-menu" open={open}>
      <summary
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={(event) => {
          event.preventDefault();
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
          if (event.key === "Escape") close(true);
        }}
      >
        <MoreHorizontal size={18} aria-hidden="true" />
      </summary>
      {open &&
        createPortal(
          <div
            id={id}
            ref={panel}
            className="reception-action-menu-items"
            role="group"
            aria-label={label}
            style={{ position: "fixed", ...position }}
            dir={document.documentElement.dir || "ltr"}
            onClickCapture={(event) => {
              if ((event.target as Element).closest("button:not(:disabled)"))
                // Dialogs must remember the disclosure: this portal action
                // disappears when its click closes the menu.
                trigger.current
                  ?.querySelector("summary")
                  ?.focus({ preventScroll: true });
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close(true);
              }
            }}
            onClick={(event) => {
              if ((event.target as Element).closest("button:not(:disabled)"))
                close();
            }}
          >
            {children}
          </div>,
          document.body,
        )}
    </details>
  );
}
