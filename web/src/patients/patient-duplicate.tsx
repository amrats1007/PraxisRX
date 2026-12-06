import { useEffect, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ApiError, list, type Row } from "../shared/api";
import { PatientSearchResult } from "./patient-search";
import { useApp } from "../shared/ui";
import { receptionCapabilities } from "../reception/reception-model";
import "./patient-duplicate.css";

export function usePatientDuplicateReview() {
  const { actor, receptionAccessPending } = useApp();
  const authority = JSON.stringify([
    actor?.id,
    actor?.permissions,
    receptionAccessPending,
  ]);
  const [review, setReview] = useState<{
    fingerprint: string;
    matches: Row[];
    authority: string;
  } | null>(null);
  useEffect(() => setReview(null), [authority]);
  const currentReview = review?.authority === authority ? review : null;
  return {
    review: currentReview,
    clear: () => setReview(null),
    submit: async <T,>(body: Row, send: (body: Row) => Promise<T>) => {
      const fingerprint = JSON.stringify(body);
      try {
        const result = await send(
          currentReview?.fingerprint === fingerprint
            ? { ...body, duplicateConfirmed: true }
            : body,
        );
        setReview(null);
        return result;
      } catch (error) {
        setReview(
          error instanceof ApiError && error.code === "possible_duplicate"
            ? { fingerprint, matches: list(error.details?.matches), authority }
            : null,
        );
        throw error;
      }
    },
  };
}

export function PatientDuplicateNotice({ matches }: { matches: Row[] }) {
  const { lang, actor, receptionAccessPending } = useApp();
  const canRead =
    receptionCapabilities(actor).registryRead && !receptionAccessPending;
  const [expanded, setExpanded] = useState(false);
  const messageId = useId();
  const recordsId = useId();
  const hasMatches = canRead && matches.length > 0;
  const open = hasMatches && expanded;
  const message =
    lang === "ar"
      ? "يوجد سجل محتمل التكرار."
      : "A possible duplicate record exists.";
  useEffect(() => setExpanded(false), [matches, canRead]);
  return (
    <div className="patient-duplicate-notice wide">
      {hasMatches ? (
        <>
          <button
            type="button"
            className="patient-duplicate-toggle"
            aria-labelledby={messageId}
            aria-expanded={open}
            aria-controls={recordsId}
            onClick={() => setExpanded((value) => !value)}
          >
            <span id={messageId} role="alert">
              {message}
            </span>
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          <div
            id={recordsId}
            className="patient-duplicate-disclosure"
            data-expanded={open}
            role="region"
            aria-labelledby={messageId}
            aria-hidden={!open}
            inert={!open}
          >
            <div className="patient-duplicate-clip">
              <ul className="patient-duplicate-records">
                {matches.map((patient) => (
                  <li className="patient-duplicate-record" key={patient.id}>
                    <PatientSearchResult patient={patient} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </>
      ) : (
        <p role="alert">{message}</p>
      )}
    </div>
  );
}
