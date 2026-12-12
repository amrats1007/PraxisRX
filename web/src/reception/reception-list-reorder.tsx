import { useOperationFeedback } from "../shared/operation-feedback";
import { useEffect, useId, useRef, useState } from "react";
import { GripVertical, LoaderCircle, RefreshCw } from "lucide-react";
import { ActionButton } from "../shared/action-button";
import { ApiError } from "../shared/api";
import { useApp } from "../shared/ui";
import {
  registrationPolicyBlock,
  useRegistrationPolicy,
} from "../registration/registration-policy-access";
import {
  commandAttempt,
  receptionCommandPermissions,
  type CommandAttempt,
  type ReceptionDraft,
} from "./reception-state";
import {
  isReceptionAttemptRunning,
  runReceptionAttempt,
} from "./reception-command";

type MoveRow = { id: string; name: string; version: number };
type Placement = "before" | "after";
type Selection = {
  sourceId: string;
  targetId: string | null;
  placement: Placement;
  index: number;
};
type Options = {
  kind: "queue" | "appointments" | "booking-order";
  day: string;
  scope: string;
  rows: MoveRow[];
  enabled: boolean;
  fetching: boolean;
  error?: string;
  snapshot: unknown;
  onReload: () => void;
};

function failureMessage(failure: unknown, ar: boolean, bookingOrder: boolean) {
  const messages: Record<string, [string, string]> = {
    conflict: [
      "تغيّرت القائمة. راجع القائمة الحالية ثم حاول مجددًا.",
      "The list changed. Review the current list and try again.",
    ],
    slot_unavailable: [
      "مدة أحد الموعدين بعد التبديل تتعارض مع حجز آخر.",
      "A swapped appointment duration conflicts with another booking.",
    ],
    clinic_closed: [
      "مدة الموعد بعد التبديل لا تقع بالكامل داخل ساعات عمل العيادة.",
      "The swapped appointment duration does not fit clinic working hours.",
    ],
    past_appointment: [
      "لا يمكن تبديل مواعيد مضت.",
      "Past appointment times cannot be swapped.",
    ],
    appointment_already_attended: [
      bookingOrder
        ? "تم إثبات حضور أحد الحجزين؛ لم يعد تعديل ترتيبه متاحًا."
        : "تم إثبات حضور أحد الحجزين؛ لم يعد تبديل موعده متاحًا.",
      "One booking has already arrived and can no longer be moved.",
    ],
    appointment_unavailable: [
      bookingOrder
        ? "أحد الحجزين لم يعد متاحًا لتعديل الترتيب."
        : "أحد الحجزين لم يعد متاحًا لتبديل الموعد.",
      bookingOrder
        ? "One booking is no longer available for reordering."
        : "One booking is no longer available for a time swap.",
    ],
    visit_operating_day_mismatch: [
      "تغيّر يوم العمل. راجع القائمة الحالية قبل إعادة الترتيب.",
      "The operating day changed. Review the current list before reordering.",
    ],
    appointment_day_mismatch: [
      bookingOrder
        ? "تغيّر يوم الحجز. راجع القائمة الحالية قبل إعادة الترتيب."
        : "تغيّر يوم الحجز. راجع القائمة الحالية قبل تبديل المواعيد.",
      bookingOrder
        ? "The booking day changed. Review the current list before reordering."
        : "The booking day changed. Review the current list before swapping times.",
    ],
    visit_not_waiting: [
      "أحد المريضين لم يعد في الانتظار. راجع القائمة الحالية.",
      "One patient is no longer waiting. Review the current list.",
    ],
  };
  return failure instanceof ApiError && messages[failure.code]
    ? messages[failure.code][ar ? 0 : 1]
    : (failure as Error).message;
}

export function useReceptionListReorder(options: Options) {
  const app = useApp(),
    ar = app.lang === "ar",
    queue = options.kind === "queue",
    bookingOrder = options.kind === "booking-order",
    positioned = queue || bookingOrder,
    stage = queue
      ? "visit.queue"
      : bookingOrder
        ? "appointment.reorder"
        : "appointment.swap",
    section = queue
      ? "queue"
      : bookingOrder
        ? "appointmentReorder"
        : "appointmentSwap",
    key = `list-reorder:${options.kind}`;
  // A rule switched off in Registration & Booking Rules disables the handle
  // and says why; the server still refuses the command on its own.
  const policyBlocked = registrationPolicyBlock(
    useRegistrationPolicy(),
    positioned ? "reorder" : "swap",
    ar,
  );
  const owner = useRef(app.actor?.id).current;
  const allowed =
    !!app.actor &&
    app.actor.id === owner &&
    !app.actor.mustChangePassword &&
    !app.receptionAccessPending &&
    receptionCommandPermissions(app.actor)[stage];
  const draft: ReceptionDraft | undefined = allowed
    ? app.receptionDrafts.current[key] ||
      (app.receptionDrafts.current[key] = {
        key,
        context: {},
        completedStages: [],
        versions: {},
        sections: {},
        attempts: {},
      } satisfies ReceptionDraft)
    : app.receptionDrafts.current[key];
  const attempt = draft?.attempts[stage],
    recovery = !!draft?.versions[`reviewRequired:${stage}`],
    uncertain = attempt?.status === "uncertain";
  const [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback(),
    [message, setMessage] = useState(""),
    [selection, setSelection] = useState<Selection | null>(null),
    [touchSelection, setTouchSelection] = useState(false),
    [, render] = useState(0);
  const [review, setReview] = useState<{
    snapshot: unknown;
    scope: string;
    access: number;
  } | null>(null);
  const instructions = useId();
  const mounted = useRef(true),
    busyNow = useRef(false),
    rows = useRef(new Map<string, HTMLTableRowElement>()),
    gesture = useRef<{
      sourceId: string;
      pointerId: number;
      x: number;
      y: number;
      moved: boolean;
      identity: string;
      button: HTMLButtonElement;
    } | null>(null),
    focusAfter = useRef<{ id: string; snapshot: unknown } | null>(null);
  const pending = busy || (!!attempt && isReceptionAttemptRunning(attempt));
  const anotherUnresolved = Object.values(app.receptionDrafts.current).some(
    (item) =>
      item.key.startsWith("list-reorder:") &&
      item.key !== key &&
      Object.values(item.attempts).some(
        (current) =>
          current.status === "uncertain" || isReceptionAttemptRunning(current),
      ),
  );
  const ready =
    allowed &&
    app.online &&
    options.enabled &&
    !options.fetching &&
    !options.error &&
    !pending &&
    !anotherUnresolved &&
    !uncertain &&
    !recovery &&
    !policyBlocked &&
    options.rows.length > 1;
  const identity = JSON.stringify([
    options.day,
    options.scope,
    app.accessRevision,
    options.rows.map((row) => [row.id, row.version]),
  ]);
  const live = useRef({ app, options, allowed, ready, draft, identity });
  live.current = { app, options, allowed, ready, draft, identity };
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  useEffect(() => {
    const update = () => render((value) => value + 1);
    window.addEventListener("praxisrx-list-reorder", update);
    return () => window.removeEventListener("praxisrx-list-reorder", update);
  }, []);
  const releasePointer = () => {
    const previous = gesture.current;
    gesture.current = null;
    if (previous?.button.hasPointerCapture(previous.pointerId))
      previous.button.releasePointerCapture(previous.pointerId);
  };
  const cancel = (announce = true) => {
    releasePointer();
    setSelection(null);
    setTouchSelection(false);
    if (announce) setMessage(ar ? "أُلغي النقل." : "Move cancelled.");
  };
  useEffect(() => {
    if (selection || gesture.current) cancel();
  }, [identity, ready]);
  useEffect(() => {
    if (!focusAfter.current || options.fetching || !options.snapshot) return;
    if (options.snapshot !== focusAfter.current.snapshot) {
      rows.current
        .get(focusAfter.current.id)
        ?.querySelector<HTMLButtonElement>(".reception-reorder-grip")
        ?.focus({ preventScroll: true });
      focusAfter.current = null;
    }
  }, [options.snapshot, options.fetching, busy]);
  useEffect(() => {
    if (!review) return;
    if (
      !allowed ||
      review.access !== app.accessRevision ||
      review.scope !== options.scope ||
      (options.error && !options.fetching)
    ) {
      setReview(null);
      return;
    }
    if (
      options.snapshot &&
      options.snapshot !== review.snapshot &&
      !options.fetching &&
      draft
    ) {
      delete draft.versions[`reviewRequired:${stage}`];
      setReview(null);
      setError("");
      setMessage(
        ar
          ? "تم تحديث القائمة؛ يمكنك النقل باستخدام بياناتها الحالية."
          : "The list has been refreshed. New moves will use the latest version.",
      );
      render((value) => value + 1);
    }
  }, [
    review,
    allowed,
    app.accessRevision,
    options.scope,
    options.snapshot,
    options.fetching,
    options.error,
  ]);
  const owns = (current: CommandAttempt) => {
    const now = live.current;
    return (
      mounted.current &&
      now.allowed &&
      now.app.actor?.id === owner &&
      !!now.draft &&
      now.app.receptionDrafts.current[key] === now.draft &&
      now.draft.attempts[stage] === current
    );
  };
  const execute = async (current: CommandAttempt) => {
    if (busyNow.current || !live.current.allowed || !live.current.app.online)
      return;
    busyNow.current = true;
    setBusy(true);
    setError("");
    window.dispatchEvent(new Event("praxisrx-list-reorder"));
    try {
      await runReceptionAttempt(current);
      if (!owns(current)) return;
      const now = live.current,
        sourceId = current.path.split("/")[3];
      focusAfter.current = { id: sourceId, snapshot: now.options.snapshot };
      delete now.draft!.attempts[stage];
      delete now.draft!.sections[section];
      now.options.onReload();
      now.app.changed();
      now.app.notify(
        queue
          ? ar
            ? "تم حفظ ترتيب الانتظار."
            : "Queue order saved."
          : bookingOrder
            ? ar
              ? "تم حفظ ترتيب قائمة الحجز."
              : "Booking list order saved."
            : ar
              ? "تم تبديل توقيتي الحجزين فقط."
              : "Only the two appointment times were swapped.",
      );
    } catch (failure) {
      if (!owns(current)) return;
      reportError(failureMessage(failure, ar, bookingOrder));
      if (current.status !== "uncertain") {
        delete live.current.draft!.attempts[stage];
        delete live.current.draft!.sections[section];
        live.current.options.onReload();
      }
    } finally {
      busyNow.current = false;
      if (mounted.current) {
        setBusy(false);
        render((value) => value + 1);
      }
      window.dispatchEvent(new Event("praxisrx-list-reorder"));
    }
  };
  const executeNow = useRef(execute);
  executeNow.current = execute;
  useEffect(() => {
    if (
      allowed &&
      attempt &&
      (attempt.status === "confirmed" || isReceptionAttemptRunning(attempt))
    )
      void executeNow.current(attempt);
  }, [allowed, attempt]);
  const commit = (move: Selection) => {
    const now = live.current;
    if (!now.ready || !now.draft || !move.targetId) return;
    const source = now.options.rows.find((row) => row.id === move.sourceId),
      target = now.options.rows.find((row) => row.id === move.targetId);
    if (!source || !target || source.id === target.id) return;
    const current = commandAttempt(
      undefined,
      queue
        ? `/staff/visits/${source.id}/queue/reorder`
        : bookingOrder
          ? `/staff/appointments/${source.id}/reorder`
          : `/staff/appointments/${source.id}/swap`,
      "POST",
      queue
        ? {
            version: source.version,
            operatingDay: now.options.day,
            anchorVisitId: target.id,
            anchorVersion: target.version,
            placement: move.placement,
            reason: "Drag and drop reorder",
          }
        : {
            version: source.version,
            targetAppointmentId: target.id,
            targetVersion: target.version,
            day: now.options.day,
            ...(bookingOrder ? { placement: move.placement } : {}),
            reason: bookingOrder
              ? "Drag and drop booking list reorder"
              : "Drag and drop appointment time swap",
          },
    );
    now.draft.attempts[stage] = current;
    now.draft.context = queue
      ? { visitId: source.id }
      : { appointmentId: source.id };
    now.draft.sections[section] = {
      sourceName: source.name,
      targetName: target.name,
    };
    setSelection(null);
    setMessage("");
    void execute(current);
  };
  const hit = (x: number, y: number, sourceId: string): Selection | null => {
    const current = live.current;
    const sourceIndex = current.options.rows.findIndex(
      (row) => row.id === sourceId,
    );
    if (sourceIndex < 0) return null;
    for (const [index, row] of current.options.rows.entries()) {
      if (row.id === sourceId) continue;
      const box = rows.current.get(row.id)?.getBoundingClientRect();
      if (
        box &&
        x >= box.left &&
        x <= box.right &&
        y >= box.top &&
        y <= box.bottom
      )
        return {
          sourceId,
          targetId: row.id,
          placement: positioned
            ? index < sourceIndex
              ? "before"
              : "after"
            : y < box.top + box.height / 2
              ? "before"
              : "after",
          index,
        };
    }
    return null;
  };
  const description = selection?.targetId
    ? (() => {
        const source = options.rows.find(
            (row) => row.id === selection.sourceId,
          )?.name,
          target = options.rows.find(
            (row) => row.id === selection.targetId,
          )?.name;
        return positioned
          ? ar
            ? `نقل ${source} ${selection.placement === "before" ? "قبل" : "بعد"} ${target}.`
            : `Move ${source} ${selection.placement} ${target}.`
          : ar
            ? `تبديل توقيت حجز ${source} مع ${target} فقط.`
            : `Swap only the appointment times for ${source} and ${target}.`;
      })()
    : selection
      ? ar
        ? "اختر صفًا آخر من القائمة نفسها؛ الأسهم للتنقل، إدخال للتنفيذ، وهروب للإلغاء."
        : "Choose another row in this list. Use arrows to target, Enter to apply, Escape to cancel."
      : message;
  return {
    rowProps: (id: string) => ({
      ref: (node: HTMLTableRowElement | null) => {
        if (node) rows.current.set(id, node);
        else rows.current.delete(id);
      },
      "data-reorder-source": selection?.sourceId === id ? "true" : undefined,
      "data-reorder-placement":
        selection?.targetId === id
          ? positioned
            ? selection.placement
            : "swap"
          : undefined,
    }),
    grip: (id: string) => {
      const row = options.rows.find((row) => row.id === id);
      if (!allowed || !row) return null;
      const label = queue
        ? ar
          ? `إعادة ترتيب ${row.name}`
          : `Reorder ${row.name}`
        : bookingOrder
          ? ar
            ? `إعادة ترتيب حجز ${row.name}`
            : `Reorder Booking for ${row.name}`
          : ar
            ? `تبديل موعد ${row.name}`
            : `Swap Appointment Time for ${row.name}`;
      return (
        <button
          type="button"
          className="reception-reorder-grip"
          aria-label={label}
          data-tooltip={policyBlocked || label}
          aria-description={policyBlocked || undefined}
          aria-describedby={instructions}
          aria-pressed={selection?.sourceId === id}
          disabled={!ready}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => {
            if (!live.current.ready || event.button !== 0 || !event.isPrimary)
              return;
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
            gesture.current = {
              sourceId: id,
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              moved: false,
              identity: live.current.identity,
              button: event.currentTarget,
            };
            setError("");
          }}
          onPointerMove={(event) => {
            const previous = gesture.current;
            if (
              !previous ||
              previous.pointerId !== event.pointerId ||
              previous.identity !== live.current.identity ||
              !live.current.ready
            )
              return;
            if (
              !previous.moved &&
              Math.hypot(
                event.clientX - previous.x,
                event.clientY - previous.y,
              ) < 6
            )
              return;
            previous.moved = true;
            setSelection(
              hit(event.clientX, event.clientY, id) || {
                sourceId: id,
                targetId: null,
                placement: "before",
                index: options.rows.findIndex((item) => item.id === id),
              },
            );
            const headerBottom =
              document
                .querySelector<HTMLElement>(".system-header")
                ?.getBoundingClientRect().bottom ?? 0;
            const navTop =
              document
                .querySelector<HTMLElement>(".touch-nav")
                ?.getBoundingClientRect().top ?? innerHeight;
            const topEdge = Math.max(40, headerBottom + 24);
            const bottomEdge = Math.min(innerHeight - 40, navTop - 24);
            if (event.clientY < topEdge) window.scrollBy(0, -16);
            else if (event.clientY > bottomEdge) window.scrollBy(0, 16);
          }}
          onPointerUp={(event) => {
            const previous = gesture.current;
            if (!previous || previous.pointerId !== event.pointerId) return;
            const target =
              previous.moved && previous.identity === live.current.identity
                ? hit(event.clientX, event.clientY, id)
                : null;
            releasePointer();
            if (target) {
              setTouchSelection(false);
              commit(target);
            } else if (
              !previous.moved &&
              event.pointerType === "touch" &&
              previous.identity === live.current.identity &&
              live.current.ready
            ) {
              if (selection?.sourceId === id) {
                cancel();
              } else {
                const index = live.current.options.rows.findIndex(
                  (row) => row.id === id,
                );
                if (index >= 0) {
                  setTouchSelection(true);
                  setSelection({
                    sourceId: id,
                    targetId: null,
                    placement: "before",
                    index,
                  });
                  setMessage(
                    ar
                      ? "تم تحديد العنصر للنقل؛ استخدم أزرار التحريك ثم تأكيد."
                      : "Row selected to move; use Move Up or Move Down, then Confirm.",
                  );
                }
              }
            } else {
              cancel(previous.moved);
            }
          }}
          onPointerCancel={() => cancel()}
          onLostPointerCapture={() => {
            if (gesture.current) cancel();
          }}
          onKeyDown={(event) => {
            if (!live.current.ready) return;
            if (event.key === "Escape" && selection) {
              event.preventDefault();
              event.stopPropagation();
              cancel();
            } else if (event.key === " " || event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              setError("");
              if (selection?.sourceId === id) {
                if (selection.targetId) commit(selection);
                else cancel();
              } else
                setSelection({
                  sourceId: id,
                  targetId: null,
                  placement: "before",
                  index: options.rows.findIndex((item) => item.id === id),
                });
            } else if (
              selection?.sourceId === id &&
              ["ArrowUp", "ArrowDown"].includes(event.key)
            ) {
              event.preventDefault();
              event.stopPropagation();
              const sourceIndex = options.rows.findIndex(
                  (item) => item.id === id,
                ),
                index = Math.max(
                  0,
                  Math.min(
                    options.rows.length - 1,
                    selection.index + (event.key === "ArrowDown" ? 1 : -1),
                  ),
                ),
                target = options.rows[index];
              setSelection({
                sourceId: id,
                targetId: target.id === id ? null : target.id,
                placement: index < sourceIndex ? "before" : "after",
                index,
              });
              rows.current.get(target.id)?.scrollIntoView({ block: "nearest" });
            }
          }}
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
      );
    },
    feedback:
      options.rows.length ||
      pending ||
      uncertain ||
      recovery ||
      message ||
      error ? (
        <>
          <p id={instructions} className="reception-reorder-instructions">
            {bookingOrder
              ? ar
                ? "اسحب من المقبض لتعديل دور المريض في قائمة الحجز لنفس اليوم. بالكيبورد: مسافة أو إدخال للاختيار، سهم لأعلى أو لأسفل لتحديد الصف، إدخال للتنفيذ، وهروب للإلغاء."
                : "Drag the grip to change the booking position within the same day. Keyboard: Space or Enter to pick up, Up or Down to target, Enter to apply, Escape to cancel."
              : ar
                ? "اسحب من المقبض داخل القائمة. بالكيبورد: مسافة أو إدخال للاختيار، سهم لأعلى أو لأسفل لتحديد الصف، إدخال للتنفيذ، وهروب للإلغاء."
                : "Drag the grip within this list. Keyboard: Space or Enter to pick up, Up or Down to target, Enter to apply, Escape to cancel."}
          </p>
          {allowed && (
            <div
              className="reception-reorder-feedback"
              data-reorder-kind={options.kind}
            >
              <p
                className={
                  uncertain || recovery
                    ? undefined
                    : "reception-reorder-announcement"
                }
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {pending ? (
                  <>
                    <LoaderCircle
                      size={14}
                      className="spin"
                      aria-hidden="true"
                    />{" "}
                    {ar ? "جارٍ حفظ النقل…" : "Saving move…"}
                  </>
                ) : uncertain ? (
                  ar ? (
                    "نتيجة النقل غير مؤكدة. إعادة المحاولة تستخدم نفس الطلب."
                  ) : (
                    "The move outcome is unconfirmed. Retry uses the same request."
                  )
                ) : recovery ? (
                  ar ? (
                    "راجع القائمة الحالية بعد تغيّر الصلاحيات قبل إجراء نقل جديد."
                  ) : (
                    "Review the current list after the access change before making a new move."
                  )
                ) : (
                  description
                )}
              </p>
              {inlineError && <p role="alert">{inlineError}</p>}
              {touchSelection && selection && ready && (
                <div
                  className="reception-reorder-controls"
                  role="group"
                  aria-label={ar ? "تحريك الصف المحدد" : "Move selected row"}
                >
                  {(() => {
                    const sourceIndex = options.rows.findIndex(
                      (row) => row.id === selection.sourceId,
                    );
                    const stepTouch = (delta: -1 | 1) => {
                      const nextIndex = selection.index + delta;
                      if (nextIndex < 0 || nextIndex >= options.rows.length)
                        return;
                      const targetRow = options.rows[nextIndex];
                      if (!targetRow) return;
                      if (nextIndex === sourceIndex) {
                        setSelection({
                          sourceId: selection.sourceId,
                          targetId: null,
                          placement: "before",
                          index: nextIndex,
                        });
                        return;
                      }
                      setSelection({
                        sourceId: selection.sourceId,
                        targetId: targetRow.id,
                        placement: nextIndex < sourceIndex ? "before" : "after",
                        index: nextIndex,
                      });
                    };
                    return (
                      <>
                        <button
                          type="button"
                          disabled={selection.index <= 0}
                          onClick={() => stepTouch(-1)}
                        >
                          {ar ? "تحريك لأعلى" : "Move Up"}
                        </button>
                        <button
                          type="button"
                          disabled={selection.index >= options.rows.length - 1}
                          onClick={() => stepTouch(1)}
                        >
                          {ar ? "تحريك لأسفل" : "Move Down"}
                        </button>
                        <ActionButton
                          action="confirm"
                          className="primary"
                          disabled={!selection.targetId}
                          onClick={() => {
                            setTouchSelection(false);
                            commit(selection);
                          }}
                        >
                          {ar ? "تأكيد النقل" : "Confirm Move"}
                        </ActionButton>
                        <ActionButton action="cancel" onClick={() => cancel()}>
                          {ar ? "إلغاء" : "Cancel"}
                        </ActionButton>
                      </>
                    );
                  })()}
                </div>
              )}
              {uncertain && (
                <button
                  type="button"
                  disabled={pending || !app.online || options.fetching}
                  onClick={() => attempt && void execute(attempt)}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  {ar ? "إعادة نفس طلب النقل" : "Retry Same Move"}
                </button>
              )}
              {recovery && (
                <button
                  type="button"
                  disabled={!app.online || options.fetching || !!review}
                  onClick={() => {
                    setReview({
                      snapshot: options.snapshot,
                      scope: options.scope,
                      access: app.accessRevision,
                    });
                    options.onReload();
                  }}
                >
                  {ar ? "مراجعة القائمة الحالية" : "Review Current List"}
                </button>
              )}
            </div>
          )}
        </>
      ) : null,
  };
}
