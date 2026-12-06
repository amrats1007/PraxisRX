import { useEffect, useRef, useState } from "react";
import { ChevronDown, KeyRound } from "lucide-react";
import { api, type Row } from "../shared/api";
import { CommandForm, Field, useApp, date } from "../shared/ui";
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
  const ar = lang === "ar";
  const [issued, setIssued] = useState<Row | null>(null);
  const visibility = useRef({ active, epoch: 0 });
  if (visibility.current.active !== active)
    visibility.current = { active, epoch: visibility.current.epoch + 1 };
  useEffect(() => {
    if (!active) setIssued(null);
  }, [active]);
  const issuedUsername = issued?.user?.username || user.username;
  const body = (
    <>
      <p className="callout">
        {ar
          ? "تُنهي جلسات الحساب، ويجب تسليم كلمة المرور الجديدة لصاحب الحساب. لا يمكن استرجاع كلمة سابقة."
          : "This closes account sessions. Deliver the new credential to the account owner; previous credentials cannot be retrieved."}
      </p>
      <CommandForm
        className="credential-reissue-form"
        submitAction="credentials"
        submitLabel={ar ? "إصدار كلمة المرور" : "Issue Password"}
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
              {ar
                ? "تحققت من هوية صاحب الحساب وسأسلّمه بيانات الدخول المؤقتة."
                : "I verified the account owner and will deliver the temporary credential to them."}
            </span>
          </label>
        )}
      </CommandForm>
      {issued && active && (
        <div className="credential-issued">
          <dl>
            <div>
              <dt>{t("username")}</dt>
              <dd>
                <bdi>{issuedUsername}</bdi>
              </dd>
            </div>
            <div className="credential-issued-password">
              <dt>{t("password")}</dt>
              <dd>
                <bdi dir="ltr">{issued.temporaryPassword}</bdi>
              </dd>
            </div>
            <div>
              <dt>{ar ? "تنتهي في" : "Expires On"}</dt>
              <dd>{date(issued.expiresAt, lang)}</dd>
            </div>
          </dl>
        </div>
      )}
    </>
  );
  // In the guardian portal the form is always shown, so it needs no
  // collapsible heading; its top border still divides it from the title.
  return alwaysOpen ? (
    <div className="credential-reissue credential-reissue-open">{body}</div>
  ) : (
    <details className="credential-reissue credential-reissue-card">
      <summary>
        <span className="credential-reissue-icon" aria-hidden="true">
          <KeyRound size={20} />
        </span>
        <span className="credential-reissue-heading">
          <strong>
            {ar ? "إعادة إصدار كلمة مرور مؤقتة" : "Reissue Temporary Password"}
          </strong>
          <small>
            {ar
              ? "للحسابات التي فقد أصحابها كلمة المرور"
              : "For account owners who lost their password"}
          </small>
        </span>
        <ChevronDown
          className="credential-reissue-chevron"
          size={20}
          aria-hidden="true"
        />
      </summary>
      <div className="credential-reissue-body">{body}</div>
    </details>
  );
}
