import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { createPortal } from "react-dom";
import "./reception-table-scroll.css";

export function ReceptionTableScroll({
  children,
  lang,
  label,
  navigationTarget,
}: {
  children: ReactNode;
  lang: string;
  label: string;
  navigationTarget?: HTMLElement | null;
}) {
  const id = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const ar = lang === "ar";
  const measure = () => {
    const node = viewport.current;
    const table = node?.querySelector("table");
    if (!node || !table) return;
    const bounds = node.getBoundingClientRect();
    const content = table.getBoundingClientRect();
    const left = content.left < bounds.left - 1;
    const right = content.right > bounds.right + 1;
    setEdges((old) =>
      old.left === left && old.right === right ? old : { left, right },
    );
  };
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [children]);
  const move = (direction: number) => {
    const node = viewport.current;
    if (!node) return;
    node.scrollBy({
      left: direction * Math.max(200, node.clientWidth * 0.75),
      behavior: "instant",
    });
    measure();
  };
  const overflow = edges.left || edges.right;
  const navigation = (
    <div
      className="reception-table-navigation"
      data-placement={navigationTarget === undefined ? "footer" : "header"}
      role="group"
      aria-label={ar ? "تمرير أعمدة الجدول" : "Scroll Table Columns"}
    >
      <button
        type="button"
        aria-controls={id}
        disabled={!edges.left}
        aria-label={ar ? "عرض الأعمدة جهة اليسار" : "Show Columns to the Left"}
        onClick={() => move(-1)}
      >
        <ChevronLeft size={16} aria-hidden="true" />
        <span>{ar ? "يسار" : "Left"}</span>
      </button>
      <span dir="auto">{ar ? "بقية أعمدة الجدول" : "More Table Columns"}</span>
      <button
        type="button"
        aria-controls={id}
        disabled={!edges.right}
        aria-label={ar ? "عرض الأعمدة جهة اليمين" : "Show Columns to the Right"}
        onClick={() => move(1)}
      >
        <span>{ar ? "يمين" : "Right"}</span>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
  return (
    <>
      <div
        className="reception-table-scroll"
        ref={viewport}
        id={id}
        role={overflow ? "region" : undefined}
        aria-label={overflow ? label : undefined}
        tabIndex={overflow ? 0 : undefined}
        onScroll={measure}
      >
        {children}
      </div>
      {overflow &&
        (navigationTarget === undefined
          ? navigation
          : navigationTarget && createPortal(navigation, navigationTarget))}
    </>
  );
}
