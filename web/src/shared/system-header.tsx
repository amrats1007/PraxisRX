import { useLayoutEffect, useRef, type ReactNode } from "react";
import { SystemBrand } from "./system-brand";
import { ClinicHeaderBrand } from "../clinic-settings/clinic-header-brand";
import type { Row } from "./api";
import type { Lang } from "./i18n";
import { useLineSeparators } from "./line-separators";

export function SystemHeader({
  dark,
  surface,
  reception = false,
  doctor = false,
  clinic,
  lang = "ar",
  homeLabel,
  onHome,
  marker,
  application,
  workspaceSwitch,
  center,
  menu,
  children,
}: {
  dark: boolean;
  surface: "public" | "work" | "guardian" | "admin";
  reception?: boolean;
  doctor?: boolean;
  clinic?: Row;
  lang?: Lang;
  homeLabel?: string;
  onHome?: () => void;
  marker?: ReactNode;
  application?: ReactNode;
  workspaceSwitch?: ReactNode;
  center?: ReactNode;
  menu?: ReactNode;
  children: ReactNode;
}) {
  const header = useRef<HTMLElement>(null);
  const clinicIdentity = surface !== "public" && clinic;
  const brand = clinicIdentity ? (
    <ClinicHeaderBrand clinic={clinicIdentity} lang={lang} />
  ) : (
    <SystemBrand dark={dark} />
  );
  useLineSeparators(header, lang);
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
      data-has-center={center ? "true" : undefined}
      data-reception={reception || undefined}
      data-doctor={doctor || undefined}
    >
      <div className="system-header-identity">
        {menu}
        {clinicIdentity ? (
          <div className="brand">{brand}</div>
        ) : onHome ? (
          <button
            type="button"
            className="brand"
            aria-label={homeLabel}
            onClick={onHome}
          >
            {brand}
          </button>
        ) : (
          <a className="brand" href="/">
            {brand}
          </a>
        )}
        {(marker || workspaceSwitch) && (
          <div className="system-header-workspace">
            {marker &&
              (onHome ? (
                <button
                  type="button"
                  className="system-header-marker system-header-workspace-home"
                  data-line-separator=""
                  onClick={onHome}
                >
                  {marker}
                </button>
              ) : (
                <span className="system-header-marker" data-line-separator="">
                  {marker}
                </span>
              ))}
            {application && (
              <span
                className="system-header-application"
                data-line-separator=""
              >
                {application}
              </span>
            )}
            {workspaceSwitch}
          </div>
        )}
      </div>
      {center && <div className="system-header-center">{center}</div>}
      <div className="system-header-actions">{children}</div>
    </header>
  );
}
