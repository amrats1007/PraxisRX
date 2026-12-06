import { useEffect, useRef, useState } from "react";
import { ImagePlus, Image, X } from "lucide-react";
import { api } from "../shared/api";
import { useApp } from "../shared/ui";
import "./branding.css";

export async function uploadClinicLogo(file: File, setup = false, token = "") {
  const form = new FormData();
  form.append("file", file);
  const result = await api<{ url: string }>(
    setup ? "/setup/branding" : "/staff/branding/logo",
    "POST",
    form,
    setup ? { "X-Setup-Token": token.trim() } : undefined,
  );
  return result.url;
}

export function LogoPicker({
  file,
  current = "",
  onChange,
  settings = false,
}: {
  file: File | null;
  current?: string;
  onChange: (file: File | null) => void;
  /** In administration settings, the "later in Settings" hint doesn't apply. */
  settings?: boolean;
}) {
  const { lang, online, notify } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className="wide logo-picker">
      <div className="logo-picker-preview">
        {preview || current ? (
          <img
            src={preview || current}
            alt={lang === "ar" ? "معاينة شعار العيادة" : "Clinic logo preview"}
          />
        ) : (
          <Image size={32} aria-hidden="true" />
        )}
      </div>
      <div className="logo-picker-content">
        <strong>{lang === "ar" ? "شعار العيادة" : "Clinic Logo"}</strong>
        <p className="muted small">
          {lang === "ar"
            ? settings
              ? "اختر صورة الشعار لعرضها في الواجهة والمطبوعات. تُرفع الصورة عند الحفظ."
              : "يمكنك إضافة صورة الشعار الآن أو لاحقًا من الإعدادات. تُرفع الصورة عند الحفظ."
            : settings
              ? "Choose the logo image to show in the interface and documents. It uploads when you save."
              : "You can add a logo now or later in Settings. It uploads when you save."}
        </p>
        <input
          ref={input}
          className="logo-file-input"
          type="file"
          aria-label={
            lang === "ar"
              ? "اختيار صورة شعار العيادة"
              : "Choose Clinic Logo Image"
          }
          accept="image/png,image/jpeg,image/webp"
          disabled={!online}
          onChange={(event) => {
            const selected = event.target.files?.[0] || null;
            if (
              selected &&
              (!["image/png", "image/jpeg", "image/webp"].includes(
                selected.type,
              ) ||
                selected.size > 2 * 1024 * 1024)
            ) {
              event.target.value = "";
              onChange(null);
              notify(
                lang === "ar"
                  ? "اختر صورة PNG أو JPEG أو WebP بحجم لا يزيد عن 2 ميجابايت."
                  : "Choose a PNG, JPEG or WebP image no larger than 2 MB.",
                true,
              );
              return;
            }
            onChange(selected);
          }}
        />
        <div className="logo-picker-actions">
          <button
            type="button"
            disabled={!online}
            onClick={() => input.current?.click()}
          >
            <ImagePlus size={18} aria-hidden="true" />
            {file || current
              ? lang === "ar"
                ? "تغيير الصورة"
                : "Change Image"
              : lang === "ar"
                ? "اختيار صورة"
                : "Choose Image"}
          </button>
          {file && (
            <button
              type="button"
              disabled={!online}
              aria-label={
                lang === "ar" ? "إلغاء اختيار الصورة" : "Clear Selected Image"
              }
              onClick={() => {
                if (input.current) input.current.value = "";
                onChange(null);
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {file && <small className="logo-file-name">{file.name}</small>}
        <small className="muted">
          {lang === "ar"
            ? "PNG أو JPEG أو WebP · حتى 2 ميجابايت و4 ملايين بكسل"
            : "PNG, JPEG or WebP · up to 2 MB and 4 million pixels"}
        </small>
      </div>
    </div>
  );
}
