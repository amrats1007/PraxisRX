import { fieldPlaceholder } from "../shared/field-placeholder";
import { useEffect, useRef, useState } from "react";
import {
  Languages,
  LoaderCircle,
  LockKeyhole,
  Moon,
  Save,
  Sun,
  UserRound,
  BriefcaseBusiness,
} from "lucide-react";
import { api, type Row } from "../shared/api";
import { CommandForm, State, useApp, useResource } from "../shared/ui";
import { PhoneInput } from "../shared/contact-phone-input";
import { PasswordChange } from "../shared/auth";
import { staffWorkspaceRole } from "../workspaces/workspace-model";
import { PageHeading } from "../shared/page-heading";
import { AccountAvatar } from "./account-avatar";
import type { Lang } from "../shared/i18n";
import "./account-profile.css";

export function AccountProfile({
  workspace,
  onUpdated,
  onAuthUpdated,
}: {
  workspace: string;
  onUpdated: (profile: Row) => void;
  onAuthUpdated: (result: Row) => void;
}) {
  const { actor, lang } = useApp();
  const ar = lang === "ar";
  const [tab, setTab] = useState("personal");
  const guardian = actor?.portal === "guardian";
  const role = guardian ? "guardian" : staffWorkspaceRole(actor);
  const roleName =
    (ar ? actor?.roleNameAr : actor?.roleNameEn) ||
    {
      guardian: ar ? "ولي الأمر" : "Guardian",
      doctor: ar ? "الطبيب" : "Doctor",
      assistant: ar ? "الاستقبال" : "Reception",
      admin: ar ? "الإدارة" : "Administration",
    }[role];
  const path = guardian ? "/guardian/profile" : "/staff/auth/profile";
  const profile = useResource<Row>(path, "page");
  const name = String(
    (!ar && profile.data?.nameEn) ||
      profile.data?.nameAr ||
      profile.data?.name ||
      actor?.name ||
      "—",
  );
  const initial = Array.from(name.trim())[0];

  return (
    <section
      className="account-profile"
      aria-labelledby="account-profile-title"
    >
      <PageHeading
        id="account-profile-title"
        className="account-profile-heading"
        Icon={UserRound}
        title={ar ? "الملف الشخصي" : "My Profile"}
        description={
          ar
            ? "إدارة بياناتك وإعدادات حسابك."
            : "Manage your details and account settings."
        }
      />
      <div className="account-profile-layout">
        <aside
          className="account-identity"
          aria-label={ar ? "هوية الحساب" : "Account Identity"}
        >
          <AccountAvatar
            avatar={profile.data?.avatar || ""}
            initial={initial}
            path={path}
            writable={!!profile.data && !profile.error}
            onSaved={profile.reload}
          />
          <h2>
            <bdi>{name}</bdi>
          </h2>
          <p className="account-identity-role">{roleName}</p>
          <dl>
            <div>
              <dt>
                <BriefcaseBusiness size={17} aria-hidden="true" />
                {ar ? "مساحة العمل" : "Workspace"}
              </dt>
              <dd>{workspace}</dd>
            </div>
          </dl>
          <AccountPreferences path={path} />
        </aside>
        <div className="account-profile-content">
          <div
            className="account-profile-tabs"
            role="tablist"
            aria-label={ar ? "إعدادات الحساب" : "Account Settings"}
            onKeyDown={(event) => {
              if (
                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              )
                return;
              event.preventDefault();
              const next =
                event.key === "Home"
                  ? "personal"
                  : event.key === "End"
                    ? "security"
                    : tab === "personal"
                      ? "security"
                      : "personal";
              setTab(next);
              event.currentTarget
                .querySelector<HTMLButtonElement>(`#account-tab-${next}`)
                ?.focus();
            }}
          >
            {[
              ["personal", ar ? "البيانات الشخصية" : "Personal Details"],
              [
                "security",
                ar ? "الأمان وكلمة المرور" : "Security and Password",
              ],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`account-tab-${id}`}
                aria-controls={`account-panel-${id}`}
                aria-selected={tab === id}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id="account-panel-personal"
            aria-labelledby="account-tab-personal"
            hidden={tab !== "personal"}
          >
            <h2>{ar ? "البيانات الشخصية" : "Personal Details"}</h2>
            <p className="account-profile-description">
              {ar
                ? "حدّث بياناتك الشخصية وبيانات التواصل الخاصة بحسابك."
                : "Update your personal and contact details."}
            </p>
            <State
              resource={{
                loading: !profile.data && profile.loading,
                error: profile.error,
                errorCode: profile.errorCode,
                reload: profile.reload,
              }}
            >
              {null}
            </State>
            {profile.data && (
              <PersonalDetails
                profile={profile.data}
                path={path}
                role={roleName}
                writable={!profile.error}
                guardian={guardian}
                onSaved={(saved) => {
                  onUpdated({ ...saved, id: actor!.id });
                  profile.reload();
                }}
              />
            )}
          </div>
          <div
            role="tabpanel"
            id="account-panel-security"
            aria-labelledby="account-tab-security"
            hidden={tab !== "security"}
          >
            <h2>{ar ? "الأمان وكلمة المرور" : "Security and Password"}</h2>
            <p className="account-profile-description">
              {ar
                ? "استخدم كلمة مرور خاصة بحسابك للحفاظ على أمانه."
                : "Use a password unique to your account to keep it secure."}
            </p>
            {guardian && <GuardianLinkCode />}
            <PasswordChange embedded onDone={onAuthUpdated} />
          </div>
        </div>
      </div>
    </section>
  );
}

function GuardianLinkCode() {
  const { lang } = useApp();
  const ar = lang === "ar";
  const [proof, setProof] = useState<{ code: string; expiresAt: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!proof) return;
    const remaining = Math.max(0, Date.parse(proof.expiresAt) - Date.now());
    const timer = window.setTimeout(() => setProof(undefined), remaining);
    return () => window.clearTimeout(timer);
  }, [proof]);

  async function generate() {
    setBusy(true);
    setProof(undefined);
    setError("");
    try {
      setProof(await api("/guardian/auth/link-code", "POST"));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="account-profile-description">
      <p>
        {ar
          ? "أظهر رمز الربط لموظف العيادة أثناء الزيارة. الرمز صالح لمدة ١٠ دقائق ولمرة واحدة."
          : "Show your link code to clinic staff during the visit. It expires after 10 minutes and can be used once."}
      </p>
      <button type="button" onClick={generate} disabled={busy}>
        {ar ? "إنشاء رمز الربط" : "Generate Link Code"}
      </button>
      {proof && (
        <p role="status">
          <strong dir="ltr">{proof.code}</strong>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function AccountPreferences({ path }: { path: string }) {
  const {
    lang,
    theme = "light",
    online,
    notify,
    applyPreferences,
  } = useApp();
  const ar = lang === "ar";
  const [language, setLanguage] = useState<Lang>(lang);
  const [appearance, setAppearance] = useState<"light" | "dark">(theme);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    setLanguage(lang);
  }, [lang]);
  useEffect(() => {
    setAppearance(theme);
  }, [theme]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const changed = language !== lang || appearance !== theme;
  const save = async () => {
    if (pending.current || !changed) return;
    if (!online) {
      setError(
        ar
          ? "تعذر حفظ التفضيلات بدون اتصال بالخادم. حاول عند عودة الاتصال."
          : "Display preferences need the clinic server. Try again when it reconnects.",
      );
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await api<Row>(path + "/preferences", "PUT", {
        language,
        theme: appearance,
      });
      if (!active.current) return;
      applyPreferences?.({
        language: saved.language === "en" ? "en" : "ar",
        theme: saved.theme === "dark" ? "dark" : "light",
      });
      notify(
        saved.language === "ar"
          ? "تم حفظ تفضيلات العرض لهذا الحساب."
          : "Display preferences saved to this account.",
      );
    } catch (cause) {
      if (active.current)
        setError(
          cause instanceof Error
            ? cause.message
            : ar
              ? "تعذر حفظ التفضيلات. حاول مجددًا."
              : "Could not save preferences. Try again.",
        );
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  };
  return (
    <div
      className="account-preferences"
      role="group"
      aria-label={ar ? "تفضيلات العرض" : "Display Preferences"}
      aria-busy={busy}
    >
      <div className="account-preference">
        <label htmlFor="account-preference-language">
          <Languages size={17} aria-hidden="true" />
          {ar ? "لغة النظام" : "System Language"}
        </label>
        <select
          id="account-preference-language"
          value={language}
          disabled={busy}
          onChange={(event) => setLanguage(event.target.value as Lang)}
        >
          <option value="ar">العربية</option>
          <option value="en">English</option>
        </select>
      </div>
      <div className="account-preference">
        <label htmlFor="account-preference-theme">
          {appearance === "dark" ? (
            <Moon size={17} aria-hidden="true" />
          ) : (
            <Sun size={17} aria-hidden="true" />
          )}
          {ar ? "مظهر النظام" : "System Theme"}
        </label>
        <select
          id="account-preference-theme"
          value={appearance}
          disabled={busy}
          onChange={(event) =>
            setAppearance(event.target.value === "dark" ? "dark" : "light")
          }
        >
          <option value="light">{ar ? "فاتح" : "Light"}</option>
          <option value="dark">{ar ? "داكن" : "Dark"}</option>
        </select>
      </div>
      <div className="account-preferences-actions">
        <button
          type="button"
          disabled={!changed || busy || !online}
          onClick={save}
        >
          {busy ? (
            <LoaderCircle size={16} className="spin" aria-hidden="true" />
          ) : (
            <Save size={16} aria-hidden="true" />
          )}
          {ar ? "حفظ" : "Save"}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!changed || busy}
          onClick={() => {
            setLanguage(lang);
            setAppearance(theme);
            setError("");
          }}
        >
          {ar ? "إلغاء" : "Cancel"}
        </button>
      </div>
      {error && (
        <p className="account-preferences-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function PersonalDetails({
  profile,
  path,
  role,
  writable,
  guardian,
  onSaved,
}: {
  profile: Row;
  path: string;
  role: string;
  writable: boolean;
  guardian: boolean;
  onSaved: (saved: Row) => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const [nameAr, setNameAr] = useState(profile.nameAr || profile.name || "");
  const [nameEn, setNameEn] = useState(profile.nameEn || "");
  const [email, setEmail] = useState(profile.email || "");
  const [phone, setPhone] = useState(profile.phone || "");
  const [address, setAddress] = useState(profile.address || "");
  const [baseline, setBaseline] = useState({
    nameAr: profile.nameAr || profile.name || "",
    nameEn: profile.nameEn || "",
    email: profile.email || "",
    phone: profile.phone || "",
    address: profile.address || "",
  });
  useEffect(() => {
    // Background refreshes must not overwrite an in-progress personal draft.
    if (
      nameAr === baseline.nameAr &&
      nameEn === baseline.nameEn &&
      email === baseline.email &&
      phone === baseline.phone &&
      address === baseline.address
    ) {
      const next = {
        nameAr: profile.nameAr || profile.name || "",
        nameEn: profile.nameEn || "",
        email: profile.email || "",
        phone: profile.phone || "",
        address: profile.address || "",
      };
      setNameAr(next.nameAr);
      setNameEn(next.nameEn);
      setEmail(next.email);
      setPhone(next.phone);
      setAddress(next.address);
      setBaseline(next);
    }
  }, [
    profile.nameAr,
    profile.name,
    profile.nameEn,
    profile.email,
    profile.phone,
    profile.address,
  ]);
  return (
    <>
      {!writable && (
        <p className="callout" role="status">
          {ar
            ? "تعديل بيانات الحساب غير متاح حاليًا."
            : "Account details are currently read-only."}
        </p>
      )}
      <CommandForm
        submitAction="save"
        className="account-personal-form"
        editFirst
        reset={false}
        disabled={!writable}
        onCancel={() => {
          setNameAr(baseline.nameAr);
          setNameEn(baseline.nameEn);
          setEmail(baseline.email);
          setPhone(baseline.phone);
          setAddress(baseline.address);
        }}
        onSubmit={async () => {
          const saved = await api<Row>(path, "PUT", {
            nameAr,
            nameEn,
            email,
            phone,
            ...(guardian && address !== baseline.address ? { address } : {}),
          });
          const next = {
            nameAr: saved.nameAr || saved.name || "",
            nameEn: saved.nameEn || "",
            email: saved.email || "",
            phone: saved.phone,
            address: saved.address ?? address,
          };
          setNameAr(next.nameAr);
          setNameEn(next.nameEn);
          setEmail(next.email);
          setPhone(next.phone);
          setAddress(next.address);
          setBaseline(next);
          onSaved(saved);
        }}
      >
        <label className="field">
          <span>
            {ar ? "الاسم بالعربية" : "Name in Arabic"}
            <b className="required" aria-hidden="true">
              {" "}
              *
            </b>
          </span>
          <input
            placeholder={fieldPlaceholder(
              ar ? "الاسم بالعربية" : "Name in Arabic",
              "text",
            )}
            name="nameAr"
            value={nameAr}
            onChange={(e) => setNameAr(e.target.value)}
            autoComplete="name"
            required
          />
        </label>
        <label className="field">
          <span>
            {ar ? "الاسم بالانجليزية" : "Name in English"}
            <b className="required" aria-hidden="true">
              {" "}
              *
            </b>
          </span>
          <input
            placeholder={fieldPlaceholder(
              ar ? "الاسم بالانجليزية" : "Name in English",
              "text",
            )}
            name="nameEn"
            dir="ltr"
            value={nameEn}
            onChange={(e) => setNameEn(e.target.value)}
            autoComplete="name"
            required
          />
        </label>
        <label className="field">
          <span>{ar ? "البريد الإلكتروني" : "Email"}</span>
          <input
            placeholder={fieldPlaceholder(
              ar ? "البريد الإلكتروني" : "Email",
              "email",
            )}
            name="email"
            type="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
        </label>
        <label className="field">
          <span>
            {ar ? "رقم الهاتف" : "Phone Number"}
            <b className="required" aria-hidden="true">
              {" "}
              *
            </b>
          </span>
          <PhoneInput
            label={ar ? "رقم الهاتف" : "Phone Number"}
            placeholder={fieldPlaceholder(
              ar ? "رقم الهاتف" : "Phone number",
              "tel",
            )}
            name="phone"
            value={phone}
            onValue={setPhone}
            autoComplete="tel"
            required
          />
        </label>
        {guardian && (
          <label className="field wide">
            <span>{ar ? "العنوان" : "Address"}</span>
            <input
              type="text"
              name="address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              autoComplete="street-address"
              placeholder={fieldPlaceholder(
                ar ? "العنوان" : "Address",
                "text",
              )}
            />
          </label>
        )}
        <label className="field account-readonly">
          <span>{ar ? "اسم المستخدم" : "Username"}</span>
          <span className="account-locked-field">
            <LockKeyhole size={17} aria-hidden="true" />
            <input
              placeholder={fieldPlaceholder(
                ar ? "اسم المستخدم" : "Username",
                "text",
              )}
              name="username"
              dir="ltr"
              value={profile.username || "—"}
              readOnly
            />
          </span>
        </label>
        <label className="field account-readonly">
          <span>
            {guardian
              ? ar
                ? "نوع الحساب"
                : "Account Type"
              : ar
                ? "الدور"
                : "Role"}
          </span>
          <span className="account-locked-field">
            <LockKeyhole size={17} aria-hidden="true" />
            <input
              placeholder={fieldPlaceholder(
                guardian
                  ? ar
                    ? "نوع الحساب"
                    : "Account type"
                  : ar
                    ? "الدور"
                    : "Role",
                "text",
              )}
              name="role"
              value={role}
              readOnly
            />
          </span>
        </label>
        <p className="account-profile-help">
          {ar
            ? "يُدار اسم المستخدم والدور من إدارة الحسابات."
            : "Username and role are managed through account administration."}
        </p>
      </CommandForm>
    </>
  );
}
