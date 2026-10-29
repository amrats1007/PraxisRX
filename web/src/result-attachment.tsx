import { useEffect, useRef, useState } from "react";
import { download, fileBlob } from "./api";
import Modal from "./modal";
import { useApp } from "./ui";
import "./result-attachment.css";

/** Preview the authorized file bytes, retaining the existing download endpoint. */
export function ResultAttachment({
  path,
  label,
  filename,
  previewLabel,
}: {
  path: string;
  label: string;
  filename: string;
  previewLabel?: string;
}) {
  const { lang, notify } = useApp(),
    ar = lang === "ar";
  const [preview, setPreview] = useState<{ url: string; type: string } | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const viewButton = useRef<HTMLButtonElement>(null);
  const wasPreviewing = useRef(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!preview && wasPreviewing.current)
      viewButton.current?.focus({ preventScroll: true });
    wasPreviewing.current = !!preview;
  }, [preview]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );
  const view = async () => {
    if (request.current && !request.current.signal.aborted && loading) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const blob = await fileBlob(path, controller.signal);
      if (!controller.signal.aborted)
        setPreview({ url: URL.createObjectURL(blob), type: blob.type });
    } catch (failure) {
      if (!controller.signal.aborted) notify((failure as Error).message, true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  return (
    <>
      <bdi dir="auto">{label}</bdi>
      <div className="result-attachment-actions">
        <button
          ref={viewButton}
          type="button"
          disabled={loading}
          aria-busy={loading || undefined}
          onClick={() => void view()}
        >
          {previewLabel || (ar ? "عرض" : "View")}
        </button>
        <button
          type="button"
          onClick={() =>
            void download(path, filename).catch((failure) =>
              notify((failure as Error).message, true),
            )
          }
        >
          {ar ? "تنزيل" : "Download"}
        </button>
      </div>
      {preview && (
        <Modal
          title={label}
          onClose={() => setPreview(null)}
          closeLabel={ar ? "إغلاق" : "Close"}
          className="result-attachment-preview"
        >
          {preview.type.startsWith("image/") ? (
            <img src={preview.url} alt={label} />
          ) : preview.type === "application/pdf" ? (
            <iframe src={preview.url} title={label} />
          ) : null}
          <p>
            {ar
              ? "إذا لم تظهر المعاينة، يمكنك تنزيل المرفق لفتحه على جهازك."
              : "If the preview is unavailable, download the attachment to open it on your device."}
          </p>
          <a href={preview.url} download={filename}>
            {ar ? "تنزيل المرفق" : "Download attachment"}
          </a>
        </Modal>
      )}
    </>
  );
}
