import { useEffect, useRef, useState } from "react";
import { preview, parse, type Row } from "./api";
import { useApp } from "./ui";
import "./prescription.css";

export function prescriptionText(medicines: Row[]) {
  return medicines
    .map((m) =>
      [m.name, m.amount, m.unit, m.schedule, m.duration, m.instructions]
        .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
        .join(" — "),
    )
    .join("\n");
}
export function PrescriptionPaper({
  layout,
  image,
  onLoad,
  onError,
}: {
  layout: Row;
  image: string;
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
export function PrescriptionPreview({
  template,
  values,
  previewKey,
  onReady,
}: {
  template?: Row;
  values: Row;
  previewKey: string;
  onReady: (key: string) => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const [result, setResult] = useState<{
    key: string;
    image?: string;
    error?: string;
  }>({ key: "" });
  const callback = useRef(onReady);
  callback.current = onReady;
  const serialized = JSON.stringify(values),
    layout = parse(template?.body) || {};
  useEffect(() => {
    let active = true,
      url = "";
    callback.current("");
    setResult({ key: previewKey });
    if (!template) return;
    const timer = setTimeout(() => {
      preview(`/staff/print-templates/${template.id}/preview`, {
        body: parse(template.body),
        values: JSON.parse(serialized),
        format: "svg",
      })
        .then((image) => {
          url = image;
          if (active) setResult({ key: previewKey, image });
          else URL.revokeObjectURL(image);
        })
        .catch((e) => {
          if (active) setResult({ key: previewKey, error: e.message });
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [template?.id, template?.version, serialized, previewKey]);
  if (!template)
    return (
      <p className="empty">
        {ar
          ? "اختر قالب روشتة منشورًا لعرض المعاينة."
          : "Choose a published prescription layout to preview."}
      </p>
    );
  if (result.key !== previewKey || !result.image)
    return (
      <p
        role={result.error ? "alert" : "status"}
        className={result.error ? "callout" : "muted"}
      >
        {result.error || (ar ? "جارٍ تجهيز المعاينة…" : "Preparing preview…")}
      </p>
    );
  return (
    <PrescriptionPaper
      key={previewKey}
      layout={layout}
      image={result.image}
      onLoad={() => callback.current(previewKey)}
      onError={() => {
        callback.current("");
        setResult({
          key: previewKey,
          error: ar
            ? "تعذر تحميل معاينة الروشتة. أعد اختيار القالب للمحاولة."
            : "Could not load the prescription preview. Select the layout again to retry.",
        });
      }}
    />
  );
}
