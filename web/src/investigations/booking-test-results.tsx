import { FlaskConical, Plus, Trash2, Upload, UsersRound } from "lucide-react";
import { useState } from "react";
import { api } from "../shared/api";
import { fileDate } from "../patients/patient-file-date";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { NumericDateInput } from "../shared/numeric-date-input";
import { RequiredMark } from "../shared/required-mark";
import {
  investigationCategories,
  investigationCategoryLabel,
} from "./investigation-categories";
import type { BookingTestResult } from "../reception/reception-model";
import Modal from "../shared/modal";
import { ResultAttachment } from "./result-attachment";
import "./booking-test-results.css";

/** The server accepts up to this many reported results per request. */
export const maxBookingTestResults = 20;
const maxFilesPerResult = 10;
const maxFileBytes = 25 * 1024 * 1024;
const fileTypes = "application/pdf,image/jpeg,image/png,image/webp";

/** One result as the guardian is entering it, files not yet uploaded. */
export type BookingTestResultDraft = {
  key: string;
  name: string;
  category: string;
  testDate: string;
  source: string;
  provider: string;
  result: string;
  files: File[];
  attachments?: BookingTestResult["attachments"];
};

export const emptyBookingTestResult = (): BookingTestResultDraft => ({
  key: crypto.randomUUID(),
  name: "",
  category: "laboratory",
  testDate: "",
  source: "",
  provider: "",
  result: "",
  files: [],
});

const fileSizeMessage = (ar: boolean) =>
  ar
    ? "اختر ملفات غير فارغة لا يتجاوز حجم كل منها 25 ميجابايت."
    : "Choose non-empty files no larger than 25 MB each.";
const badFiles = (files: File[]) =>
  files.length > maxFilesPerResult ||
  files.some((file) => !file.size || file.size > maxFileBytes);

/** A result counts once anything is typed or attached. */
const started = (entry: BookingTestResultDraft) =>
  !!(
    entry.name.trim() ||
    entry.result.trim() ||
    entry.source.trim() ||
    entry.provider.trim() ||
    entry.testDate ||
    entry.files.length ||
    entry.attachments?.length
  );

/**
 * As in reception capture, a started result needs a test name and either a
 * written result or at least one attachment; files must fit the size limit.
 */
export const bookingTestResultsIncomplete = (
  entries: BookingTestResultDraft[],
) =>
  entries.some(
    (entry) =>
      started(entry) &&
      (!entry.name.trim() ||
        (!entry.result.trim() &&
          !entry.files.length &&
          !entry.attachments?.length) ||
        entry.files.length + (entry.attachments?.length ?? 0) >
          maxFilesPerResult ||
        badFiles(entry.files)),
  );

export const bookingTestResultsFutureDate = (
  entries: BookingTestResultDraft[],
  today: string,
) => entries.some((entry) => !!entry.testDate && entry.testDate > today);

type StagedFile = { patientId: string; key: string; id?: string };

/**
 * Uploads each attached file once, then returns the results to send with the
 * request. A retry reuses the same upload receipt for the same File, so a
 * file is never stored twice. Rows left completely empty are dropped.
 */
export async function bookingTestResultsPayload(
  patientId: string,
  entries: BookingTestResultDraft[],
  staged: Map<File, StagedFile>,
) {
  const out = [];
  for (const entry of entries.filter(started)) {
    const attachmentIds = (entry.attachments ?? []).map((file) => file.id);
    for (const file of entry.files) {
      let attempt = staged.get(file);
      if (!attempt || attempt.patientId !== patientId) {
        attempt = { patientId, key: crypto.randomUUID() };
        staged.set(file, attempt);
      }
      if (!attempt.id) {
        const body = new FormData();
        body.append("patientId", patientId);
        body.append("file", file);
        const uploaded = await api<{ id: string }>(
          "/guardian/booking-requests/files",
          "POST",
          body,
          { "Idempotency-Key": attempt.key },
        );
        attempt.id = uploaded.id;
      }
      attachmentIds.push(attempt.id);
    }
    out.push({
      name: entry.name.trim(),
      category: entry.category,
      testDate: entry.testDate,
      source: entry.source.trim(),
      provider: entry.provider.trim(),
      result: entry.result.trim(),
      attachmentIds,
    });
  }
  return out;
}

/**
 * Lets a guardian report results of tests done outside the clinic with a
 * booking request, with the same fields reception uses to record an external
 * result. The clinic reads them when it reviews the request.
 */
export function BookingTestResultsEditor({
  value,
  categories,
  onChange,
  lang,
  today,
}: {
  value: BookingTestResultDraft[];
  categories?: string[];
  onChange: (next: BookingTestResultDraft[]) => void;
  lang: string;
  today: string;
}) {
  const ar = lang === "ar";
  const update = (key: string, patch: Partial<BookingTestResultDraft>) =>
    onChange(
      value.map((entry) =>
        entry.key === key ? { ...entry, ...patch } : entry,
      ),
    );
  const labels = {
    name: ar ? "اسم الفحص" : "Test Name",
    category: ar ? "الفئة" : "Category",
    date: ar ? "تاريخ الفحص" : "Test Date",
    source: ar ? "مصدر النتيجة" : "Result Source",
    provider: ar ? "جهة الفحص" : "Provider",
    result: ar ? "النتيجة" : "Result",
    files: ar ? "مرفقات" : "Attachments",
  };
  return (
    <fieldset className="booking-test-results-editor wide">
      <legend>
        <FlaskConical size={16} aria-hidden="true" />
        {ar ? "نتائج فحوصات خارجية" : "External Test Results"}
      </legend>
      <p className="booking-test-results-hint">
        {ar
          ? "اختياري: سجّل نتائج تحاليل أو أشعة أُجريت خارج العيادة ليطّلع عليها الطبيب قبل الزيارة. أدخل النتيجة أو ارفع تقريرها."
          : "Optional: record results of lab tests or imaging done outside the clinic so the doctor can see them before the visit. Enter the result or upload its report."}
      </p>
      {value.map((entry) => {
        const active = started(entry);
        const future = !!entry.testDate && entry.testDate > today;
        const needsContent =
          active &&
          !entry.result.trim() &&
          !entry.files.length &&
          !entry.attachments?.length;
        return (
          <div
            className="booking-test-result-entry"
            key={entry.key}
            role="group"
            aria-label={entry.name || (ar ? "بيانات الفحص" : "Test Details")}
          >
            <div className="booking-test-result-entry-header">
              <button
                type="button"
                className="booking-test-result-remove"
                onClick={() =>
                  onChange(value.filter((item) => item.key !== entry.key))
                }
              >
                <Trash2 size={15} aria-hidden="true" />
                {ar ? "حذف الفحص" : "Remove Test"}
              </button>
            </div>
            <div className="booking-test-result-fields">
              <label className="field">
                <span>
                  {labels.name}
                  <RequiredMark />
                </span>
                <input
                  aria-label={labels.name}
                  aria-required="true"
                  aria-invalid={(active && !entry.name.trim()) || undefined}
                  dir="auto"
                  maxLength={200}
                  placeholder={fieldPlaceholder(labels.name, "text")}
                  value={entry.name}
                  onChange={(e) => update(entry.key, { name: e.target.value })}
                />
              </label>
              <label className="field">
                <span>
                  {labels.category}
                  <RequiredMark />
                </span>
                <select
                  aria-label={labels.category}
                  aria-required="true"
                  value={entry.category}
                  onChange={(e) =>
                    update(entry.key, { category: e.target.value })
                  }
                >
                  {investigationCategories(
                    { investigationCategories: categories },
                    entry.category,
                  ).map((category) => (
                    <option key={category} value={category}>
                      {investigationCategoryLabel(category, ar)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{labels.date}</span>
                <NumericDateInput
                  aria-label={labels.date}
                  max={today}
                  value={entry.testDate}
                  validationMessage={
                    future
                      ? ar
                        ? "تاريخ الفحص لا يمكن أن يكون بعد اليوم"
                        : "The test date cannot be later than today"
                      : ""
                  }
                  onValue={(testDate) => update(entry.key, { testDate })}
                />
              </label>
              <label className="field">
                <span>{labels.source}</span>
                <input
                  aria-label={labels.source}
                  dir="auto"
                  maxLength={200}
                  placeholder={fieldPlaceholder(labels.source, "text")}
                  value={entry.source}
                  onChange={(e) =>
                    update(entry.key, { source: e.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>{labels.provider}</span>
                <input
                  aria-label={labels.provider}
                  dir="auto"
                  maxLength={200}
                  placeholder={fieldPlaceholder(labels.provider, "text")}
                  value={entry.provider}
                  onChange={(e) =>
                    update(entry.key, { provider: e.target.value })
                  }
                />
              </label>
              <label className="field wide">
                <span>{labels.result}</span>
                <textarea
                  aria-label={labels.result}
                  aria-invalid={needsContent || undefined}
                  dir="auto"
                  rows={3}
                  maxLength={4000}
                  placeholder={fieldPlaceholder(labels.result, "textarea")}
                  value={entry.result}
                  onChange={(e) =>
                    update(entry.key, { result: e.target.value })
                  }
                />
              </label>
              <div className="booking-test-result-attachment wide">
                <label className="field">
                  <span>
                    <Upload size={17} aria-hidden="true" /> {labels.files}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept={fileTypes}
                    aria-label={labels.files}
                    onChange={(event) => {
                      const selected = Array.from(
                        event.currentTarget.files || [],
                      );
                      event.currentTarget.setCustomValidity(
                        badFiles(selected) ? fileSizeMessage(ar) : "",
                      );
                      update(entry.key, { files: selected });
                    }}
                  />
                </label>
                <small>
                  {ar
                    ? "ملفات PDF أو صور، بحد أقصى 25 ميجابايت لكل ملف. يمكنك اختيار أكثر من مرفق."
                    : "PDF files or images, up to 25 MB each. You can select multiple attachments."}
                </small>
                {!!entry.attachments?.length && (
                  <ul className="booking-test-result-files">
                    {entry.attachments.map((file) => (
                      <li key={file.id}>
                        <button
                          type="button"
                          aria-label={`${ar ? "حذف المرفق" : "Remove Attachment"} ${file.name}`}
                          onClick={() =>
                            update(entry.key, {
                              attachments: entry.attachments?.filter(
                                (item) => item.id !== file.id,
                              ),
                            })
                          }
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <bdi>{file.name}</bdi>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {(badFiles(entry.files) ||
                  entry.files.length + (entry.attachments?.length ?? 0) >
                    maxFilesPerResult) && (
                  <small className="booking-test-result-error" role="alert">
                    {fileSizeMessage(ar)}
                  </small>
                )}
              </div>
              {needsContent && (
                <p className="booking-test-result-error wide" role="status">
                  {ar
                    ? "أدخل نتيجة الفحص أو ارفع مرفقًا واحدًا على الأقل."
                    : "Enter the test result or upload at least one attachment."}
                </p>
              )}
            </div>
          </div>
        );
      })}
      {value.length < maxBookingTestResults && (
        <button
          type="button"
          className="booking-test-result-add"
          onClick={() => onChange([...value, emptyBookingTestResult()])}
        >
          <Plus size={16} aria-hidden="true" />
          {ar ? "إضافة نتيجة فحص" : "Add Test Result"}
        </button>
      )}
    </fieldset>
  );
}

function bookingTestResultFields(entry: BookingTestResult, lang: string) {
  const ar = lang === "ar";
  return [
    {
      label: ar ? "الفئة" : "Category",
      value: entry.category && investigationCategoryLabel(entry.category, ar),
    },
    {
      label: ar ? "تاريخ الفحص" : "Test Date",
      value: entry.testDate && fileDate(entry.testDate, lang),
    },
    { label: ar ? "مصدر النتيجة" : "Result Source", value: entry.source },
    { label: ar ? "جهة الفحص" : "Provider", value: entry.provider },
  ].filter((field) => !!field.value);
}

function BookingTestResultMeta({
  name,
  fields,
}: {
  name: string;
  fields: ReturnType<typeof bookingTestResultFields>;
}) {
  return (
    <div className="booking-test-result-meta">
      <div>
        <strong>
          <bdi>{name}</bdi>
        </strong>
        {fields.map((field) => (
          <small key={field.label}>
            <span className="booking-test-result-meta-label">
              {field.label}:
            </span>{" "}
            <bdi>{field.value}</bdi>
          </small>
        ))}
      </div>
    </div>
  );
}

function BookingTestResultDetails({
  entry,
  ar,
  portal,
}: {
  entry: BookingTestResult;
  ar: boolean;
  portal: "guardian" | "staff";
}) {
  return (
    <div className="booking-test-result-dialog-layout">
      {entry.result && (
        <section>
          <h3>{ar ? "النتيجة" : "Result"}</h3>
          <p dir="auto">{entry.result}</p>
        </section>
      )}
      {!!entry.attachments?.length && (
        <section>
          <h3>{ar ? "المرفقات" : "Attachments"}</h3>
          <ul>
            {entry.attachments.map((file) => (
              <li key={file.id}>
                <ResultAttachment
                  path={`/${portal}/booking-requests/files/${encodeURIComponent(file.id)}`}
                  label={file.name}
                  filename={file.name}
                  iconOnly
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function BookingTestResultsList({
  results,
  lang,
  portal,
  className = "",
  expanded = false,
  bare = false,
}: {
  results?: BookingTestResult[];
  lang: string;
  portal: "guardian" | "staff";
  className?: string;
  /** Guardians see full result cards instead of summary rows. */
  expanded?: boolean;
  /** Inside a window whose title already names them: no heading. */
  bare?: boolean;
}) {
  const [shownResult, setShownResult] = useState<BookingTestResult | null>(
    null,
  );
  if (!results?.length) return null;
  const ar = lang === "ar";
  const guardian = portal === "guardian" && !expanded;
  // The guardian's own booking lists keep their original heading.
  const title = guardian
    ? ar
      ? "نتائج فحوصات خارجية"
      : "External Test Results"
    : ar
      ? "النتائج المسجلة بواسطة ولي الأمر"
      : "Results Recorded by the Guardian";
  const body = (
    <>
      <ul>
        {results.map((entry, index) => {
          const fields = bookingTestResultFields(entry, lang);
          if (guardian) {
            const summary = fields
              .map((field) => `${field.label}: ${field.value}`)
              .join(" · ");
            return (
              <li className="booking-test-result-summary" key={index}>
                <span
                  className="booking-test-result-summary-text"
                  title={[entry.name, summary].filter(Boolean).join(" · ")}
                >
                  <strong>
                    <bdi>{entry.name}</bdi>
                  </strong>
                  {summary && (
                    <small>
                      {fields.map((field) => (
                        <span key={field.label}>
                          {" · "}
                          <span className="booking-test-result-meta-label">
                            {field.label}:
                          </span>{" "}
                          <bdi>{field.value}</bdi>
                        </span>
                      ))}
                    </small>
                  )}
                </span>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setShownResult(entry)}
                >
                  {ar ? "النتيجة" : "Result"}
                </button>
              </li>
            );
          }
          // Each result starts closed and opens on its own.
          return (
            <li key={index} className="booking-test-result-item">
              <details>
                <summary>
                  <BookingTestResultMeta name={entry.name} fields={fields} />
                </summary>
                <BookingTestResultDetails
                  entry={entry}
                  ar={ar}
                  portal={portal}
                />
              </details>
            </li>
          );
        })}
      </ul>
      {shownResult && (
        <Modal
          title={ar ? "نتيجة الفحص" : "Test Result"}
          subtitle={
            ar
              ? "تفاصيل النتيجة والمرفقات المسجلة"
              : "Recorded result details and attachments"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setShownResult(null)}
          className="booking-test-result-dialog"
        >
          <BookingTestResultMeta
            name={shownResult.name}
            fields={bookingTestResultFields(shownResult, lang)}
          />
          <BookingTestResultDetails
            entry={shownResult}
            ar={ar}
            portal={portal}
          />
        </Modal>
      )}
    </>
  );
  if (bare)
    return (
      <section
        className={("booking-test-results " + className).trim()}
        aria-label={title}
      >
        {body}
      </section>
    );
  return (
    <section
      className={("booking-test-results " + className).trim()}
      data-guardian-recorded-results="true"
      aria-label={title}
    >
      <h3>
        <FlaskConical size={15} aria-hidden="true" />
        {title}
        {!guardian && (
          <span className="booking-test-results-count">{results.length}</span>
        )}
      </h3>
      {body}
    </section>
  );
}

/** Heads the external results the clinic team captured itself. */
export function TeamRecordedResultsHeading({
  lang,
  count,
}: {
  lang: string;
  count: number;
}) {
  return (
    <h4 className="team-recorded-results-heading">
      <UsersRound size={15} aria-hidden="true" />
      {lang === "ar"
        ? "النتائج المسجلة بواسطة الفريق"
        : "Results Recorded by the Team"}
      <span className="booking-test-results-count">{count}</span>
    </h4>
  );
}
