import { useLayoutEffect, useRef, type ReactNode } from "react";
import { SystemBrand } from "./system-brand";

export function SystemHeader({
  dark,
  surface,
  reception = false,
  doctor = false,
  homeLabel,
  onHome,
  marker,
  menu,
  children,
}: {
  dark: boolean;
  surface: "public" | "work" | "guardian" | "admin";
  reception?: boolean;
  doctor?: boolean;
  homeLabel?: string;
  onHome?: () => void;
  marker?: ReactNode;
  menu?: ReactNode;
  children: ReactNode;
}) {
  const header = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = header.current;
    if (!element) return;
    const measure = () =>
      document.documentElement.style.setProperty(
        "--system-header-height",
        `${element.getBoundingClientRect().height}px`,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <header
      ref={header}
      className={
        "system-header " +
        (surface === "public" ? "public-header" : "topbar") +
        (surface === "admin" ? " administration-header" : "")
      }
      data-header-surface={surface}
      data-reception={reception || undefined}
      data-doctor={doctor || undefined}
    >
      <div className="system-header-identity">
        {menu}
        {onHome ? (
          <button className="brand" aria-label={homeLabel} onClick={onHome}>
            <SystemBrand dark={dark} />
          </button>
        ) : (
          <a className="brand" href="/">
            <SystemBrand dark={dark} />
          </a>
        )}
        {marker && <span className="system-header-marker">{marker}</span>}
      </div>
      <div className="system-header-actions">{children}</div>
    </header>
  );
}
