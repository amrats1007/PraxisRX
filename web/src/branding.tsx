import { useRef, useState } from "react";
import { api } from "./api";
import { useApp } from "./ui";
export function LogoUpload({
  setup = false,
  token = "",
  onUploaded,
}: {
  setup?: boolean;
  token?: string;
  onUploaded: (url: string) => void;
}) {
  const { lang, online, notify } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="wide logo-upload">
      <label className="field">
        <span>{lang === "ar" ? "ملف شعار العيادة" : "Clinic logo file"}</span>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={!online || busy}
        />
        <small>
          {lang === "ar"
            ? "PNG أو JPEG أو WebP، حتى 2 ميجابايت و4 ملايين بكسل."
            : "PNG, JPEG or WebP, up to 2 MB and 4 million pixels."}
        </small>
      </label>
      <button
        type="button"
        disabled={!online || busy}
        onClick={async () => {
          const file = input.current?.files?.[0];
          if (!file) {
            notify(
              lang === "ar"
                ? "اختر ملف شعار فعلي"
                : "Select an actual logo file",
              true,
            );
            return;
          }
          setBusy(true);
          try {
            const form = new FormData();
            form.append("file", file);
            const result = await api(
              setup ? "/setup/branding" : "/staff/branding/logo",
              "POST",
              form,
              setup ? { "X-Setup-Token": token } : undefined,
            );
            onUploaded(result.url);
            notify(
              lang === "ar"
                ? "رُفع الشعار. احفظ هوية العيادة لاستخدامه."
                : "Logo uploaded. Save the clinic identity to use it.",
            );
          } catch (error) {
            notify((error as Error).message, true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {lang === "ar" ? "رفع الشعار" : "Upload logo"}
      </button>
    </div>
  );
}
