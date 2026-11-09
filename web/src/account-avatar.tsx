import { useEffect, useRef, useState } from "react";
import { Camera, LoaderCircle, Save, Trash2, UserRound } from "lucide-react";
import { api, type Row } from "./api";
import { useApp } from "./ui";

async function preparePhoto(file: File): Promise<string> {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 2 * 1024 * 1024
  )
    throw new Error("invalid_photo");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 16000000
    )
      throw new Error("invalid_photo");
    const scale = Math.min(
      1,
      512 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("invalid_photo");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function AccountAvatar({
  avatar,
  initial,
  path,
  writable,
  onSaved,
}: {
  avatar: string;
  initial?: string;
  path: string;
  writable: boolean;
  onSaved: () => void;
}) {
  const { lang, online, notify } = useApp();
  const ar = lang === "ar";
  const [saved, setSaved] = useState(avatar);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const pending = useRef(false);
  useEffect(() => {
    setSaved(avatar);
  }, [avatar]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const disabled = !writable || !online || busy;
  const preview = draft ?? saved;
  const discard = () => {
    setDraft(null);
    setError("");
    if (input.current) input.current.value = "";
  };
  const save = async (photo: string) => {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<Row>(path + "/avatar", "PUT", { avatar: photo });
      if (!active.current) return;
      setSaved(result.avatar);
      discard();
      notify(
        result.avatar
          ? ar
            ? "تم حفظ صورة الحساب."
            : "Profile photo saved."
          : ar
            ? "تم حذف صورة الحساب."
            : "Profile photo removed.",
      );
      onSaved();
    } catch (cause) {
      if (active.current)
        setError(
          cause instanceof Error
            ? cause.message
            : ar
              ? "تعذر حفظ الصورة. حاول مجددًا."
              : "Could not save the photo. Try again.",
        );
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  };
  return (
    <div className="account-photo-editor" aria-busy={busy}>
      <div className="account-identity-avatar-wrap">
        <div className="account-identity-avatar">
          {preview ? (
            <img
              src={preview}
              alt={ar ? "صورة الحساب" : "Profile photo"}
              className="account-identity-avatar-img"
            />
          ) : (
            initial || <UserRound size={44} aria-hidden="true" />
          )}
        </div>
        <button
          type="button"
          className="account-avatar-edit"
          aria-label={ar ? "اختيار صورة الحساب" : "Choose profile photo"}
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          <Camera size={19} aria-hidden="true" />
        </button>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          disabled={disabled}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file || pending.current) return;
            pending.current = true;
            setBusy(true);
            setError("");
            try {
              const prepared = await preparePhoto(file);
              if (active.current)
                setDraft(prepared === saved ? null : prepared);
            } catch {
              if (active.current)
                setError(
                  ar
                    ? "اختر صورة PNG أو JPG أو WebP صالحة حتى 2 ميجابايت و16 مليون بكسل."
                    : "Choose a valid PNG, JPG or WebP photo up to 2 MB and 16 million pixels.",
                );
            } finally {
              pending.current = false;
              if (active.current) setBusy(false);
            }
          }}
        />
        {preview && (
          <button
            type="button"
            className="account-avatar-remove"
            aria-label={ar ? "حذف الصورة" : "Remove photo"}
            disabled={disabled}
            onClick={() => save("")}
          >
            <Trash2 size={17} aria-hidden="true" />
          </button>
        )}
      </div>
      {draft !== null && draft !== saved && (
        <div className="account-photo-actions">
          <button type="button" disabled={disabled} onClick={() => save(draft)}>
            {busy ? (
              <LoaderCircle size={16} aria-hidden="true" />
            ) : (
              <Save size={16} aria-hidden="true" />
            )}
            {ar ? "حفظ" : "Save"}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={discard}
          >
            {ar ? "إلغاء" : "Cancel"}
          </button>
        </div>
      )}
      {busy && (
        <p className="account-photo-help" role="status">
          {ar ? "جارٍ معالجة الصورة…" : "Processing photo…"}
        </p>
      )}
      {error && (
        <p className="account-photo-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
