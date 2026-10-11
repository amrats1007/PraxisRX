import { useState } from "react";
import { LogoUpload } from "./branding";
import {
  ClinicContactDetails,
  ClinicPhones,
  ClinicSpecialty,
} from "./clinic-presentation";
import {
  ClinicContactFields,
  ClinicSpecialtyFields,
  WeeklyHoursEditor,
  clinicContactValue,
  clinicPhones,
  weeklyScheduleValue,
  workingDays,
} from "./clinic-setup-fields";
import {
  WeeklyVisitCapacityEditor,
  visitCapacityDrafts,
  visitCapacityValue,
} from "./visit-capacity-fields";
import { ArrowLeft, ArrowRight, ShieldCheck } from "lucide-react";
import { api, field, portalURL, type Row } from "./api";
import { Card, CommandForm, Field, useApp, useResource, State } from "./ui";
export function Login({
  portal,
  onLogin,
  clinic,
}: {
  portal: "staff" | "guardian";
  onLogin: (data: any) => void;
  clinic: Row;
}) {
  const { t, lang } = useApp();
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
    <div className="auth-page">
      <section className="auth-story">
        <h1>
          {field(clinic, lang === "ar" ? "nameAr" : "nameEn") ||
            t("systemName")}
        </h1>
        <p>
          <ClinicSpecialty clinic={clinic} lang={lang} />
        </p>
        <div className="auth-detail">
          <ShieldCheck />
          <p>
            {lang === "ar"
              ? "رعاية منظّمة، وسجل آمن لكل طفل."
              : "Organized care and a secure record for every child."}
          </p>
        </div>
        <ClinicContactDetails clinic={clinic} lang={lang} />
        <nav>
          <a href={portalURL(clinic, "staff")}>{t("staff")}</a>
          <a href={portalURL(clinic, "guardian")}>{t("guardian")}</a>
        </nav>
      </section>
      <Card className="auth-card" title={t(portal)}>
        <p className="muted">{t("welcome")}</p>
        <CommandForm
          reset={false}
          submitLabel={t("login")}
          onSubmit={async (v) =>
            onLogin(await api(`/${portal}/auth/login`, "POST", v))
          }
        >
          <Field name="username" label={t("username")} required />
          <Field
            name="password"
            label={t("password")}
            type="password"
            required
          />
        </CommandForm>
        {portal === "guardian" && (
          <button className="link-button" onClick={() => setRegister(true)}>
            {t("register")}
            <ArrowLeft size={16} />
          </button>
        )}
        <p className="muted small">
          {lang === "ar"
            ? "للمساعدة في الحساب تواصل مع العيادة."
            : "Contact the clinic for account assistance."}
        </p>
      </Card>
    </div>
  );
}
function Register({
  clinic,
  onDone,
}: {
  clinic: Row;
  onDone: (result?: any) => void;
}) {
  const { t, lang } = useApp();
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
      <button onClick={onDone}>
        <ArrowRight size={16} />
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
            key={step}
            submitLabel={t("continue")}
            reset={false}
            onSubmit={async (v) => {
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
                  name="username"
                  label={t("username")}
                  required
                  defaultValue={entry.username}
                />
                <Field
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
                      checked={accepted.includes(p.id)}
                      onChange={(e) =>
                        setAccepted(
                          e.target.checked
                            ? [...accepted, p.id]
                            : accepted.filter((id) => id !== p.id),
                        )
                      }
                    />
                    {t("policyAccept")}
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
export function PasswordChange({ onDone }: { onDone: (data: any) => void }) {
  const { t, actor } = useApp();
  return (
    <Card title={t("changePassword")}>
      <CommandForm
        onSubmit={async (v) => {
          const result = await api(
            `/${actor!.portal}/auth/change-password`,
            "POST",
            { currentPassword: v.currentPassword, password: v.newPassword },
          );
          onDone(result);
        }}
      >
        {!actor?.mustChangePassword && (
          <Field
            name="currentPassword"
            label={t("currentPassword")}
            type="password"
            required
          />
        )}
        <Field
          name="newPassword"
          label={t("newPassword")}
          type="password"
          required
          help="12+"
        />
      </CommandForm>
    </Card>
  );
}
export function Setup({
  onDone,
  development = false,
}: {
  onDone: (result: any) => void;
  development?: boolean;
}) {
  const { t, lang } = useApp();
  const [days, setDays] = useState(() => workingDays());
  const [phones, setPhones] = useState(() => clinicPhones());
  const [logo, setLogo] = useState("");
  const [token, setToken] = useState("");
  const [visitTypeId] = useState(() => crypto.randomUUID());
  const [capacities, setCapacities] = useState(() => visitCapacityDrafts());
  const initialVisitTypes = [
    { id: visitTypeId, nameAr: "كشف", nameEn: "Consultation", enabled: true },
  ];
  const [requiredVitals, setRequiredVitals] = useState<string[]>([
    "weight",
    "temperature",
  ]);
  return (
    <div className="setup-page">
      <Card>
        <header className="setup-heading">
          <h2>{t("setup")}</h2>
          <p className="muted">
            {lang === "ar"
              ? "أدخل الهوية الحقيقية للعيادة والطبيب والأسعار قبل بدء العمل."
              : "Enter the actual clinic identity, physician and pricing before use."}
          </p>
        </header>
        <CommandForm
          reset={false}
          onSubmit={async (v) => {
            if (!development && !logo)
              throw new Error(
                lang === "ar"
                  ? "ارفع شعار العيادة الفعلي قبل إنشاء النظام"
                  : "Upload the actual clinic logo before setup",
              );
            const contact = clinicContactValue(phones, v.mapsUrl, lang);
            const schedule = weeklyScheduleValue(days, lang);
            return onDone(
              await api("/setup", "POST", {
                token: v.token,
                username: v.username,
                password: v.password,
                doctorName: v.doctorName,
                clinic: {
                  logo: logo || undefined,
                  nameAr: v.nameAr,
                  nameEn: v.nameEn,
                  specialtyAr: v.specialtyAr,
                  specialtyEn: v.specialtyEn,
                  physicianNameAr: v.doctorName,
                  physicianNameEn: v.physicianNameEn,
                  address: v.address,
                  ...contact,
                },
                schedule: {
                  ...schedule,
                  dailyLimits: visitCapacityValue(
                    capacities,
                    days,
                    initialVisitTypes,
                    lang,
                  ),
                  visitTypes: [
                    {
                      id: visitTypeId,
                      nameAr: "كشف",
                      nameEn: "Consultation",
                      durationMinutes: Number(v.duration),
                      urgentDurationMinutes: Number(v.urgentDuration),
                      priceMinor: Math.round(Number(v.price) * 100),
                      urgentPriceMinor: Math.round(Number(v.urgentPrice) * 100),
                      enabled: true,
                    },
                  ],
                },
                vitals: {
                  fields: [
                    {
                      key: "chiefComplaint",
                      nameAr: "الشكوى الرئيسية",
                      nameEn: "Chief complaint",
                      required: true,
                    },
                    ...[
                      {
                        key: "weight",
                        nameAr: "الوزن",
                        nameEn: "Weight",
                        unit: "kg",
                      },
                      {
                        key: "height",
                        nameAr: "الطول",
                        nameEn: "Height",
                        unit: "cm",
                      },
                      {
                        key: "temperature",
                        nameAr: "الحرارة",
                        nameEn: "Temperature",
                        unit: "°C",
                      },
                      {
                        key: "headCircumference",
                        nameAr: "محيط الرأس",
                        nameEn: "Head circumference",
                        unit: "cm",
                      },
                    ].map((field) => ({
                      ...field,
                      required: requiredVitals.includes(field.key),
                    })),
                  ],
                },
              }),
            );
          }}
        >
          <Field
            name="token"
            onValue={setToken}
            label={lang === "ar" ? "رمز الإعداد المحلي" : "Local setup token"}
          />
          <div className="wide setup-branding">
            <LogoUpload setup token={token} onUploaded={setLogo} />
            {logo && (
              <img
                className="clinic-logo"
                src={logo}
                alt={lang === "ar" ? "الشعار المرفوع" : "Uploaded clinic logo"}
              />
            )}
          </div>
          <Field name="nameAr" label={t("clinicNameAr")} required />
          <Field name="nameEn" label={t("clinicNameEn")} required />
          <ClinicSpecialtyFields required />
          <Field name="doctorName" label={t("physicianNameAr")} required />
          <Field name="physicianNameEn" label={t("physicianNameEn")} required />
          <ClinicContactFields phones={phones} onPhonesChange={setPhones} />
          <WeeklyHoursEditor days={days} onChange={setDays} />
          <WeeklyVisitCapacityEditor
            days={days}
            visitTypes={initialVisitTypes}
            capacities={capacities}
            onChange={setCapacities}
          />
          <div className="wide">
            <p>
              {lang === "ar"
                ? "القياسات المطلوبة قبل دخول الغرفة (الشكوى مطلوبة دائماً)"
                : "Required intake measurements (chief complaint is always required)"}
            </p>
            <div className="check-row">
              {["weight", "height", "temperature", "headCircumference"].map(
                (key) => (
                  <label className="check" key={key}>
                    <input
                      type="checkbox"
                      checked={requiredVitals.includes(key)}
                      onChange={(e) =>
                        setRequiredVitals(
                          e.target.checked
                            ? [...requiredVitals, key]
                            : requiredVitals.filter((x) => x !== key),
                        )
                      }
                    />
                    {t(key)}
                  </label>
                ),
              )}
            </div>
          </div>
          <div className="wide divider">
            {lang === "ar"
              ? "نوع الزيارة الأول: كشف"
              : "First visit type: Consultation"}
          </div>
          <Field
            name="duration"
            label={
              lang === "ar"
                ? "مدة الكشف (بالدقائق)"
                : "Consultation duration (minutes)"
            }
            type="number"
            min={5}
            required
          />
          <Field
            name="urgentDuration"
            label={
              lang === "ar"
                ? "مدة الكشف العاجل (بالدقائق)"
                : "Urgent consultation duration (minutes)"
            }
            type="number"
            min={5}
            required
          />
          <Field
            name="price"
            label={
              lang === "ar" ? "أجر الكشف (بالجنيه)" : "Consultation fee (EGP)"
            }
            type="number"
            min={0}
            step="0.01"
            required
          />
          <Field
            name="urgentPrice"
            label={
              lang === "ar"
                ? "أجر الكشف العاجل (بالجنيه)"
                : "Urgent consultation fee (EGP)"
            }
            type="number"
            min={0}
            step="0.01"
            required
          />
          <div className="wide divider">{t("admin")}</div>
          <Field name="username" label={t("username")} required />
          <Field
            name="password"
            label={t("password")}
            type="password"
            required
          />
        </CommandForm>
      </Card>
    </div>
  );
}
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
      <p className="callout">
        {lang === "ar"
          ? "اقرأ النسخ الحالية ووافق عليها لإتاحة الحجز والسجلات والمدفوعات والمحادثات."
          : "Read and acknowledge the current policies to access booking, records, payments and conversations."}
      </p>
      <State resource={r}>
        <CommandForm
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
                  checked={accepted.includes(policy.id)}
                  onChange={(event) =>
                    setAccepted(
                      event.target.checked
                        ? [...accepted, policy.id]
                        : accepted.filter((id) => id !== policy.id),
                    )
                  }
                />
                {t("policyAccept")}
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
