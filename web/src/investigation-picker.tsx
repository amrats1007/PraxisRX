import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, FlaskConical, Search } from "lucide-react";
import { list, type Row } from "./api";
import { useApp, useResource } from "./ui";
import { investigationCategoryLabel } from "./investigation-categories";
import "./investigation-picker.css";

const searchable = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ى/g, "ي")
    .toLocaleLowerCase();

export function InvestigationPicker({
  onSelect,
  onQueryChange,
  onReset,
  defaultValue = "",
}: {
  onSelect?: (item: Row) => void;
  onQueryChange?: (value: string) => void;
  onReset?: () => void;
  defaultValue?: string;
}) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const catalog = useResource<Row>("/staff/clinical-master-data");
  const [query, setQuery] = useState(defaultValue);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onSelect, onQueryChange });
  callbacks.current = { onSelect, onQueryChange };
  const reload = useRef(catalog.reload);
  reload.current = catalog.reload;
  const items = list(catalog.data?.value?.investigations);
  const displayName = (item: Row) =>
    String(
      (ar ? item.nameAr : item.nameEn) || item.nameAr || item.nameEn || "",
    );
  const selected = items.find((item) => item.id === selectedId && item.enabled);
  const value = selected ? displayName(selected) : query;
  const terms = searchable(value.trim()).split(/\s+/).filter(Boolean);
  const matches = (catalog.error ? [] : items).filter(
    (item) =>
      item.enabled &&
      terms.every((term) =>
        searchable([item.nameAr, item.nameEn].join(" ")).includes(term),
      ),
  );
  const choose = (item: Row) => {
    if (catalog.loading || catalog.fetching || catalog.error) return;
    onSelect?.(item);
    setSelectedId(item.id);
    setQuery(displayName(item));
    setActive(-1);
    setOpen(false);
  };

  useEffect(() => {
    if (open) reload.current();
  }, [open]);
  useEffect(() => {
    const refresh = () => reload.current();
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);
  useEffect(() => {
    if (!selectedId || catalog.loading || catalog.fetching || catalog.error)
      return;
    const item = list(catalog.data?.value?.investigations).find(
      (item) => item.id === selectedId && item.enabled,
    );
    if (item) {
      setQuery(displayName(item));
      callbacks.current.onSelect?.(item);
    } else {
      setSelectedId(null);
      callbacks.current.onQueryChange?.(query);
    }
  }, [
    selectedId,
    catalog.data,
    catalog.loading,
    catalog.fetching,
    catalog.error,
    ar,
  ]);
  useEffect(() => setActive(-1), [catalog.data, ar]);
  useEffect(() => {
    const form = input.current?.form;
    const reset = () => {
      onReset?.();
      setSelectedId(null);
      setQuery(defaultValue);
      setOpen(false);
      setActive(-1);
    };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [onReset, defaultValue]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !root.current?.contains(event.target)
      ) {
        setOpen(false);
        setActive(-1);
      }
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [open]);
  useLayoutEffect(() => {
    const panel = popup.current,
      control = input.current?.parentElement;
    if (!open || !panel || !control) return;
    // The top layer keeps the results visible inside clipped clinical panels and dialogs.
    panel.showPopover();
    const position = () => {
      const margin = 8,
        gap = 6,
        anchor = control.getBoundingClientRect();
      panel.style.width = `${Math.min(Math.max(anchor.width, 320), 640, innerWidth - margin * 2)}px`;
      const below = innerHeight - anchor.bottom - gap - margin;
      const above = anchor.top - gap - margin;
      const down = below >= Math.min(panel.scrollHeight, 360) || below >= above;
      panel.style.maxHeight = `${Math.max(0, Math.min(360, down ? below : above))}px`;
      const bounds = panel.getBoundingClientRect();
      const left = ar ? anchor.right - bounds.width : anchor.left;
      const top = down ? anchor.bottom + gap : anchor.top - gap - bounds.height;
      panel.style.left = `${Math.max(margin, Math.min(left, innerWidth - bounds.width - margin))}px`;
      panel.style.top = `${Math.max(margin, Math.min(top, innerHeight - bounds.height - margin))}px`;
    };
    position();
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    observer.observe(control);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
      if (panel.matches(":popover-open")) panel.hidePopover();
    };
  }, [open, ar]);
  useEffect(() => {
    if (open && active >= 0)
      popup.current
        ?.querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  return (
    <div className="field investigation-picker" ref={root}>
      <span>
        <label htmlFor={id}>
          {t("name")} <b className="required">*</b>
        </label>
      </span>
      <div className="investigation-picker-control">
        <Search size={18} aria-hidden="true" />
        <input
          ref={input}
          id={id}
          name="investigationName"
          type="search"
          role="combobox"
          aria-label={t("name")}
          aria-autocomplete="list"
          aria-controls={`${id}-results`}
          aria-expanded={open}
          aria-activedescendant={
            open && matches[active] ? `${id}-option-${active}` : undefined
          }
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          pattern=".*\S.*"
          placeholder={ar ? "ابحث باسم الفحص" : "Search by test name"}
          value={value}
          onChange={(event) => {
            setSelectedId(null);
            setQuery(event.target.value);
            onQueryChange?.(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={(event) => {
            if (!root.current?.contains(event.relatedTarget)) setOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && open) {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              setActive(-1);
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              setActive((current) =>
                matches.length
                  ? (current +
                      (event.key === "ArrowDown" ? 1 : current < 0 ? 0 : -1) +
                      matches.length) %
                    matches.length
                  : -1,
              );
            } else if (event.key === "Enter" && open && matches[active]) {
              event.preventDefault();
              choose(matches[active]);
            } else if (event.key === "Tab") setOpen(false);
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={ar ? "عرض قائمة الفحوصات" : "Show test catalog"}
          aria-expanded={open}
          aria-controls={`${id}-results`}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            input.current?.focus();
            setOpen(!open);
          }}
        >
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div
          ref={popup}
          popover="manual"
          className="investigation-picker-popup"
          id={`${id}-results`}
          role="listbox"
          aria-busy={catalog.loading || catalog.fetching || undefined}
          dir={ar ? "rtl" : "ltr"}
          aria-label={ar ? "الفحوصات المتاحة" : "Available tests"}
        >
          <div className="investigation-picker-heading">
            <span>{ar ? "قائمة الفحوصات" : "Test catalog"}</span>
            <span>
              {matches.length.toLocaleString(lang)} {ar ? "نتيجة" : "results"}
            </span>
          </div>
          {matches.map((item, index) => {
            return (
              <button
                type="button"
                role="option"
                tabIndex={-1}
                key={item.id}
                id={`${id}-option-${index}`}
                aria-selected={active === index}
                disabled={
                  catalog.loading || catalog.fetching || !!catalog.error
                }
                className="investigation-picker-option"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(item)}
              >
                <span className="investigation-picker-icon">
                  <FlaskConical size={19} aria-hidden="true" />
                </span>
                <span className="investigation-picker-name">
                  <strong
                    dir="auto"
                    data-tooltip={displayName(item)}
                    aria-description={displayName(item)}
                  >
                    {displayName(item)}
                  </strong>
                  <span
                    className="investigation-picker-category"
                    data-tooltip={investigationCategoryLabel(
                      item.category?.trim() || "other",
                      ar,
                    )}
                  >
                    <bdi dir="auto">
                      {investigationCategoryLabel(
                        item.category?.trim() || "other",
                        ar,
                      )}
                    </bdi>
                  </span>
                </span>
              </button>
            );
          })}
          {!matches.length && (
            <p className="investigation-picker-empty" role="status">
              {catalog.loading
                ? ar
                  ? "جارٍ تحميل الفحوصات…"
                  : "Loading tests…"
                : catalog.error
                  ? ar
                    ? "تعذر تحميل قائمة الفحوصات."
                    : "Could not load the test catalog."
                  : ar
                    ? "لا توجد فحوصات مطابقة."
                    : "No matching tests."}
              <span>
                {ar
                  ? "يمكنك إدخال اسم الفحص يدويًا"
                  : "You can enter the test name manually"}
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
