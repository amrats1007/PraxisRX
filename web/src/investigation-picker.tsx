import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, FlaskConical, Search } from "lucide-react";
import { list, type Row } from "./api";
import { useApp, useResource } from "./ui";
import "./investigation-picker.css";

const searchable = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ى/g, "ي")
    .toLocaleLowerCase();

export function InvestigationPicker({
  onSelect,
  onReset,
}: {
  onSelect?: (item: Row) => void;
  onReset?: () => void;
}) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const catalog = useResource<Row>("/staff/clinical-master-data");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const terms = searchable(query.trim()).split(/\s+/).filter(Boolean);
  const matches = list(catalog.data?.value?.investigations).filter(
    (item) =>
      item.enabled &&
      terms.every((term) =>
        searchable([item.nameAr, item.nameEn, item.code].join(" ")).includes(
          term,
        ),
      ),
  );
  const displayName = (item: Row) =>
    String(
      (ar ? item.nameAr : item.nameEn) ||
        item.nameAr ||
        item.nameEn ||
        item.code ||
        "",
    );
  const choose = (item: Row) => {
    onSelect?.(item);
    setQuery(displayName(item));
    setActive(-1);
    setOpen(false);
  };

  useEffect(() => {
    const form = input.current?.form;
    const reset = () => {
      onReset?.();
      setQuery("");
      setOpen(false);
      setActive(-1);
    };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [onReset]);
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
          placeholder={
            ar ? "ابحث باسم الفحص أو الكود" : "Search by test name or code"
          }
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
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
            const secondary = ar ? item.nameEn : item.nameAr;
            return (
              <button
                type="button"
                role="option"
                tabIndex={-1}
                key={item.id}
                id={`${id}-option-${index}`}
                aria-selected={active === index}
                className="investigation-picker-option"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(item)}
              >
                <span className="investigation-picker-icon">
                  <FlaskConical size={19} aria-hidden="true" />
                </span>
                <span className="investigation-picker-name">
                  <strong dir="auto">{displayName(item)}</strong>
                  {secondary && secondary !== displayName(item) && (
                    <span dir="auto">{secondary}</span>
                  )}
                </span>
                {item.code && (
                  <span
                    className="investigation-picker-code"
                    dir="auto"
                    data-tooltip={item.code}
                    aria-description={item.code}
                  >
                    {item.code}
                  </span>
                )}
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
