import { useState } from "react";
import { RequiredMark } from "./required-mark";
import { ClinicPhones } from "./clinic-presentation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { api, withSessionRotation, type Row } from "./api";
import { Card, CommandForm, Field, useApp, useResource, State } from "./ui";
import { PortalEntry } from "./portal-entry";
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
  if (register)
    return (
      <Register
        onDone={(result) => {
          if (result) onLogin(result);
          else setRegister(false);
        }}
        clinic={clinic}
      />
    );
  return (
    <PortalEntry
      portal={portal}
      clinic={clinic}
      onLogin={onLogin}
      onRegister={() => setRegister(true)}
    />
  );
}
function Register({
  clinic,
  onDone,
}: {
  clinic: Row;
  onDone: (result?: any) => void;
}) {
  const { t, lang, notify } = useApp();
  const [step, setStep] = useState(0);
  const [entry, setEntry] = useState<Record<string, string>>({});
  const policies = useResource<Row[]>("/public/policies");
  const chosenPolicies = policySelection(policies.data || [], lang);
  const [accepted, setAccepted] = useState<string[]>([]);
  const labels =
    lang === "ar"
      ? ["بيانات ولي الأمر", "بيانات الدخول", "مراجعة السياسات"]
      : ["Guardian information", "Account details", "Review policies"];
  return (
    <div className="register-page">
      <button type="button" onClick={() => onDone()}>
        {lang === "ar" ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
        {t("back")}
      </button>
      <Card title={t("register")}>
        <div className="steps">
          {labels.map((label, i) => (
            <div key={label} className={i === step ? "active" : ""}>
              <b>{i + 1}</b>
              {label}
            </div>
          ))}
        </div>
        {step < 2 ? (
          <CommandForm
            notifySuccess={false}
            submitAction="continue"
            key={step}
            submitLabel={t("continue")}
            reset={false}
            onSubmit={async (v) => {
              if (step === 1 && v.password.length < 12)
                throw new Error(
                  lang === "ar"
                    ? "كلمة المرور يجب أن تكون 12 حرفًا على الأقل"
                    : "Password must contain at least 12 characters",
                );
              if (step === 1 && v.password !== v.confirm)
                throw new Error(
                  lang === "ar"
                    ? "كلمتا المرور غير متطابقتين"
                    : "Passwords do not match",
                );
              setEntry({ ...entry, ...v });
              setStep(step + 1);
            }}
          >
            {step === 0 ? (
              <>
                <Field
                  name="name"
                  label={t("name")}
                  required
                  defaultValue={entry.name}
                />
                <Field
                  name="phone"
                  label={t("phone")}
                  type="tel"
                  required
                  defaultValue={entry.phone}
                />
                <Field
                  name="identity"
                  label={t("identity")}
                  required
                  defaultValue={entry.identity}
                />
                <Field
                  name="address"
                  label={t("address")}
                  type="textarea"
                  required
                  defaultValue={entry.address}
                />
              </>
            ) : (
              <>
                <Field
                  autoComplete="username"
                  name="username"
                  label={t("username")}
                  required
                  defaultValue={entry.username}
                />
                <Field
                  minLength={12}
                  autoComplete="new-password"
                  name="password"
                  label={t("password")}
                  type="password"
                  required
                  help={
                    lang === "ar"
                      ? "12 حرفاً على الأقل"
                      : "At least 12 characters"
                  }
                />
                <Field
                  minLength={12}
                  autoComplete="new-password"
                  name="confirm"
                  label={
                    lang === "ar" ? "تأكيد كلمة المرور" : "Confirm password"
                  }
                  type="password"
                  required
                />
              </>
            )}
          </CommandForm>
        ) : (
          <State resource={policies}>
            <CommandForm
              notifySuccess={false}
              submitAction="register"
              submitLabel={t("register")}
              onSubmit={async () => {
                if (entry.password !== entry.confirm)
                  throw new Error(
                    lang === "ar"
                      ? "كلمتا المرور غير متطابقتين"
                      : "Passwords do not match",
                  );
                const published = chosenPolicies;
                if (
                  published.length !== 3 ||
                  published.some((p) => !accepted.includes(p.id))
                )
                  throw new Error(
                    lang === "ar"
                      ? "يرجى قراءة جميع السياسات والموافقة عليها"
                      : "Please read and accept every policy",
                  );
                const result = await api("/guardian/auth/register", "POST", {
                  name: entry.name,
                  username: entry.username,
                  phone: entry.phone,
                  identity: entry.identity,
                  address: entry.address,
                  password: entry.password,
                  policyIds: published.map((policy) => policy.id),
                });
                onDone(result);
                notify(
                  lang === "ar"
                    ? "تم إنشاء حساب ولي الأمر"
                    : "Guardian account created",
                );
              }}
            >
              {chosenPolicies.map((p) => (
                <div className="policy-block wide" key={p.id}>
                  <h3>
                    {p.title} <BadgeVersion version={p.version} />
                  </h3>
                  <p className="policy-text">{p.content}</p>
                  <label className="check">
                    <input
                      type="checkbox"
                      aria-required="true"
                      aria-label={t("policyAccept")}
                      checked={accepted.includes(p.id)}
                      onChange={(e) =>
                        setAccepted(
                          e.target.checked
                            ? [...accepted, p.id]
                            : accepted.filter((id) => id !== p.id),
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
            </CommandForm>
          </State>
        )}
        {step > 0 && (
          <button onClick={() => setStep(step - 1)}>{t("back")}</button>
        )}
        <div className="small muted">
          <ClinicPhones clinic={clinic} lang={lang} />
        </div>
      </Card>
    </div>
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
            : "Save password"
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
            ? "استخدم كلمة مرور من ١٢ حرفاً على الأقل"
            : "Use a password of at least 12 characters"
        }
      />
      <Field
        name="confirmPassword"
        label={lang === "ar" ? "تأكيد كلمة المرور" : "Confirm password"}
        type="password"
        autoComplete="new-password"
        required
      />
    </CommandForm>
  );
  return embedded ? form : <Card title={t("changePassword")}>{form}</Card>;
}
export { Setup } from "./clinic-setup";
function policySelection(policies: Row[], preferred: string) {
  for (const language of [
    preferred,
    ...["ar", "en"].filter((value) => value !== preferred),
  ]) {
    const selected = ["terms", "privacy", "refund"]
      .map((kind) =>
        policies.find(
          (policy) => policy.kind === kind && policy.language === language,
        ),
      )
      .filter(Boolean) as Row[];
    if (selected.length === 3) return selected;
  }
  return policies.filter((policy) => policy.language === preferred);
}
export function PolicyAcknowledgement({
  onDone,
}: {
  onDone: (result: Row) => void;
}) {
  const { lang, t } = useApp();
  const r = useResource<Row>("/guardian/policies");
  const [accepted, setAccepted] = useState<string[]>([]);
  const policies = policySelection(r.data?.policies || [], lang);
  return (
    <Card
      title={
        lang === "ar"
          ? "مراجعة سياسات العيادة الحالية"
          : "Review current clinic policies"
      }
    >
      <State resource={r}>
        <CommandForm
          submitAction="confirm"
          submitLabel={
            lang === "ar" ? "الموافقة والمتابعة" : "Acknowledge and continue"
          }
          onSubmit={async () => {
            if (
              policies.length !== 3 ||
              policies.some((policy) => !accepted.includes(policy.id))
            )
              throw Error(
                lang === "ar"
                  ? "اقرأ السياسات الثلاث ووافق على كل واحدة منها"
                  : "Read and acknowledge all three policies",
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
          {policies.length !== 3 && (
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
