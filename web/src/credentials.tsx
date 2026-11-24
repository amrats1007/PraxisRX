import { useEffect, useRef, useState } from "react";
import { api, type Row } from "./api";
import { CommandForm, Field, useApp, date } from "./ui";
export function CredentialCopy({
  username,
  password,
}: {
  username: string;
  password: string;
}) {
  const { lang } = useApp();
  const [message, setMessage] = useState("");
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(`${username}\n${password}`);
            setMessage(lang === "ar" ? "تم النسخ" : "Copied");
          } catch {
            setMessage(
              lang === "ar"
                ? "تعذر النسخ؛ حدد البيانات وانسخها يدويًا."
                : "Copy failed; select and copy the credentials manually.",
            );
          }
        }}
      >
        {lang === "ar" ? "نسخ بيانات الدخول" : "Copy Credentials"}
      </button>
      <span role="status">{message}</span>
    </>
  );
}
export function CredentialReissue({
  user,
  guardian = false,
  active = true,
  alwaysOpen = false,
}: {
  user: Row;
  guardian?: boolean;
  active?: boolean;
  /** Show the form without its collapsible "Reissue" heading. */
  alwaysOpen?: boolean;
}) {
  const { t, lang } = useApp();
  const [issued, setIssued] = useState<Row | null>(null);
  const visibility = useRef({ active, epoch: 0 });
  if (visibility.current.active !== active)
    visibility.current = { active, epoch: visibility.current.epoch + 1 };
  useEffect(() => {
    if (!active) setIssued(null);
  }, [active]);
  const body = (
    <>
      <p className="callout">
        {lang === "ar"
          ? "تُنهي جلسات الحساب، ويجب تسليم كلمة المرور الجديدة لصاحب الحساب. لا يمكن استرجاع كلمة سابقة."
          : "This closes account sessions. Deliver the new credential to the account owner; previous credentials cannot be retrieved."}
      </p>
      <CommandForm
        submitAction="credentials"
        onSubmit={async (v) => {
          const epoch = visibility.current.epoch;
          setIssued(null);
          const result = await api(
            "/staff/" +
              (guardian ? "guardians" : "users") +
              "/" +
              user.id +
              "/temporary-password",
            "POST",
            { reason: v.reason },
          );
          if (visibility.current.active && visibility.current.epoch === epoch)
            setIssued(result);
        }}
      >
        <Field name="reason" label={t("reason")} required />
        {guardian && (
          <label className="check wide">
            <input type="checkbox" required />
            <span>
              {lang === "ar"
                ? "تحققت من هوية صاحب الحساب وسأسلّمه بيانات الدخول المؤقتة."
                : "I verified the account owner and will deliver the temporary credential to them."}
            </span>
          </label>
        )}
      </CommandForm>
      {issued && active && (
        <div className="callout">
          <p>
            {t("username")}: <bdi>{issued.user?.username || user.username}</bdi>
          </p>
          <p>
            {t("password")}: <bdi>{issued.temporaryPassword}</bdi>
          </p>
          <p>
            {lang === "ar" ? "ينتهي" : "Expires"}:{" "}
            {date(issued.expiresAt, lang)}
          </p>
          <button onClick={() => setIssued(null)}>
            {lang === "ar" ? "إخفاء" : "Dismiss"}
          </button>
          <CredentialCopy
            username={issued.user?.username || user.username}
            password={issued.temporaryPassword}
          />
        </div>
      )}
    </>
  );
  // In the guardian portal the form is always shown, so it needs no
  // collapsible heading; its top border still divides it from the title.
  return alwaysOpen ? (
    <div className="credential-reissue credential-reissue-open">{body}</div>
  ) : (
    <details className="credential-reissue">
      <summary>
        {lang === "ar"
          ? "إعادة إصدار كلمة مرور مؤقتة"
          : "Reissue Temporary Password"}
      </summary>
      {body}
    </details>
  );
}
