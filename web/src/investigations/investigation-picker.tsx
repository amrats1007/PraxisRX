import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, FlaskConical, Search, X } from "lucide-react";
import { list, type Row } from "../shared/api";
import { useApp, useResource } from "../shared/ui";
import {
  investigationCategories,
  investigationCategoryLabel,
} from "./investigation-categories";
import "./investigation-picker.css";

const searchable = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ى/g, "ي")
    .toLocaleLowerCase();

export const investigationNameKey = (value: string) =>
  searchable(value.trim()).replace(/\s+/g, " ");

export const investigationName = (item: Row, ar: boolean) =>
  String(
    (ar ? item.nameAr : item.nameEn) ||
      item.nameAr ||
      item.nameEn ||
      item.name ||
      "",
  );

export const investigationMatchesName = (item: Row, name: string) => {
  const key = investigationNameKey(name);
  return (
    !!key &&
    [investigationName(item, true), investigationName(item, false)].some(
      (alias) => investigationNameKey(alias) === key,
    )
  );
};

export function InvestigationPicker({
  onSelect,
  onQueryChange,
  onReset,
  defaultValue = "",
  multiple = false,
  selectedItems = [],
  onSelectionChange,
  queryValue,
}: {
  onSelect?: (item: Row) => void;
  onQueryChange?: (value: string) => void;
  onReset?: () => void;
  defaultValue?: string;
  multiple?: boolean;
  selectedItems?: Row[];
  onSelectionChange?: (items: Row[]) => void;
  queryValue?: string;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const catalog = useResource<Row>("/staff/clinical-master-data");
  const [internalQuery, setInternalQuery] = useState(defaultValue);
  const query = queryValue ?? internalQuery;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const control = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onSelect, onQueryChange, onSelectionChange });
  callbacks.current = { onSelect, onQueryChange, onSelectionChange };
  const setQuery = (value: string) => {
    setInternalQuery(value);
    if (multiple) callbacks.current.onQueryChange?.(value);
  };
  const reload = useRef(catalog.reload);
  reload.current = catalog.reload;
  const items = list(catalog.data?.value?.investigations);
  const displayName = (item: Row) => investigationName(item, ar);
  const selected = items.find((item) => item.id === selectedId && item.enabled);
  const value = !multiple && selected ? displayName(selected) : query;
  const terms = searchable(value.trim()).split(/\s+/).filter(Boolean);
  const filtered = (catalog.error ? [] : items).filter(
    (item) =>
      item.enabled &&
      terms.every((term) =>
        searchable([item.nameAr, item.nameEn].join(" ")).includes(term),
      ),
  );
  const groups = [
    ...new Set(
      investigationCategories(catalog.data?.value).map((category) =>
        category.trim(),
      ),
    ),
  ]
    .map((category) => ({
      category,
      start: 0,
      items: filtered.filter(
        (item) => (item.category?.trim() || "other") === category,
      ),
    }))
    .filter((group) => group.items.length);
  let offset = 0;
  for (const group of groups) {
    group.start = offset;
    offset += group.items.length;
  }
  const matches = groups.flatMap((group) => group.items);
  const remove = (item: Row) => {
    onSelectionChange?.(
      selectedItems.filter((selected) => selected.id !== item.id),
    );
    input.current?.focus();
  };
  const choose = (item: Row) => {
    if (!item.manual && (catalog.loading || catalog.fetching || catalog.error))
      return;
    if (multiple) {
      onSelectionChange?.(
        selectedItems.some((selected) => selected.id === item.id)
          ? selectedItems.filter((selected) => selected.id !== item.id)
          : [...selectedItems, item],
      );
      setQuery("");
      input.current?.focus();
    } else {
      onSelect?.(item);
      setSelectedId(item.id);
      setQuery(displayName(item));
    }
    setActive(-1);
    setOpen(multiple);
  };
  const addManual = () => {
    const name = query.trim();
    if (!name) return;
    const existing = selectedItems.find((item) =>
      investigationMatchesName(item, name),
    );
    if (existing) {
      setQuery("");
      return;
    }
    choose({
      id: `manual:${investigationNameKey(name)}`,
      nameAr: name,
      nameEn: name,
      category: "other",
      manual: true,
      enabled: true,
    });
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
    if (multiple) {
      if (catalog.loading || catalog.fetching || catalog.error) return;
      const next = selectedItems.map(
        (selected) =>
          items.find((item) => item.id === selected.id && item.enabled) ||
          selected,
      );
      if (next.some((item, index) => item !== selectedItems[index]))
        callbacks.current.onSelectionChange?.(next);
      return;
    }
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
    multiple,
    selectedItems,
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
      anchorControl = control.current;
    if (!open || !panel || !anchorControl) return;
    // The top layer keeps the results visible inside clipped clinical panels and dialogs.
    panel.showPopover();
    const position = () => {
      const margin = 8,
        gap = 6,
        anchor = anchorControl.getBoundingClientRect(),
        vv = window.visualViewport,
        vh = vv ? vv.height : innerHeight,
        vTop = vv ? vv.offsetTop : 0,
        vLeft = vv ? vv.offsetLeft : 0,
        vw = vv ? vv.width : innerWidth,
        rootStyle = getComputedStyle(document.documentElement),
        headerHeight =
          parseFloat(rootStyle.getPropertyValue("--system-header-height")) || 0,
        keyboardOpen = vv ? vv.height < innerHeight - 120 : false,
        tabBar =
          !keyboardOpen && document.querySelector<HTMLElement>(".touch-nav"),
        navClearance = tabBar
          ? Math.max(0, innerHeight - tabBar.getBoundingClientRect().top)
          : 0,
        safeTop = Math.max(margin, headerHeight + margin),
        safeBottom = vTop + vh - Math.max(margin, navClearance + margin);
      panel.style.width = `${anchor.width}px`;
      const below = Math.max(0, safeBottom - anchor.bottom - gap);
      const above = Math.max(0, anchor.top - gap - Math.max(vTop + margin, safeTop));
      const down = below >= Math.min(panel.scrollHeight, 360) || below >= above;
      panel.style.maxHeight = `${Math.max(0, Math.min(360, down ? below : above))}px`;
      const bounds = panel.getBoundingClientRect();
      const left = ar ? anchor.right - bounds.width : anchor.left;
      const top = down ? anchor.bottom + gap : anchor.top - gap - bounds.height;
      const minLeft = vLeft + margin;
      const maxLeft = Math.max(minLeft, vLeft + vw - bounds.width - margin);
      const minTop = Math.max(vTop + margin, safeTop);
      const maxTop = Math.max(minTop, safeBottom - bounds.height);
      panel.style.left = `${Math.max(minLeft, Math.min(left, maxLeft))}px`;
      panel.style.top = `${Math.max(minTop, Math.min(top, maxTop))}px`;
    };
    position();
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    document.addEventListener("scroll", position, true);
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    observer.observe(anchorControl);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
      document.removeEventListener("scroll", position, true);
      if (panel.matches(":popover-open")) panel.hidePopover();
    };
  }, [open, ar]);
  useEffect(() => {
    if (open && active >= 0)
      popup.current
        ?.querySelector('[data-active="true"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  return (
    <div className="field investigation-picker" ref={root}>
      <span>
        <label htmlFor={id}>
          {ar ? "الفحص" : "Test"} <b className="required">*</b>
        </label>
      </span>
      <div
        className="investigation-picker-control"
        ref={control}
        data-multiple={multiple || undefined}
      >
        <Search size={18} aria-hidden="true" />
        {multiple &&
          selectedItems.map((item) => (
            <span className="investigation-picker-chip" key={item.id}>
              <bdi dir="auto">{displayName(item)}</bdi>
              <button
                data-action="delete"
                type="button"
                aria-label={(ar ? "إزالة " : "Remove ") + displayName(item)}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => remove(item)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </span>
          ))}
        <input
          ref={input}
          id={id}
          name="investigationName"
          type="search"
          role="combobox"
          aria-label={ar ? "الفحص" : "Test"}
          aria-autocomplete="list"
          aria-controls={`${id}-results`}
          aria-expanded={open}
          aria-activedescendant={
            open && matches[active] ? `${id}-option-${active}` : undefined
          }
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required={!multiple || !selectedItems.length}
          pattern={multiple && selectedItems.length ? undefined : ".*\\S.*"}
          placeholder={ar ? "ابحث باسم الفحص" : "Search by test name"}
          value={value}
          onChange={(event) => {
            setSelectedId(null);
            setQuery(event.target.value);
            if (!multiple) onQueryChange?.(event.target.value);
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
            } else if (event.key === "Enter" && multiple && query.trim()) {
              event.preventDefault();
              addManual();
            } else if (
              event.key === "Backspace" &&
              multiple &&
              !query &&
              selectedItems.length
            ) {
              remove(selectedItems[selectedItems.length - 1]);
            } else if (event.key === "Tab") setOpen(false);
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={ar ? "عرض قائمة الفحوصات" : "Show Test Catalog"}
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
          aria-multiselectable={multiple || undefined}
          aria-busy={catalog.loading || catalog.fetching || undefined}
          dir={ar ? "rtl" : "ltr"}
          aria-label={ar ? "الفحوصات المتاحة" : "Available Tests"}
        >
          {groups.map((group) => (
            <div
              role="group"
              aria-label={investigationCategoryLabel(group.category, ar)}
              key={group.category}
              className="investigation-picker-group"
            >
              <div className="investigation-picker-category-heading">
                {investigationCategoryLabel(group.category, ar)}
              </div>
              {group.items.map((item, groupIndex) => {
                const index = group.start + groupIndex;
                const checked =
                  multiple &&
                  selectedItems.some((selected) => selected.id === item.id);
                return (
                  <button
                    type="button"
                    role="option"
                    tabIndex={-1}
                    key={item.id}
                    id={`${id}-option-${index}`}
                    aria-selected={multiple ? checked : active === index}
                    data-active={active === index || undefined}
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
                    </span>
                    {checked && <Check size={17} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          ))}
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
          {multiple && query.trim() && (
            <button
              type="button"
              className="investigation-picker-manual"
              onPointerDown={(event) => event.preventDefault()}
              onClick={addManual}
            >
              {ar ? "إضافة الفحص: " : "Add Test: "}
              <bdi dir="auto">{query.trim()}</bdi>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
