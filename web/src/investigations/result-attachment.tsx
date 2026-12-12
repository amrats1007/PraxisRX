import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Eye, LoaderCircle, Trash2 } from "lucide-react";
import { download, fileBlob } from "../shared/api";
import { useDeviceClass } from "../shared/device-class";
import Modal from "../shared/modal";
import { useApp } from "../shared/ui";
import "./result-attachment.css";

/** Preview the authorized file bytes, retaining the existing download endpoint. */
export function ResultAttachment({
  path,
  label,
  filename,
  previewLabel,
  iconOnly = false,
  onDelete,
  deleteDisabled = false,
}: {
  path: string;
  label: string;
  filename: string;
  previewLabel?: string;
  iconOnly?: boolean;
  onDelete?: () => void;
  deleteDisabled?: boolean;
}) {
  const { lang, notify } = useApp(),
    ar = lang === "ar";
  const device = useDeviceClass();
  const isTouch = device !== "desktop";
  const isAndroid =
    typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
  const viewLabel = previewLabel || (ar ? "عرض" : "View");
  const downloadLabel = ar ? "تنزيل" : "Download";
  const openTabLabel = ar ? "فتح في تبويب جديد" : "Open in New Tab";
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
      <bdi className="result-attachment-name" dir="auto" data-tooltip={label}>
        {label}
      </bdi>
      <div
        className="result-attachment-actions"
        data-icon-only={iconOnly || undefined}
      >
        <button
          ref={viewButton}
          type="button"
          disabled={loading}
          aria-busy={loading || undefined}
          aria-label={viewLabel}
          data-tooltip={iconOnly ? viewLabel : undefined}
          onClick={() => void view()}
        >
          {iconOnly ? (
            loading ? (
              <LoaderCircle size={18} className="spin" aria-hidden="true" />
            ) : (
              <Eye size={18} aria-hidden="true" />
            )
          ) : (
            viewLabel
          )}
        </button>
        <button
          type="button"
          aria-label={downloadLabel}
          data-tooltip={iconOnly ? downloadLabel : undefined}
          onClick={() =>
            void download(path, filename).catch((failure) =>
              notify((failure as Error).message, true),
            )
          }
        >
          {iconOnly ? <Download size={18} aria-hidden="true" /> : downloadLabel}
        </button>
        {onDelete && (
          <button
            data-action="delete"
            type="button"
            aria-label={ar ? "حذف المرفق" : "Delete Attachment"}
            data-tooltip={ar ? "حذف المرفق" : "Delete Attachment"}
            disabled={deleteDisabled || loading}
            onClick={onDelete}
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {preview && (
        <Modal
          title={label}
          subtitle={ar ? "معاينة الملف المرفق" : "Attached file preview"}
          onClose={() => setPreview(null)}
          closeLabel={ar ? "إغلاق" : "Close"}
          className="result-attachment-preview"
          footer={
            <div className="result-attachment-preview-footer">
              {(preview.type === "application/pdf" ||
                preview.type.startsWith("image/")) && (
                <button
                  type="button"
                  onClick={() =>
                    window.open(preview.url, "_blank", "noopener,noreferrer")
                  }
                >
                  <ExternalLink size={16} aria-hidden="true" />
                  {openTabLabel}
                </button>
              )}
              <button
                type="button"
                className="primary"
                onClick={() =>
                  void download(path, filename).catch((failure) =>
                    notify((failure as Error).message, true),
                  )
                }
              >
                <Download size={16} aria-hidden="true" />
                {downloadLabel}
              </button>
            </div>
          }
        >
          {preview.type.startsWith("image/") ? (
            <img src={preview.url} alt={label} />
          ) : preview.type === "application/pdf" ? (
            <>
              {isTouch && (
                <p className="result-attachment-preview-note">
                  {ar
                    ? "قد يعرض متصفح الجهاز الصفحة الأولى فقط أو لا يدعم معاينة PDF المضمّنة؛ استخدم «فتح في تبويب جديد» أو «تنزيل» لقراءة الملف كاملًا."
                    : "Mobile browsers may only show the first page or skip embedded PDFs; use Open in New Tab or Download to view the full document."}
                </p>
              )}
              {!(isTouch && isAndroid) && (
                <iframe src={preview.url} title={label} />
              )}
            </>
          ) : (
            <p className="result-attachment-preview-note">
              {ar
                ? "لا تتوفر معاينة مباشرة لهذا النوع من الملفات؛ استخدم «تنزيل» لفتحه على جهازك."
                : "Inline preview is unavailable for this file type; use Download to open it on your device."}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
