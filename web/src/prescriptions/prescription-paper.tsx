import { useEffect, useRef, useState } from "react";
import { previewBlob, parse, type Row } from "../shared/api";
import { withDataLoading } from "../shared/data-loading";
import { useApp } from "../shared/ui";
import {
  medicineName,
  medicineDoseText,
  prescriptionDisplayLayout,
} from "./prescription-labels";
import "./prescription.css";

export function prescriptionText(
  medicines: Row[],
  language: string,
  style: Row = {},
) {
  return medicines
    .map((m) =>
      [
        medicineName(m, style.medicineLanguage || language),
        medicineDoseText(m, style.doseLanguage || language, " — "),
      ]
        .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
        .join(" — "),
    )
    .join("\n");
}
export function PrescriptionPaper({
  layout,
  image,
  pageNumber,
  onLoad,
  onError,
}: {
  layout: Row;
  image: string;
  pageNumber?: number;
  onLoad?: () => void;
  onError?: () => void;
}) {
  const { lang } = useApp();
  const reference =
    layout.preprinted && layout.referenceAssetId ? layout.referenceAssetId : "";
  const [loaded, setLoaded] = useState("");
  const [overlay, setOverlay] = useState("");
  useEffect(() => {
    if (image && overlay === image && (!reference || loaded === reference))
      onLoad?.();
  }, [image, overlay, reference, loaded, onLoad]);
  return (
    <div
      className="prescription-paper"
      data-page={pageNumber}
      style={{ aspectRatio: `${layout.widthMm}/${layout.heightMm}` }}
    >
      {reference && (
        <img
          src={`/api/v1/staff/print-paper-assets/${reference}`}
          alt={
            lang === "ar"
              ? "ورق روشتة الطبيب — مرجع المعاينة"
              : "Physician paper — preview reference"
          }
          onLoad={() => setLoaded(reference)}
          onError={onError}
        />
      )}
      {image && (
        <img
          className="prescription-overlay"
          src={image}
          alt={
            lang === "ar"
              ? "معاينة الأدوية والجرعات"
              : "Medicine and dose preview"
          }
          onLoad={() => setOverlay(image)}
          onError={onError}
        />
      )}
    </div>
  );
}

function prescriptionSheets(source: string, layout: Row): string[] | null {
  const document = new DOMParser().parseFromString(source, "image/svg+xml");
  const root = document.documentElement;
  if (
    root.localName !== "svg" ||
    document.getElementsByTagName("parsererror").length
  )
    throw new Error("Invalid prescription preview");
  if (!root.hasAttribute("data-page-count")) return null;
  const count = Number(root.getAttribute("data-page-count"));
  if (!Number.isInteger(count) || count < 1 || count > 100)
    throw new Error("Invalid prescription page count");
  const sheets = Array.from(root.children).filter(
    (child) => child.localName === "svg" && child.hasAttribute("data-page"),
  );
  if (sheets.length !== count)
    throw new Error("Incomplete prescription preview");
  const shared = Array.from(root.children).filter((child) =>
    ["defs", "style"].includes(child.localName),
  );
  return sheets.map((sheet, index) => {
    if (Number(sheet.getAttribute("data-page")) !== index + 1)
      throw new Error("Invalid prescription page order");
    const page = sheet.cloneNode(true) as Element;
    page.removeAttribute("x");
    page.removeAttribute("y");
    page.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    page.setAttribute("width", `${layout.widthMm}mm`);
    page.setAttribute("height", `${layout.heightMm}mm`);
    for (const child of shared.slice().reverse())
      page.insertBefore(child.cloneNode(true), page.firstChild);
    return new XMLSerializer().serializeToString(page);
  });
}

type PreviewRequest = {
  active: boolean;
  failed: boolean;
  loaded: Set<number>;
  revoke: () => void;
};

export function PrescriptionPreview({
  template,
  values,
  medicines,
  tests,
  testContext,
  patientContext,
  showFeedback = true,
  previewKey,
  onReady,
}: {
  template?: Row;
  values: Row;
  medicines?: Row[];
  tests?: Row[];
  testContext?: Row;
  /** Lets the server fill the template's patient fields for this patient. */
  patientContext?: Row;
  showFeedback?: boolean;
  previewKey: string;
  onReady: (key: string) => void;
}) {
  const { lang, refresh, epochs } = useApp(),
    ar = lang === "ar";
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    signature: string;
    images?: string[];
    request?: PreviewRequest;
    error?: string;
  }>({ key: "", signature: "" });
  const callback = useRef(onReady);
  callback.current = onReady;
  const serialized = JSON.stringify(values),
    serializedMedicines = JSON.stringify(medicines),
    serializedTests = JSON.stringify(tests),
    serializedTestContext = JSON.stringify(testContext),
    serializedPatientContext = JSON.stringify(patientContext),
    testsRevision = testContext
      ? `${refresh}:${epochs.tests || 0}:${epochs.records || 0}`
      : "",
    serializedLayout = JSON.stringify(
      prescriptionDisplayLayout(parse(template?.body) || {}, lang),
    ),
    layout = parse(template?.body) || {},
    signature = JSON.stringify([
      template?.id,
      template?.version,
      serialized,
      serializedMedicines,
      serializedTests,
      serializedTestContext,
      serializedPatientContext,
      testsRevision,
      serializedLayout,
      previewKey,
      attempt,
    ]);
  const currentSignature = useRef(signature);
  currentSignature.current = signature;
  useEffect(() => {
    const urls = new Set<string>();
    const request: PreviewRequest = {
      active: true,
      failed: false,
      loaded: new Set(),
      revoke: () => {
        for (const url of urls) URL.revokeObjectURL(url);
        urls.clear();
      },
    };
    callback.current("");
    setResult({ key: previewKey, signature });
    if (!template) return;
    const timer = setTimeout(() => {
      previewBlob(
        template.id
          ? `/staff/print-templates/${template.id}/preview`
          : "/staff/print-templates/preview",
        {
          body: JSON.parse(serializedLayout),
          values: JSON.parse(serialized),
          medicines: serializedMedicines
            ? JSON.parse(serializedMedicines)
            : undefined,
          tests: serializedTests ? JSON.parse(serializedTests) : undefined,
          testContext: serializedTestContext
            ? JSON.parse(serializedTestContext)
            : undefined,
          patientContext: serializedPatientContext
            ? JSON.parse(serializedPatientContext)
            : undefined,
          format: "svg",
        },
      )
        .then(async (blob) => {
          const image = URL.createObjectURL(blob);
          urls.add(image);
          if (!request.active) {
            request.revoke();
            return;
          }
          // Read the response directly: production CSP permits blob images,
          // but intentionally restricts fetch connections to the clinic origin.
          const source = await withDataLoading(() => blob.text());
          if (!request.active) {
            request.revoke();
            return;
          }
          const sheets = prescriptionSheets(
            source,
            JSON.parse(serializedLayout),
          );
          const images = sheets
            ? sheets.map((sheet) => {
                const url = URL.createObjectURL(
                  new Blob([sheet], { type: "image/svg+xml" }),
                );
                urls.add(url);
                return url;
              })
            : [image];
          if (sheets) {
            URL.revokeObjectURL(image);
            urls.delete(image);
          }
          setResult({ key: previewKey, signature, images, request });
        })
        .catch((e) => {
          request.revoke();
          if (request.active)
            setResult({ key: previewKey, signature, error: e.message });
        });
    }, 250);
    return () => {
      request.active = false;
      clearTimeout(timer);
      request.revoke();
    };
  }, [
    template?.id,
    template?.version,
    serialized,
    serializedMedicines,
    serializedTests,
    serializedTestContext,
    serializedPatientContext,
    testsRevision,
    serializedLayout,
    previewKey,
    attempt,
  ]);
  if (!template) return null;
  if (result.signature !== signature || !result.images)
    return (
      <>
        {showFeedback && result.signature === signature && result.error && (
          <p role="alert" className="callout">
            {result.error}
          </p>
        )}
        {showFeedback && result.signature === signature && result.error && (
          <button
            type="button"
            className="secondary"
            onClick={() => setAttempt((value) => value + 1)}
          >
            {ar ? "إعادة تجهيز المعاينة" : "Retry Preview"}
          </button>
        )}
        <PrescriptionPaper layout={layout} image="" />
      </>
    );
  return (
    <div className="prescription-pages" data-page-count={result.images.length}>
      {result.images.map((image, index) => (
        <figure className="prescription-sheet" key={image}>
          {result.images!.length > 1 && (
            <figcaption className="muted">
              {ar
                ? `الورقة ${index + 1} من ${result.images!.length}`
                : `Sheet ${index + 1} of ${result.images!.length}`}
            </figcaption>
          )}
          <PrescriptionPaper
            layout={layout}
            image={image}
            pageNumber={index + 1}
            onLoad={() => {
              const request = result.request!;
              if (
                !request.active ||
                request.failed ||
                currentSignature.current !== result.signature
              )
                return;
              request.loaded.add(index);
              if (request.loaded.size === result.images!.length)
                callback.current(previewKey);
            }}
            onError={() => {
              const request = result.request!;
              if (
                !request.active ||
                currentSignature.current !== result.signature
              )
                return;
              request.failed = true;
              request.revoke();
              callback.current("");
              setResult({
                key: previewKey,
                signature,
                error: ar
                  ? "تعذر تحميل معاينة الروشتة. أعد المحاولة."
                  : "Could not load the prescription preview. Try again.",
              });
            }}
          />
        </figure>
      ))}
    </div>
  );
}
