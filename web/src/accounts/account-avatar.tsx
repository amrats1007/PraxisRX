import { useEffect, useRef, useState } from "react";
import { Camera, LoaderCircle, Trash2, UserRound } from "lucide-react";
import { api, type Row } from "../shared/api";
import { useApp } from "../shared/ui";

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
  // Photos save as soon as they are chosen; removing one restores the
  // default initial/icon without needing a replacement upload.
  const save = async (photo: string) => {
    setError("");
    try {
      const result = await api<Row>(path + "/avatar", "PUT", { avatar: photo });
      if (!active.current) return;
      setSaved(result.avatar);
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
    }
  };
  const run = async (task: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  };
  return (
    <div className="account-photo-editor" aria-busy={busy}>
      <div className="account-identity-avatar-wrap">
        <div className="account-identity-avatar">
          {saved ? (
            <img
              src={saved}
              alt={ar ? "صورة الحساب" : "Profile photo"}
              className="account-identity-avatar-img"
            />
          ) : (
            initial || <UserRound size={44} aria-hidden="true" />
          )}
          {busy && (
            <span className="account-avatar-busy" aria-hidden="true">
              <LoaderCircle size={28} className="spin" />
            </span>
          )}
        </div>
        <button
          type="button"
          className="account-avatar-edit"
          aria-label={ar ? "اختيار صورة الحساب" : "Choose Profile Photo"}
          title={ar ? "تغيير الصورة" : "Change photo"}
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
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file || disabled) return;
            void run(async () => {
              setError("");
              let prepared: string;
              try {
                prepared = await preparePhoto(file);
              } catch {
                if (active.current)
                  setError(
                    ar
                      ? "اختر صورة PNG أو JPG أو WebP صالحة حتى 2 ميجابايت و16 مليون بكسل."
                      : "Choose a valid PNG, JPG or WebP photo up to 2 MB and 16 million pixels.",
                  );
                return;
              }
              if (active.current && prepared !== saved) await save(prepared);
            });
          }}
        />
        {saved && (
          <button
            type="button"
            className="account-avatar-remove"
            aria-label={ar ? "حذف الصورة" : "Remove Photo"}
            title={
              ar
                ? "حذف الصورة والرجوع للصورة الافتراضية"
                : "Remove photo and use the default"
            }
            disabled={disabled}
            onClick={() => void run(() => save(""))}
          >
            <Trash2 size={17} aria-hidden="true" />
          </button>
        )}
      </div>
      {error && (
        <p className="account-photo-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
