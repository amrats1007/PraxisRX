import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, IdCard, Phone, UserRound } from "lucide-react";
import { api, ApiError, portalURL, type Row } from "../shared/api";
import { ActionButton } from "../shared/action-button";
import { CredentialCopy } from "../accounts/credentials";
import { validContactPhone } from "../shared/contact-phone-input";
import { fileDateTime } from "../patients/patient-file-date";
import { AdministrationStatus } from "../administration/administration-design";
import { Card, CommandForm, Field, useApp } from "../shared/ui";
import "./guardian-account-create.css";

/** A temporary guardian credential lasts 24 hours (internal/auth/accounts.go). */
const TEMPORARY_CREDENTIAL_HOURS = 24;

type Created = {
  guardian: Row;
  username: string;
  password: string;
  validUntil: string;
};

/** The server's duplicate rules, read from a rejected create. */
function duplicateMatches(error: unknown): Row[] | null {
  if (
    error instanceof ApiError &&
    (error.code === "guardian_identity_exists" ||
      error.code === "guardian_phone_exists") &&
    Array.isArray(error.details?.matches)
  )
    return error.details.matches as Row[];
  return null;
}

/** The fields a rejected create points at, so they are marked invalid. */
function failedFields(error: unknown): readonly string[] {
  if (!(error instanceof ApiError)) return [];
  if (error.code === "guardian_identity_exists") return ["identity"];
  if (error.code === "guardian_phone_exists") return ["phone"];
  if (error.code === "username_unavailable") return ["username"];
  return [];
}

/** Where the guardian signs in: the clinic's public guardian address when one
 * is configured, else this server's own guardian portal. */
function guardianSignInAddress(clinic?: Row | null) {
  const origin = String(clinic?.guardianOrigin || "").trim();
  try {
    if (origin) return new URL("/guardian", origin).href;
  } catch {
    // Fall through to this server's address.
  }
  return new URL(
    clinic ? portalURL(clinic, "guardian") : "/guardian",
    window.location.origin,
  ).href;
}

/**
 * Creates a guardian portal account at the clinic in two steps: the details
 * (checked live for an existing account with the same ID number or phone),
 * then the one-time sign-in details with the next actions.
 */
export function ProvisionGuardian({
  active = true,
  actionsTarget,
  onCancel,
  onLink,
  onOpenExisting,
  clinic,
  variant = "card",
}: {
  active?: boolean;
  actionsTarget?: HTMLElement | null;
  onCancel?: () => void;
  onLink?: (guardian: Row) => void;
  /** Opens an existing account found by the duplicate check. */
  onOpenExisting?: (guardian: Row) => void;
  clinic?: Row | null;
  variant?: "card" | "modal";
} = {}) {
  const { t, lang, actor } = useApp();
  const ar = lang === "ar";
  const [created, setCreated] = useState<Created | null>(null);
  const [credentialsShown, setCredentialsShown] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [phone, setPhone] = useState("");
  const [identity, setIdentity] = useState("");
  const [matches, setMatches] = useState<Row[]>([]);
  const [sharedPhone, setSharedPhone] = useState(false);
  const credentialPanel = useRef<HTMLDivElement>(null);
  const visibility = useRef({ active, epoch: 0 });
  if (visibility.current.active !== active)
    visibility.current = { active, epoch: visibility.current.epoch + 1 };
  // Leaving the view hides a one-time credential for good.
  useEffect(() => {
    if (!active) setCredentialsShown(false);
  }, [active]);
  useEffect(() => {
    if (variant === "modal" && active && created && credentialsShown)
      credentialPanel.current?.focus();
  }, [active, created, credentialsShown, variant]);

  // Look for an existing account with the same ID number or phone while the
  // details are typed; the server enforces the same rules on create.
  const lookupPhone = validContactPhone(phone) ? phone.trim() : "";
  const lookupIdentity = identity.trim().length >= 4 ? identity.trim() : "";
  useEffect(() => {
    if (created) return;
    if (!lookupPhone && !lookupIdentity) {
      setMatches([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({
        view: "matches",
        phone: lookupPhone,
        identity: lookupIdentity,
      });
      api<Row[]>(
        "/staff/guardians?" + query.toString(),
        "GET",
        undefined,
        undefined,
        undefined,
        { signal: controller.signal, background: true },
      )
        .then((rows) => setMatches(Array.isArray(rows) ? rows : []))
        .catch(() => {
          // A failed check never blocks; the server checks again on create.
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [lookupPhone, lookupIdentity, created]);
  const phoneMatchesKey = matches
    .filter((m) => m.field === "phone")
    .map((m) => m.id)
    .join(",");
  // A new set of phone matches needs a new confirmation.
  useEffect(() => setSharedPhone(false), [phoneMatchesKey]);

  if (!actor?.permissions.some((p) => p === "*" || p === "guardians.create"))
    return null;

  const identityMatches = matches.filter((m) => m.field === "identity");
  const phoneMatches = matches.filter((m) => m.field === "phone");
  const blocked =
    identityMatches.length > 0 || (phoneMatches.length > 0 && !sharedPhone);

  const startAnother = () => {
    setCreated(null);
    setCredentialsShown(false);
    setMatches([]);
    setPhone("");
    setIdentity("");
    setSharedPhone(false);
    setFormKey((key) => key + 1);
  };

  const printCredentials = () => {
    if (!created) return;
    const win = window.open("", "_blank", "width=640,height=640");
    if (!win) return;
    const doc = win.document;
    doc.title = ar ? "بيانات دخول بوابة ولي الأمر" : "Guardian Portal Sign-in";
    doc.documentElement.lang = lang;
    doc.documentElement.dir = ar ? "rtl" : "ltr";
    const style = doc.createElement("style");
    style.textContent =
      "body{font-family:system-ui,sans-serif;margin:32px;color:#111}" +
      "h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;font-weight:500;margin:0 0 24px;color:#444}" +
      "dl{display:grid;grid-template-columns:max-content 1fr;gap:12px 20px;font-size:18px;margin:0 0 24px}" +
      "dt{color:#555}dd{margin:0;font-weight:600}bdi{font-family:ui-monospace,monospace}" +
      "ol{font-size:15px;line-height:1.7;padding-inline-start:20px}";
    doc.head.appendChild(style);
    const add = (tag: string, text: string, parent: HTMLElement = doc.body) => {
      const node = doc.createElement(tag);
      node.textContent = text;
      parent.appendChild(node);
      return node;
    };
    add(
      "h1",
      String(clinic?.name || "") ||
        (ar ? "بوابة ولي الأمر" : "Guardian Portal"),
    );
    add(
      "h2",
      (ar ? "بيانات دخول ولي الأمر: " : "Guardian sign-in details: ") +
        String(created.guardian.name || ""),
    );
    const list = doc.createElement("dl");
    for (const [label, value, code] of [
      [
        ar ? "عنوان الدخول" : "Sign-in Address",
        guardianSignInAddress(clinic),
        true,
      ],
      [t("username"), created.username, true],
      [
        ar ? "كلمة المرور المؤقتة" : "Temporary Password",
        created.password,
        true,
      ],
      [ar ? "صالحة حتى" : "Valid Until", created.validUntil, false],
    ] as const) {
      add("dt", label, list);
      const dd = add("dd", "", list);
      const text = doc.createElement(code ? "bdi" : "span");
      if (code) text.setAttribute("dir", "ltr");
      text.textContent = value;
      dd.appendChild(text);
    }
    doc.body.appendChild(list);
    const steps = doc.createElement("ol");
    for (const step of ar
      ? [
          "افتح عنوان الدخول وسجّل الدخول باسم المستخدم وكلمة المرور المؤقتة.",
          "اختر كلمة مرور جديدة خاصة بك؛ كلمة المرور المؤقتة تُستخدم مرة واحدة فقط.",
          "إذا انتهت صلاحيتها، اطلب من الاستقبال إصدار بيانات دخول جديدة.",
        ]
      : [
          "Open the sign-in address and sign in with the username and temporary password.",
          "Choose your own new password; the temporary password works only once.",
          "If it expires, ask the reception desk to issue new sign-in details.",
        ])
      add("li", step, steps);
    doc.body.appendChild(steps);
    win.focus();
    win.print();
  };

  const linkLabel = ar ? "ربط طفل بهذا الحساب" : "Link a Child to This Account";
  const successActions = created && (
    <div className="form-actions portal-guardian-created-actions">
      {onLink && (
        <ActionButton
          action="continue"
          type="button"
          primary
          className="portal-guardian-link-created"
          onClick={() => {
            setCredentialsShown(false);
            onLink(created.guardian);
          }}
        >
          {linkLabel}
        </ActionButton>
      )}
      <ActionButton action="register" type="button" onClick={startAnother}>
        {ar ? "إنشاء حساب آخر" : "Create Another Account"}
      </ActionButton>
      {onCancel && (
        <ActionButton action="close" type="button" onClick={onCancel}>
          {ar ? "تم" : "Done"}
        </ActionButton>
      )}
    </div>
  );

  const success = created && (
    <section
      className="portal-guardian-created"
      aria-label={ar ? "تم إنشاء الحساب" : "Account Created"}
    >
      <p className="portal-guardian-created-heading" role="status">
        <CircleCheck size={20} aria-hidden="true" />
        <span>
          {ar ? "تم إنشاء حساب " : "Account created for "}
          <bdi dir="auto">{String(created.guardian.name || "")}</bdi>
        </span>
      </p>
      {credentialsShown && active ? (
        <div
          className="callout portal-guardian-created-credentials"
          ref={credentialPanel}
          tabIndex={variant === "modal" ? -1 : undefined}
        >
          <h3>{ar ? "بيانات الدخول المؤقتة" : "Temporary Sign-in Details"}</h3>
          <dl className="portal-guardian-credential-list">
            <dt>{t("username")}</dt>
            <dd>
              <bdi dir="ltr">{created.username}</bdi>
            </dd>
            <dt>{ar ? "كلمة المرور المؤقتة" : "Temporary Password"}</dt>
            <dd>
              <bdi dir="ltr">{created.password}</bdi>
            </dd>
            <dt>{ar ? "صالحة حتى" : "Valid Until"}</dt>
            <dd>{created.validUntil}</dd>
          </dl>
          <p>
            {ar
              ? "تُعرض هذه البيانات مرة واحدة فقط. سلّمها لولي الأمر مطبوعة أو انسخها؛ سيُطلب منه اختيار كلمة مرور جديدة عند أول دخول."
              : "These details are shown only once. Print or copy them for the guardian; they must choose a new password at first sign-in."}
          </p>
          <div className="row-actions">
            <CredentialCopy
              username={created.username}
              password={created.password}
            />
            <ActionButton
              action="print"
              type="button"
              onClick={printCredentials}
            >
              {t("print")}
            </ActionButton>
          </div>
        </div>
      ) : (
        <p className="callout">
          {ar
            ? "أُخفيت بيانات الدخول المؤقتة. عند الحاجة أصدر بيانات جديدة من استعادة دخول ولي الأمر."
            : "The temporary sign-in details are hidden. Issue new ones from Guardian Account Access Recovery when needed."}
        </p>
      )}
      {!actionsTarget && successActions}
    </section>
  );

  const matchList = (rows: Row[]) => (
    <ul className="portal-guardian-matches">
      {rows.map((match) => {
        const inactive = match.active === false || match.active === 0;
        return (
          <li key={match.id}>
            <UserRound size={18} aria-hidden="true" />
            <span className="portal-guardian-match-details">
              <strong>
                <bdi dir="auto">{String(match.name || "")}</bdi>
              </strong>
              <span className="portal-guardian-badges">
                {match.identity && (
                  <AdministrationStatus showDot={false}>
                    <IdCard size={14} aria-hidden="true" />
                    <span className="visually-hidden">
                      {ar ? "الهوية" : "ID"}
                    </span>
                    <bdi dir="ltr">{String(match.identity)}</bdi>
                  </AdministrationStatus>
                )}
                {match.phone && (
                  <AdministrationStatus showDot={false}>
                    <Phone size={14} aria-hidden="true" />
                    <span className="visually-hidden">
                      {ar ? "الهاتف" : "Phone"}
                    </span>
                    <bdi dir="ltr">{String(match.phone)}</bdi>
                  </AdministrationStatus>
                )}
                {inactive && (
                  <AdministrationStatus tone="danger">
                    {ar ? "غير نشط" : "Inactive"}
                  </AdministrationStatus>
                )}
              </span>
            </span>
            {onOpenExisting && (
              <ActionButton
                action="open"
                type="button"
                aria-label={`${ar ? "فتح حساب" : "Open Account of"} ${match.name}`}
                onClick={() => onOpenExisting(match)}
              >
                {ar ? "فتح الحساب" : "Open Account"}
              </ActionButton>
            )}
          </li>
        );
      })}
    </ul>
  );

  const form = !created && (
    <CommandForm
      key={formKey}
      actionsTarget={actionsTarget}
      onCancel={onCancel}
      showCancel={!!onCancel}
      submitAction={variant === "modal" ? "register" : "save"}
      submitLabel={ar ? "إنشاء حساب ولي أمر" : "Create Guardian Account"}
      submitDisabled={blocked}
      errorFields={failedFields}
      onDraft={(v) => {
        setPhone(v.phone || "");
        setIdentity(v.identity || "");
      }}
      onSubmit={async (v) => {
        const epoch = visibility.current.epoch;
        let result: Row;
        try {
          result = await api("/staff/guardian-accounts", "POST", {
            name: v.name,
            phone: v.phone,
            identity: v.identity,
            address: v.address,
            username: v.username || undefined,
            ...(sharedPhone && phoneMatches.length
              ? { allowSharedPhone: true }
              : {}),
          });
        } catch (error) {
          const found = duplicateMatches(error);
          if (found) setMatches(found);
          throw error;
        }
        const username = String(result.user?.username || result.username || "");
        setCreated({
          guardian: { ...v, ...result.user, active: true },
          username,
          password: String(result.temporaryPassword || ""),
          validUntil: fileDateTime(
            new Date(
              Date.now() + TEMPORARY_CREDENTIAL_HOURS * 3600_000,
            ).toISOString(),
            lang,
          ),
        });
        // A response that arrives after the view was left stays hidden.
        setCredentialsShown(
          visibility.current.active && visibility.current.epoch === epoch,
        );
      }}
    >
      <Field name="name" label={t("name")} required />
      <Field name="phone" label={t("phone")} type="tel" required />
      <Field name="identity" label={t("identity")} required />
      <Field name="address" label={t("address")} required />
      <Field
        name="username"
        label={t("username")}
        autoComplete="off"
        help={
          ar
            ? "اختياري؛ إن تركته فارغاً يصبح رقم الهاتف اسم المستخدم (مثل 01012345678)."
            : "Optional; when left empty, the phone number becomes the username (for example 01012345678)."
        }
      />
      {identityMatches.length > 0 && (
        <div
          className="wide portal-guardian-duplicate"
          role="alert"
          data-duplicate="identity"
        >
          <p className="callout warning">
            {ar
              ? "يوجد حساب ولي أمر بنفس رقم الهوية. افتح الحساب الموجود بدلاً من إنشاء حساب مكرر."
              : "A guardian account with this ID number already exists. Open the existing account instead of creating a duplicate."}
          </p>
          {matchList(identityMatches)}
        </div>
      )}
      {identityMatches.length === 0 && phoneMatches.length > 0 && (
        <div
          className="wide portal-guardian-duplicate"
          role="alert"
          data-duplicate="phone"
        >
          <p className="callout warning">
            {ar
              ? "رقم الهاتف مسجّل لحساب ولي أمر آخر. إن كان الشخص نفسه فافتح حسابه؛ وإن كان فرداً آخر من الأسرة يشارك الرقم فأكّد ذلك للمتابعة."
              : "This phone number is on another guardian account. If it is the same person, open their account; if another family member shares the number, confirm it to continue."}
          </p>
          {matchList(phoneMatches)}
          <label className="check">
            <input
              type="checkbox"
              checked={sharedPhone}
              onChange={(event) => setSharedPhone(event.target.checked)}
            />
            <span>
              {ar
                ? "هذا شخص مختلف يشارك رقم الهاتف نفسه"
                : "This is a different person who shares this phone number"}
            </span>
          </label>
        </div>
      )}
    </CommandForm>
  );

  const content = (
    <>
      {variant !== "modal" && !created && (
        <p className="muted">
          {ar
            ? "إنشاء الحساب لا يربطه بأي طفل تلقائيًا."
            : "Creating an account does not automatically link a child."}
        </p>
      )}
      {form}
      {success}
      {actionsTarget && successActions
        ? createPortal(successActions, actionsTarget)
        : null}
    </>
  );
  if (variant === "modal") return content;
  return (
    <Card
      title={
        ar
          ? "إنشاء حساب ولي أمر في العيادة"
          : "Create Guardian Account at the Clinic"
      }
    >
      {content}
    </Card>
  );
}
