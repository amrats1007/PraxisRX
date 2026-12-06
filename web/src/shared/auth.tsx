import { useState } from "react";
import { RequiredMark } from "./required-mark";
import { api, withSessionRotation, type Row } from "./api";
import { Card, CommandForm, Field, useApp, useResource, State } from "./ui";
import { PortalEntry } from "./portal-entry";
import "../guardian/guardian-signup.css";
import { policySelection } from "../guardian/guardian-policy-selection";
import { PageModuleBoundary } from "./page-module-boundary";
import { lazyPage } from "./page-module-retry";

const GuardianSignUp = lazyPage("guardian-signup", "GuardianSignUp", () =>
  import("../guardian/guardian-signup").then((module) => ({ default: module.GuardianSignUp })),
);

export function Login({
  portal,
  onLogin,
  clinic,
}: {
  portal: "staff" | "guardian";
  onLogin: (data: any) => void;
  clinic: Row;
}) {
  const [register, setRegister] = useState(false);
  return (
    <PortalEntry
      portal={portal}
      clinic={clinic}
      onLogin={onLogin}
      onRegister={() => setRegister(true)}
      signUp={
        portal === "guardian" && register ? (
          <PageModuleBoundary resetKey="guardian-signup">
            <GuardianSignUp
              onDone={(result) => {
                if (result) onLogin(result);
                else setRegister(false);
              }}
            />
          </PageModuleBoundary>
        ) : undefined
      }
    />
  );
}
function BadgeVersion({ version }: { version: any }) {
  const { t } = useApp();
  return (
    <small>
      {t("version")} {version}
    </small>
  );
}
export function PasswordChange({
  onDone,
  embedded = false,
}: {
  onDone: (data: any) => void;
  embedded?: boolean;
}) {
  const { t, actor, lang } = useApp();
  const form = (
    <CommandForm
      submitAction="save"
      className="account-password-form"
      submitLabel={
        embedded
          ? lang === "ar"
            ? "حفظ كلمة المرور"
            : "Save Password"
          : undefined
      }
      onSubmit={async (v) => {
        if (v.newPassword !== v.confirmPassword)
          throw new Error(
            lang === "ar"
              ? "كلمتا المرور غير متطابقتين"
              : "Passwords do not match",
          );
        await withSessionRotation(async () => {
          const result = await api(
            `/${actor!.portal}/auth/change-password`,
            "POST",
            {
              ...(!actor?.mustChangePassword
                ? { currentPassword: v.currentPassword }
                : {}),
              password: v.newPassword,
            },
          );
          onDone(result);
        });
      }}
    >
      {!actor?.mustChangePassword && (
        <Field
          name="currentPassword"
          label={t("currentPassword")}
          type="password"
          autoComplete="current-password"
          required
        />
      )}
      <Field
        name="newPassword"
        label={t("newPassword")}
        type="password"
        required
        autoComplete="new-password"
        help={
          lang === "ar"
            ? "استخدم كلمة مرور من ٦ أحرف على الأقل"
            : "Use a password of at least 6 characters"
        }
      />
      <Field
        name="confirmPassword"
        label={lang === "ar" ? "تأكيد كلمة المرور" : "Confirm Password"}
        type="password"
        autoComplete="new-password"
        required
      />
    </CommandForm>
  );
  return embedded ? form : <Card title={t("changePassword")}>{form}</Card>;
}
export function PolicyAcknowledgement({
  onDone,
}: {
  onDone: (result: Row) => void;
}) {
  const { lang, t } = useApp();
  const r = useResource<Row>("/guardian/policies");
  const [accepted, setAccepted] = useState<string[]>([]);
  const { policies, complete } = policySelection(r.data?.policies || [], lang);
  return (
    <Card
      title={
        lang === "ar"
          ? "مراجعة سياسات العيادة الحالية"
          : "Review Current Clinic Policies"
      }
    >
      <State resource={r}>
        <CommandForm
          submitAction="confirm"
          submitLabel={
            lang === "ar" ? "الموافقة والمتابعة" : "Acknowledge and Continue"
          }
          onSubmit={async () => {
            if (
              !complete ||
              policies.some((policy) => !accepted.includes(policy.id))
            )
              throw Error(
                lang === "ar"
                  ? "اقرأ السياسات المطلوبة ووافق على كل واحدة منها"
                  : "Read and acknowledge every required policy",
              );
            await api("/guardian/policies/acknowledge", "POST", {
              policyIds: policies.map((policy) => policy.id),
            });
            onDone(await api("/guardian/auth/me"));
          }}
        >
          {policies.map((policy) => (
            <div className="policy-block wide" key={policy.id}>
              <h3>
                {policy.title} <BadgeVersion version={policy.version} />
              </h3>
              <p
                className="policy-text"
                lang={policy.language}
                dir={policy.language === "ar" ? "rtl" : "ltr"}
              >
                {policy.content}
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  aria-required="true"
                  aria-label={t("policyAccept")}
                  checked={accepted.includes(policy.id)}
                  onChange={(event) =>
                    setAccepted(
                      event.target.checked
                        ? [...accepted, policy.id]
                        : accepted.filter((id) => id !== policy.id),
                    )
                  }
                />
                <span>
                  {t("policyAccept")}
                  <RequiredMark />
                </span>
              </label>
            </div>
          ))}
          {!complete && (
            <p className="wide error">
              {lang === "ar"
                ? "لم تنشر العيادة السياسات المطلوبة بعد. تواصل مع فريق العيادة."
                : "The required policies have not been published. Contact the clinic."}
            </p>
          )}
        </CommandForm>
      </State>
    </Card>
  );
}
