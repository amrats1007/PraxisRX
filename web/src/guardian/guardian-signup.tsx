import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CircleCheck,
  Eye,
  EyeOff,
  FileText,
  UserPlus,
  Users,
} from "lucide-react";
import { api, ApiError, type Row } from "../shared/api";
import { ActionButton } from "../shared/action-button";
import { validContactPhone } from "../shared/contact-phone-input";
import { RequiredMark } from "../shared/required-mark";
import { policySelection } from "./guardian-policy-selection";
import { CommandForm, Field, State, useApp, useResource } from "../shared/ui";
import "./guardian-signup.css";

/** Mirrors validUsername in internal/auth/auth.go. */
const USERNAME_PATTERN = /^[A-Za-z0-9_.@+-]{3,100}$/;
/** Mirrors HashPassword in internal/auth/auth.go. */
const PASSWORD_MIN = 6;

type SummaryItem = [string, string, boolean?];

/**
 * Review details laid out two per row. An item whose label or value is too
 * wide for half the row (and the item it would have paired with) takes a
 * full row instead, so values never squeeze or leave an empty cell.
 */
function SummaryList({ items }: { items: SummaryItem[] }) {
  const listRef = useRef<HTMLDListElement>(null);
  const [full, setFull] = useState<boolean[]>([]);
  const signature = items
    .map(([label, value]) => `${label}\0${value}`)
    .join("\n");

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      list.classList.add("measuring");
      const half = (list.clientWidth - 1) / 2;
      const fits = Array.from(list.children).map((child) => {
        const row = child as HTMLElement;
        const style = getComputedStyle(row);
        const pad =
          parseFloat(style.paddingInlineStart) +
          parseFloat(style.paddingInlineEnd);
        const dt = row.querySelector("dt");
        const dd = row.querySelector("dd");
        // In measuring mode dt/dd are max-content wide, so their box width is
        // the text's natural width (scrollWidth never drops below the cell).
        const text = Math.max(
          dt?.getBoundingClientRect().width ?? 0,
          dd?.getBoundingClientRect().width ?? 0,
        );
        return text + pad <= half;
      });
      list.classList.remove("measuring");
      const next: boolean[] = [];
      for (let i = 0; i < fits.length; i++) {
        if (fits[i] && i + 1 < fits.length && fits[i + 1]) {
          next.push(false, false);
          i++;
        } else {
          next.push(true);
        }
      }
      setFull((prev) =>
        prev.length === next.length && prev.every((v, i) => v === next[i])
          ? prev
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [signature]);

  return (
    <dl ref={listRef}>
      {items.map(([label, value, ltr], index) => (
        <div key={label} className={full[index] ? "full" : undefined}>
          <dt>{label}</dt>
          <dd>{ltr ? <bdi dir="ltr">{value}</bdi> : <bdi>{value}</bdi>}</dd>
        </div>
      ))}
    </dl>
  );
}

type Entry = {
  name: string;
  phone: string;
  identity: string;
  address: string;
  username: string;
  password: string;
  confirm: string;
};
const emptyEntry: Entry = {
  name: "",
  phone: "",
  identity: "",
  address: "",
  username: "",
  password: "",
  confirm: "",
};

/** A step's own validation failure, pointing at the fields to correct. */
class StepError extends Error {
  constructor(
    message: string,
    public fields: string[],
  ) {
    super(message);
  }
}

function failedFields(error: unknown): string[] {
  if (error instanceof StepError) return error.fields;
  if (error instanceof ApiError) {
    if (Array.isArray(error.details?.fields)) return error.details.fields;
    if (error.code === "password_strength") return ["password"];
  }
  return [];
}

/** 0 empty, 1 too short, 2 acceptable, 3 strong. */
function passwordStrength(password: string) {
  if (!password) return 0;
  if ([...password].length < PASSWORD_MIN) return 1;
  const variety = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) =>
    re.test(password),
  ).length;
  return [...password].length >= 16 || variety >= 3 ? 3 : 2;
}

/**
 * Public guardian sign-up, shown in place of the sign-in card on the guardian
 * portal page: three steps (details, sign-in, review and policies) and a
 * welcome screen. The server validates identity format and username
 * availability. The clinic verifies identity during an in-person link.
 */
export function GuardianSignUp({ onDone }: { onDone: (result?: any) => void }) {
  const { t, lang } = useApp();
  const ar = lang === "ar";
  const [step, setStep] = useState(0);
  const [entry, setEntry] = useState<Entry>(emptyEntry);
  const [accepted, setAccepted] = useState<string[]>([]);
  const [shown, setShown] = useState({ password: false, confirm: false });
  const [carried, setCarried] = useState<{
    step: number;
    message: string;
    fields: string[];
  } | null>(null);
  const [created, setCreated] = useState<any>(null);
  const policies = useResource<Row[]>("/public/policies");
  // Only the policies the clinic requires at sign-up are shown and accepted.
  const { policies: chosenPolicies, complete: policiesComplete } =
    policySelection(policies.data || [], lang);
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const set = (patch: Partial<Entry>) =>
    setEntry((current) => ({ ...current, ...patch }));

  // Each new step starts at its heading so screen readers announce it and the
  // page is scrolled back to the form on phones.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const card = panel.current?.closest(".card") || panel.current;
    if (card && card.getBoundingClientRect().top < 0)
      card.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [step, created]);

  // An error found on submit that belongs to an earlier step marks its field.
  useEffect(() => {
    if (!carried || carried.step !== step) return;
    const frame = requestAnimationFrame(() => {
      for (const [index, name] of carried.fields.entries()) {
        const control = panel.current?.querySelector<HTMLElement>(
          `[name="${name}"]`,
        );
        if (!control) continue;
        control.setAttribute("aria-invalid", "true");
        control.addEventListener(
          "input",
          () => control.removeAttribute("aria-invalid"),
          { once: true },
        );
        if (index === 0) control.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [carried, step]);

  const BackArrow = ar ? ArrowRight : ArrowLeft;
  const steps = [
    { title: ar ? "بيانات ولي الأمر" : "Guardian Information" },
    { title: ar ? "بيانات الدخول" : "Sign-in Details" },
    { title: ar ? "المراجعة والموافقة" : "Review and Confirm" },
  ];

  const check = (body: Record<string, string>) =>
    api("/guardian/auth/register/check", "POST", body);

  const carriedFor = (index: number) =>
    carried && carried.step === index ? (
      <p className="callout error wide guardian-signup-carried" role="alert">
        {carried.message}
      </p>
    ) : null;

  const previous = (
    <ActionButton
      type="button"
      action="continue"
      icon={<ArrowLeft size={16} aria-hidden="true" />}
      className="guardian-signup-previous"
      onClick={() => {
        setCarried(null);
        setStep(step - 1);
      }}
    >
      {ar ? "السابق" : "Previous"}
    </ActionButton>
  );

  const detailsStep = (
    <CommandForm
      key="details"
      notifySuccess={false}
      reset={false}
      errorMode="inline"
      submitAction="continue"
      submitLabel={t("continue")}
      errorFields={failedFields}
      className="guardian-signup-form"
      onSubmit={async (v) => {
        setCarried(null);
        const next = {
          name: v.name.trim(),
          phone: v.phone.trim(),
          identity: v.identity.trim(),
          address: v.address.trim(),
        };
        set(next);
        if (!validContactPhone(next.phone))
          throw new StepError(
            ar
              ? "أدخل رقم هاتف صحيحًا من 8 إلى 15 رقمًا."
              : "Enter a valid phone number of 8 to 15 digits.",
            ["phone"],
          );
        await check({ identity: next.identity });
        setStep(1);
      }}
    >
      {carriedFor(0)}
      <Field
        name="name"
        label={ar ? "الاسم الكامل" : "Full Name"}
        autoComplete="name"
        maxLength={128}
        required
        defaultValue={entry.name}
        help={ar ? "كما هو مكتوب في بطاقة الهوية." : "As written on your ID."}
      />
      <Field
        name="phone"
        label={ar ? "رقم الهاتف المحمول" : "Mobile Number"}
        type="tel"
        autoComplete="tel"
        maxLength={32}
        required
        defaultValue={entry.phone}
        help={
          ar
            ? "تتواصل معك العيادة على هذا الرقم."
            : "The clinic contacts you on this number."
        }
      />
      <Field
        name="identity"
        label={t("identity")}
        autoComplete="off"
        maxLength={96}
        required
        defaultValue={entry.identity}
        help={
          ar
            ? "يتحقق به فريق العيادة من هويتك عند ربط أطفالك بحسابك."
            : "The clinic team uses it to confirm who you are when linking your children."
        }
      />
      <Field
        name="address"
        label={t("address")}
        autoComplete="street-address"
        maxLength={256}
        required
        defaultValue={entry.address}
      />
    </CommandForm>
  );

  const strength = passwordStrength(entry.password);
  const longEnough = [...entry.password].length >= PASSWORD_MIN;
  const matches = !!entry.confirm && entry.password === entry.confirm;

  /** Password input with an eye button that shows or hides what was typed. */
  const secretField = (name: "password" | "confirm", label: string) => {
    const visible = shown[name];
    const Icon = visible ? EyeOff : Eye;
    return (
      <div className="guardian-signup-secret">
        <Field
          name={name}
          label={label}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          dir="ltr"
          required
          value={entry[name]}
          onValue={(value) => set({ [name]: value })}
        />
        <button
          type="button"
          className="guardian-signup-reveal"
          aria-label={
            visible
              ? ar
                ? `إخفاء ${label}`
                : `Hide ${label}`
              : ar
                ? `إظهار ${label}`
                : `Show ${label}`
          }
          aria-pressed={visible}
          onClick={() => setShown({ ...shown, [name]: !visible })}
        >
          <Icon size={18} aria-hidden="true" />
        </button>
      </div>
    );
  };

  const accountStep = (
    <CommandForm
      key="account"
      notifySuccess={false}
      reset={false}
      errorMode="inline"
      submitAction="continue"
      submitLabel={t("continue")}
      errorFields={failedFields}
      actionControls={previous}
      className="guardian-signup-form"
      onSubmit={async (v) => {
        setCarried(null);
        const username = v.username.trim();
        set({ username });
        if (!USERNAME_PATTERN.test(username))
          throw new StepError(
            ar
              ? "اسم المستخدم من 3 أحرف على الأقل بالإنجليزية أو أرقام أو الرموز . _ - @ + بدون مسافات."
              : "Use at least 3 English letters, digits or the symbols . _ - @ + with no spaces for the username.",
            ["username"],
          );
        if (!longEnough)
          throw new StepError(
            ar
              ? `كلمة المرور يجب أن تكون ${PASSWORD_MIN} أحرف على الأقل.`
              : `Password must contain at least ${PASSWORD_MIN} characters.`,
            ["password"],
          );
        if (!matches)
          throw new StepError(
            ar ? "كلمتا المرور غير متطابقتين." : "Passwords do not match.",
            ["confirm"],
          );
        await check({ username });
        setStep(2);
      }}
    >
      {carriedFor(1)}
      <Field
        name="username"
        label={t("username")}
        autoComplete="username"
        dir="ltr"
        required
        value={entry.username}
        onValue={(username) => set({ username })}
        help={
          ar
            ? "أحرف إنجليزية أو أرقام أو . _ - @ + بدون مسافات."
            : "English letters, digits or . _ - @ + with no spaces."
        }
      />
      {secretField("password", t("password"))}
      {secretField("confirm", ar ? "تأكيد كلمة المرور" : "Confirm Password")}
      <div className="wide guardian-signup-password">
        <div
          className="guardian-signup-meter"
          data-strength={strength}
          aria-hidden="true"
        >
          <span />
          <span />
          <span />
        </div>
        <ul aria-live="polite">
          <li className={longEnough ? "met" : ""}>
            <Check size={15} aria-hidden="true" />
            {ar
              ? `${PASSWORD_MIN} أحرف على الأقل`
              : `At least ${PASSWORD_MIN} characters`}
          </li>
          <li className={matches ? "met" : ""}>
            <Check size={15} aria-hidden="true" />
            {ar ? "كلمتا المرور متطابقتان" : "Both passwords match"}
          </li>
        </ul>
      </div>
    </CommandForm>
  );

  const summary: SummaryItem[] = [
    [ar ? "الاسم الكامل" : "Full Name", entry.name],
    [ar ? "رقم الهاتف المحمول" : "Mobile Number", entry.phone, true],
    [t("identity"), entry.identity, true],
    [t("address"), entry.address],
    [t("username"), entry.username, true],
  ];
  const acceptedCount = chosenPolicies.filter((p) =>
    accepted.includes(p.id),
  ).length;

  const reviewStep = (
    <State resource={policies}>
      <CommandForm
        key="review"
        notifySuccess={false}
        reset={false}
        errorMode="inline"
        submitAction="register"
        submitLabel={t("register")}
        actionControls={previous}
        className="guardian-signup-form"
        onSubmit={async () => {
          if (
            !policiesComplete ||
            chosenPolicies.some((p) => !accepted.includes(p.id))
          )
            throw new Error(
              ar
                ? "يرجى قراءة جميع السياسات والموافقة عليها"
                : "Please read and accept every policy",
            );
          try {
            const result = await api("/guardian/auth/register", "POST", {
              name: entry.name,
              username: entry.username,
              phone: entry.phone,
              identity: entry.identity,
              address: entry.address,
              password: entry.password,
              policyIds: chosenPolicies.map((policy) => policy.id),
            });
            setEntry((current) => ({ ...current, password: "", confirm: "" }));
            setCreated(result);
          } catch (error) {
            const fields = failedFields(error);
            const target = fields.some((f) =>
              ["name", "phone", "identity", "address"].includes(f),
            )
              ? 0
              : fields.some((f) => ["username", "password"].includes(f))
                ? 1
                : -1;
            if (target < 0) {
              if (
                error instanceof ApiError &&
                error.code === "policy_acknowledgement_required"
              ) {
                setAccepted([]);
                policies.reload();
              }
              throw error;
            }
            setCarried({
              step: target,
              message: (error as Error).message,
              fields,
            });
            setStep(target);
          }
        }}
      >
        <section
          className="wide guardian-signup-summary"
          aria-labelledby="guardian-signup-summary-title"
        >
          <h3 id="guardian-signup-summary-title">
            {ar ? "بياناتك" : "Your Details"}
          </h3>
          <SummaryList items={summary} />
        </section>
        {(!policiesComplete || chosenPolicies.length > 0) && (
          <section
            className="wide guardian-signup-policies"
            aria-labelledby="guardian-signup-policies-title"
          >
            <div className="guardian-signup-policies-heading">
              <h3 id="guardian-signup-policies-title">
                {ar ? "سياسات العيادة" : "Clinic Policies"}
              </h3>
              {policiesComplete && (
                <span
                  className={
                    acceptedCount === chosenPolicies.length
                      ? "guardian-signup-count done"
                      : "guardian-signup-count"
                  }
                >
                  {ar
                    ? `تمت الموافقة على ${acceptedCount} من ${chosenPolicies.length}`
                    : `${acceptedCount} of ${chosenPolicies.length} accepted`}
                </span>
              )}
            </div>
            {chosenPolicies.map((policy) => {
              const isAccepted = accepted.includes(policy.id);
              return (
                <div
                  className={
                    isAccepted
                      ? "policy-block guardian-signup-policy accepted"
                      : "policy-block guardian-signup-policy"
                  }
                  key={policy.id}
                >
                  <details>
                    <summary>
                      <FileText size={18} aria-hidden="true" />
                      <span className="guardian-signup-policy-title">
                        {policy.title}
                        <small>
                          {t("version")} {policy.version}
                        </small>
                      </span>
                      <span className="guardian-signup-policy-read">
                        {ar ? "قراءة" : "Read"}
                      </span>
                    </summary>
                    <p
                      className="policy-text"
                      lang={policy.language}
                      dir={policy.language === "ar" ? "rtl" : "ltr"}
                    >
                      {policy.content}
                    </p>
                  </details>
                  <label className="check">
                    <input
                      type="checkbox"
                      aria-required="true"
                      aria-label={`${t("policyAccept")}: ${policy.title}`}
                      checked={isAccepted}
                      onChange={(event) =>
                        setAccepted((current) =>
                          event.target.checked
                            ? [...current, policy.id]
                            : current.filter((id) => id !== policy.id),
                        )
                      }
                    />
                    <span>
                      {t("policyAccept")}
                      <RequiredMark />
                    </span>
                  </label>
                </div>
              );
            })}
            {!policiesComplete && (
              <p className="callout error">
                {ar
                  ? "لم تنشر العيادة السياسات المطلوبة بعد. تواصل مع فريق العيادة."
                  : "The required policies have not been published. Contact the clinic."}
              </p>
            )}
          </section>
        )}
      </CommandForm>
    </State>
  );

  const welcome = created && (
    <div className="guardian-signup-welcome" role="status">
      <span className="guardian-signup-welcome-icon">
        <CircleCheck size={34} aria-hidden="true" />
      </span>
      <h2 ref={heading} tabIndex={-1}>
        {ar ? "تم إنشاء حسابك" : "Your Account Is Ready"}
      </h2>
      <p>
        {ar ? "أهلًا " : "Welcome, "}
        <bdi>{entry.name}</bdi>
        {ar
          ? ". يمكنك الدخول لاحقًا باسم المستخدم "
          : ". Next time, sign in with the username "}
        <bdi dir="ltr" className="guardian-signup-username-value">
          {entry.username}
        </bdi>
        .
      </p>
      <h3>{ar ? "الخطوات التالية" : "What Happens Next"}</h3>
      <ol className="guardian-signup-next">
        <li>
          <span>
            <Users size={18} aria-hidden="true" />
          </span>
          <div>
            <strong>
              {ar ? "ربط أطفالك بحسابك" : "Your Children Are Linked"}
            </strong>
            <p>
              {ar
                ? "في زيارتك القادمة اعرض بطاقة هويتك في الاستقبال ليربط فريق العيادة أطفالك بحسابك."
                : "At your next visit, show your ID at reception so the clinic team can link your children to your account."}
            </p>
          </div>
        </li>
        <li>
          <span>
            <CalendarDays size={18} aria-hidden="true" />
          </span>
          <div>
            <strong>
              {ar ? "المواعيد والسجلات" : "Appointments and Records"}
            </strong>
            <p>
              {ar
                ? "بعد الربط تتابع المواعيد والسجل الطبي ونتائج الفحوصات من حسابك."
                : "Once linked, you follow appointments, medical records and test results from your account."}
            </p>
          </div>
        </li>
      </ol>
      <ActionButton
        type="button"
        action="login"
        primary
        className="guardian-signup-enter"
        onClick={() => onDone(created)}
      >
        {ar ? "الدخول إلى حسابي" : "Go to My Account"}
      </ActionButton>
    </div>
  );

  return (
    <div className="guardian-signup" ref={panel}>
      {created ? (
        welcome
      ) : (
        <>
          <div className="portal-login-heading guardian-signup-heading">
            <span className="portal-login-icon">
              <UserPlus size={24} aria-hidden="true" />
            </span>
            <div>
              <h2>{t("register")}</h2>
              <p className="portal-login-intro">
                {ar
                  ? "ثلاث خطوات قصيرة تستغرق دقيقتين تقريبًا."
                  : "Three short steps that take about two minutes."}
              </p>
            </div>
          </div>
          <ol
            className="guardian-signup-steps"
            aria-label={ar ? "خطوات إنشاء الحساب" : "Sign-up Steps"}
          >
            {steps.map((item, index) => {
              const done = index < step;
              const current = index === step;
              return (
                <li
                  key={item.title}
                  className={done ? "done" : current ? "current" : ""}
                  aria-current={current ? "step" : undefined}
                >
                  <span className="guardian-signup-step-mark">
                    {done ? <Check size={15} aria-hidden="true" /> : index + 1}
                  </span>
                  <span className="guardian-signup-step-title">
                    {item.title}
                    {done && (
                      <span className="visually-hidden">
                        {ar ? " (مكتملة)" : " (completed)"}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
          {/* Screen-reader-only step heading: focus lands here on each step. */}
          <h3
            id="guardian-signup-step-title"
            className="visually-hidden"
            ref={heading}
            tabIndex={-1}
          >
            {ar
              ? `الخطوة ${step + 1} من 3: ${steps[step].title}`
              : `Step ${step + 1} of 3: ${steps[step].title}`}
          </h3>
          {step === 0 ? detailsStep : step === 1 ? accountStep : reviewStep}
          <div className="portal-register-prompt guardian-signup-signin">
            <p>{ar ? "لديك حساب بالفعل؟" : "Already have an account?"}</p>
            <button
              type="button"
              className="link-button"
              onClick={() => onDone()}
            >
              <BackArrow size={16} aria-hidden="true" />
              {ar ? "العودة إلى تسجيل الدخول" : "Back to Sign In"}
            </button>
          </div>
          <p className="portal-account-help">
            {ar
              ? "للمساعدة، تواصل مع العيادة؛ ويمكن لفريق الاستقبال إنشاء الحساب لك."
              : "For help, contact the clinic; the reception team can also create the account for you."}
          </p>
        </>
      )}
    </div>
  );
}
