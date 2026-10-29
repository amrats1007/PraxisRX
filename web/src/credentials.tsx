import { useState } from "react";
import { api, type Row } from "./api";
import { CommandForm, Field, useApp, date } from "./ui";
export function CredentialReissue({
  user,
  guardian = false,
}: {
  user: Row;
  guardian?: boolean;
}) {
  const { t, lang } = useApp();
  const [issued, setIssued] = useState<Row | null>(null);
  return (
    <details>
      <summary>
        {lang === "ar"
          ? "إعادة إصدار كلمة مرور مؤقتة"
          : "Reissue temporary password"}
      </summary>
      <p className="muted">
        {lang === "ar"
          ? "تُنهي جلسات الحساب، ويجب تسليم كلمة المرور الجديدة لصاحب الحساب. لا يمكن استرجاع كلمة سابقة."
          : "This closes account sessions. Deliver the new credential to the account owner; previous credentials cannot be retrieved."}
      </p>
      <CommandForm
        submitAction="credentials"
        onSubmit={async (v) => {
          setIssued(null);
          setIssued(
            await api(
              "/staff/" +
                (guardian ? "guardians" : "users") +
                "/" +
                user.id +
                "/temporary-password",
              "POST",
              { reason: v.reason },
            ),
          );
        }}
      >
        <Field name="reason" label={t("reason")} required />
      </CommandForm>
      {issued && (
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
        </div>
      )}
    </details>
  );
}
