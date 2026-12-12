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
import { ReceptionNotePreview } from "./reception-note-preview";
import { useDeviceClass } from "../shared/device-class";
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
      data-tooltip={title}
      aria-description={title}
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
      data-tooltip={
        title ?? (typeof children === "string" ? children : undefined)
      }
      aria-description={
        title ?? (typeof children === "string" ? children : undefined)
      }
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
  const reasonLabel = lang === "ar" ? "سبب الإلغاء" : "Cancellation Reason";
  return (
    <div
      ref={noteRow}
      className="reception-row-notes"
      role="note"
      aria-label={reason ? `${label} · ${reasonLabel}` : label}
    >
      <ReceptionPriorityBadge priority={priority} lang={lang} />
      {text && (
        <ReceptionNotePreview
          Icon={StickyNote}
          className="reception-visit-notes"
          text={text}
          label={label}
          lang={lang}
        />
      )}
      {reason && (
        <span aria-label={`${reasonLabel}: ${reason}`}>
          <ReceptionNotePreview
            Icon={CalendarX2}
            className="reception-visit-cancellation"
            text={reason}
            label={reasonLabel}
            lang={lang}
          />
        </span>
      )}
    </div>
  );
}

type BadgeMeasurement = {
  prepare: () => void;
  readWidths: () => void;
  applyWidths: () => void;
  readLayout: () => void;
  commit: () => void;
};

type BadgeLayout = {
  sizes: number[];
  gap: number;
  available: number;
  overflow: boolean;
};

function fitBadgePage(layout: BadgeLayout, requestedStart: number) {
  const { sizes, gap, available, overflow } = layout;
  const start = overflow
    ? Math.min(requestedStart, Math.max(0, sizes.length - 1))
    : 0;
  let end = start,
    used = 0;
  while (end < sizes.length) {
    const next = sizes[end] + (end > start ? gap : 0);
    if (end > start && used + next > available + 1) break;
    used += next;
    end++;
  }
  const nextStart = end;
  if (end < sizes.length && used + gap < available) end++;
  return { start, end, nextStart, overflow };
}

// Every visible row shares one layout pass per phase. Interleaving writes and
// geometry reads independently in 200 rows forced hundreds of page layouts.
const pendingBadgeMeasurements = new Set<BadgeMeasurement>();
let badgeMeasurementFrame = 0;
function scheduleBadgeMeasurement(measurement: BadgeMeasurement) {
  pendingBadgeMeasurements.add(measurement);
  if (badgeMeasurementFrame) return;
  badgeMeasurementFrame = requestAnimationFrame(() => {
    badgeMeasurementFrame = 0;
    const batch = [...pendingBadgeMeasurements];
    pendingBadgeMeasurements.clear();
    for (const phase of [
      "prepare",
      "readWidths",
      "applyWidths",
      "readLayout",
      "commit",
    ] as const)
      for (const item of batch) item[phase]();
  });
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
  // Phones and tablets show every badge, wrapped onto as many lines as needed,
  // instead of paging a single line with arrows.
  const wrap = useDeviceClass() !== "desktop";
  const [ready, setReady] = useState(false);
  // Wrapped badges need no measuring, but they would still reflow when the UI
  // font arrives; reveal them once fonts settle, like the paged strip.
  const [fontsSettled, setFontsSettled] = useState(
    () => document.fonts.status !== "loading",
  );
  useEffect(() => {
    if (!wrap) return;
    let active = true;
    const check = () => {
      if (!active) return;
      if (document.fonts.status === "loading") document.fonts.ready.then(check);
      else setFontsSettled(true);
    };
    check();
    return () => {
      active = false;
    };
  }, [wrap]);
  const measuredLayout = useRef<BadgeLayout>({
    sizes: [],
    gap: 0,
    available: 0,
    overflow: false,
  });
  const [page, setPage] = useState({
    start: 0,
    end: badges.length,
    nextStart: badges.length,
    overflow: false,
  });
  const latestPage = useRef(page);
  latestPage.current = page;
  const invalidateMeasurement = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    if (wrap) return;
    const root = shell.current!,
      row = viewport.current!;
    let active = true;
    let visible = false;
    let items: HTMLElement[] = [],
      sizes: number[] = [],
      gap = 0,
      total = 0;
    let nextPage = latestPage.current;
    let measurable = false;
    let waitingForFonts = false;
    const measurement: BadgeMeasurement = {
      prepare() {
        if (!active) return;
        items = Array.from(row.children) as HTMLElement[];
        // Measure full badges before filling the page and previewing the next one.
        // Hidden badges stay measurable, but do not take space or enter the accessibility tree.
        for (const item of items) {
          item.style.width = "max-content";
          item.style.maxWidth = "none";
        }
      },
      readWidths() {
        if (!active) return;
        measurable = root.clientWidth > 0;
        sizes = items.map((item) => item.getBoundingClientRect().width);
        gap = parseFloat(getComputedStyle(row).columnGap) || 0;
        total =
          sizes.reduce((sum, size) => sum + size, 0) +
          Math.max(0, sizes.length - 1) * gap;
      },
      applyWidths() {
        if (!active) return;
        for (const item of items) {
          item.style.removeProperty("width");
          item.style.removeProperty("max-width");
        }
        const width = `${Math.ceil(total)}px`;
        if (
          root.style.getPropertyValue("--reception-badge-content-width") !==
          width
        )
          root.style.setProperty("--reception-badge-content-width", width);
      },
      readLayout() {
        if (!active || !measurable) return;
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
        measuredLayout.current = { sizes, gap, available, overflow };
        nextPage = fitBadgePage(
          measuredLayout.current,
          latestPage.current.start,
        );
      },
      commit() {
        if (!active || !measurable) return;
        if (document.fonts.status === "loading") {
          if (!waitingForFonts) {
            waitingForFonts = true;
            // Layout can start a new font-loading cycle after the effect's
            // initial ready promise. Wait for that cycle, including fallbacks.
            document.fonts.ready.then(() => {
              waitingForFonts = false;
              measure();
            });
          }
          return;
        }
        setPage((current) =>
          current.start === nextPage.start &&
          current.end === nextPage.end &&
          current.nextStart === nextPage.nextStart &&
          current.overflow === nextPage.overflow
            ? current
            : nextPage,
        );
        // Reveal the already fitted page together with its navigation controls.
        // Keep later background measurements visible and batched across rows.
        setReady(true);
      },
    };
    const measure = () => {
      if (active && visible) scheduleBadgeMeasurement(measurement);
    };
    invalidateMeasurement.current = measure;
    // Prepare nearby rows before scrolling reaches them. Offscreen badge strips
    // do not need geometry work on every live refresh of a large queue.
    const visibility = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (visible) measure();
        else pendingBadgeMeasurements.delete(measurement);
      },
      { rootMargin: "200px 0px" },
    );
    visibility.observe(root);
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(row);
    // Fresh JSX on a live refresh need not invalidate identical badge content.
    // Observe actual text/structure/class changes, excluding our width styles
    // and paging accessibility attributes so measuring cannot reschedule itself.
    const content = new MutationObserver(measure);
    content.observe(row, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    document.fonts.ready.then(measure);
    document.fonts.addEventListener("loadingdone", measure);
    return () => {
      active = false;
      invalidateMeasurement.current = () => {};
      pendingBadgeMeasurements.delete(measurement);
      observer.disconnect();
      content.disconnect();
      visibility.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, [lang, wrap]);
  useLayoutEffect(() => {
    invalidateMeasurement.current();
  }, [page.start]);
  const advance = () =>
    // Apply the cached geometry in the click itself. Waiting for the next frame
    // left the forward button briefly enabled after reaching the final page.
    setPage((current) =>
      fitBadgePage(measuredLayout.current, current.nextStart),
    );
  const back = () => {
    const { sizes, gap, available } = measuredLayout.current;
    let start = page.start - 1,
      used = sizes[start] || 0;
    while (start > 0 && used + gap + sizes[start - 1] <= available + 1) {
      used += gap + sizes[--start];
    }
    setPage(fitBadgePage(measuredLayout.current, Math.max(0, start)));
  };
  const arrow = (left: boolean) => {
    const next = left === rtl;
    const label = rtl
      ? left
        ? "إظهار الشارات جهة اليسار"
        : "إظهار الشارات جهة اليمين"
      : left
        ? "Show Badges to the Left"
        : "Show Badges to the Right";
    const Icon = left ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        className={`reception-badge-arrow reception-badge-arrow--${left ? "left" : "right"}`}
        aria-label={label}
        data-tooltip={label}
        aria-controls={id}
        disabled={next ? page.nextStart >= badges.length : page.start === 0}
        onClick={next ? advance : back}
      >
        <Icon size={14} aria-hidden="true" />
      </button>
    );
  };
  if (wrap)
    return (
      <div
        ref={shell}
        className="reception-badge-strip"
        data-wrap=""
        data-ready={fontsSettled}
      >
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
              data-visible="true"
            >
              {badge}
            </span>
          ))}
        </div>
      </div>
    );
  return (
    <div
      ref={shell}
      className="reception-badge-strip"
      data-ready={ready}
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
  useLayoutEffect(() => {
    if (!open) return;
    const anchor = trigger.current?.getBoundingClientRect();
    const menu = panel.current?.getBoundingClientRect();
    if (anchor && menu) {
      const viewport = window.visualViewport;
      const vvLeft = viewport?.offsetLeft ?? 0;
      const vvTop = viewport?.offsetTop ?? 0;
      const vvWidth = viewport?.width ?? innerWidth;
      const vvHeight = viewport?.height ?? innerHeight;
      const rootStyles = getComputedStyle(document.documentElement);
      const bodyStyles = getComputedStyle(document.body);
      const safeTop =
        Number.parseFloat(rootStyles.getPropertyValue("--touch-safe-top")) || 0;
      const navOffset =
        Number.parseFloat(
          bodyStyles.getPropertyValue("--touch-nav-offset"),
        ) || 0;
      const headerBottom =
        document.querySelector<HTMLElement>(".system-header")
          ?.getBoundingClientRect().bottom ?? 0;
      const navTop =
        document.querySelector<HTMLElement>(".touch-nav")?.getBoundingClientRect()
          .top ?? vvTop + vvHeight;
      const topFloor = Math.max(vvTop + 8, headerBottom + 8, vvTop + safeTop + 8);
      const bottomLimit = Math.min(
        vvTop + vvHeight - 8,
        vvTop + vvHeight - navOffset - 8,
        navTop - 8,
      );
      const leftFloor = vvLeft + 8;
      const rightLimit = Math.max(leftFloor, vvLeft + vvWidth - menu.width - 8);
      const prefersBelow = anchor.bottom + menu.height + 5 <= bottomLimit;
      setPosition({
        left: Math.max(leftFloor, Math.min(anchor.right - menu.width, rightLimit)),
        top: prefersBelow
          ? anchor.bottom + 5
          : Math.max(
              topFloor,
              Math.min(anchor.top - menu.height - 5, bottomLimit - menu.height),
            ),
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
        data-tooltip={label}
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
