import { Download, FlaskConical, Paperclip, Plus, Trash2, Upload } from "lucide-react";
import { api, download } from "./api";
import { fileDate } from "./patient-file-date";
import { fieldPlaceholder } from "./field-placeholder";
import { NumericDateInput } from "./numeric-date-input";
import { RequiredMark } from "./required-mark";
import { investigationCategoryLabel } from "./investigation-categories";
import type { BookingTestResult } from "./reception-model";
import "./booking-test-results.css";

/** The server accepts up to this many reported results per request. */
export const maxBookingTestResults = 20;
const maxFilesPerResult = 10;
const maxFileBytes = 25 * 1024 * 1024;
const fileTypes = "application/pdf,image/jpeg,image/png,image/webp";
/** Guardians choose among the built-in categories reception also offers. */
const categories = ["laboratory", "imaging", "other"] as const;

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
    entry.files.length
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
        (!entry.result.trim() && !entry.files.length) ||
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
    const attachmentIds: string[] = [];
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
  onChange,
  lang,
  today,
}: {
  value: BookingTestResultDraft[];
  onChange: (next: BookingTestResultDraft[]) => void;
  lang: string;
  today: string;
}) {
  const ar = lang === "ar";
  const update = (key: string, patch: Partial<BookingTestResultDraft>) =>
    onChange(
      value.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)),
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
      {value.map((entry, index) => {
        const number = index + 1;
        const active = started(entry);
        const future = !!entry.testDate && entry.testDate > today;
        const needsContent =
          active && !entry.result.trim() && !entry.files.length;
        return (
          <div
            className="booking-test-result-entry"
            key={entry.key}
            role="group"
            aria-label={(ar ? "الفحص " : "Test ") + number}
          >
            <div className="booking-test-result-entry-header">
              <strong>
                {ar ? "الفحص " : "Test "}
                <bdi>{number}</bdi>
              </strong>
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
                  {categories.map((category) => (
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
                {badFiles(entry.files) && (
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

/** Shows the external results a guardian reported with a booking request. */
export function BookingTestResultsList({
  results,
  lang,
  portal,
  className = "",
}: {
  results?: BookingTestResult[];
  lang: string;
  portal: "guardian" | "staff";
  className?: string;
}) {
  if (!results?.length) return null;
  const ar = lang === "ar";
  return (
    <section
      className={("booking-test-results " + className).trim()}
      aria-label={ar ? "نتائج فحوصات خارجية" : "External Test Results"}
    >
      <h3>
        <FlaskConical size={15} aria-hidden="true" />
        {ar ? "نتائج فحوصات خارجية" : "External Test Results"}
        <small>{ar ? "كما أبلغ بها ولي الأمر" : "As reported by the guardian"}</small>
      </h3>
      <ul>
        {results.map((entry, index) => {
          const details = [
            entry.category && investigationCategoryLabel(entry.category, ar),
            entry.testDate && fileDate(entry.testDate, lang),
            entry.provider,
          ].filter(Boolean);
          return (
            <li key={index}>
              <div className="booking-test-result-title">
                <strong>
                  <bdi>{entry.name}</bdi>
                </strong>
                {!!details.length && (
                  <small>
                    {details.map((detail, i) => (
                      <span key={i}>
                        {i > 0 && " · "}
                        <bdi>{detail}</bdi>
                      </span>
                    ))}
                  </small>
                )}
              </div>
              {entry.source && (
                <small className="booking-test-result-source">
                  {ar ? "مصدر النتيجة: " : "Result Source: "}
                  <bdi>{entry.source}</bdi>
                </small>
              )}
              {entry.result && (
                <p>
                  <bdi>{entry.result}</bdi>
                </p>
              )}
              {!!entry.attachments?.length && (
                <ul className="booking-test-result-files">
                  {entry.attachments.map((file) => (
                    <li key={file.id}>
                      <button
                        type="button"
                        onClick={() =>
                          void download(
                            `/${portal}/booking-requests/files/${encodeURIComponent(file.id)}`,
                            file.name,
                          )
                        }
                      >
                        <Paperclip size={14} aria-hidden="true" />
                        <bdi>{file.name}</bdi>
                        <Download size={14} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
