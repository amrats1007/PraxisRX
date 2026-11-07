import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState } from "react";
import { LockKeyhole, UserRound, Upload } from "lucide-react";
import { api, type Row } from "./api";
import { CommandForm, State, useApp, useResource } from "./ui";
import { PasswordChange } from "./auth";
import { useApplicationAccess } from "./application-access";
import { staffWorkspaceRole } from "./workspace-model";
import { PageHeading } from "./page-heading";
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
  const access = useApplicationAccess(
    guardian ? "guardians" : role === "admin" ? "administrators" : "team",
  );
  // Editing one's own details needs no account-management grant. Application
  // closure and pending/failed access checks still apply to the personal form.
  const writable =
    !!access.state && !access.state.closed && !access.pending && !access.error;
  const name = String(profile.data?.nameAr || actor?.name || "—");
  const initial = Array.from(name.trim())[0];
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    profile.data?.avatar || null,
  );
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const handleAvatarSelect = (file: File | null) => {
    setAvatarFile(file);
    if (file) {
      setAvatarPreview(URL.createObjectURL(file));
    } else {
      setAvatarPreview(profile.data?.avatar || null);
    }
  };

  return (
    <section
      className="account-profile"
      aria-labelledby="account-profile-title"
    >
      <PageHeading
        id="account-profile-title"
        className="account-profile-heading"
        Icon={UserRound}
        title={ar ? "الملف الشخصي" : "My profile"}
        description={
          ar
            ? "إدارة بياناتك وإعدادات حسابك."
            : "Manage your details and account settings."
        }
      />
      <div className="account-profile-layout">
        <aside
          className="account-identity"
          aria-label={ar ? "هوية الحساب" : "Account identity"}
        >
          <div className="account-identity-avatar-wrap">
            <label className="account-identity-avatar" aria-hidden="true">
              {avatarPreview ? (
                <img
                  src={avatarPreview}
                  alt=""
                  className="account-identity-avatar-img"
                />
              ) : (
                initial || <UserRound size={40} />
              )}
              <span className="account-avatar-edit" aria-hidden="true">
                <Upload size={20} />
              </span>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  handleAvatarSelect(file);
                  if (!file && avatarInputRef.current)
                    avatarInputRef.current.value = "";
                }}
              />
            </label>
          </div>
          <h2>
            <bdi>{name}</bdi>
          </h2>
          <p>{roleName}</p>
          <dl>
            <div>
              <dt>{ar ? "اسم المستخدم" : "Username"}</dt>
              <dd>
                <bdi>{profile.data?.username || "—"}</bdi>
              </dd>
            </div>
            <div>
              <dt>{ar ? "مساحة العمل" : "Workspace"}</dt>
              <dd>{workspace}</dd>
            </div>
          </dl>
        </aside>
        <div className="account-profile-content">
          <div
            className="account-profile-tabs"
            role="tablist"
            aria-label={ar ? "إعدادات الحساب" : "Account settings"}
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
              ["personal", ar ? "البيانات الشخصية" : "Personal details"],
              [
                "security",
                ar ? "الأمان وكلمة المرور" : "Security and password",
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
            <h2>{ar ? "البيانات الشخصية" : "Personal details"}</h2>
            <p className="account-profile-description">
              {ar
                ? "حدّث بياناتك الشخصية وبيانات التواصل الخاصة بحسابك."
                : "Update your personal and contact details."}
            </p>
            <State
              resource={{
                loading: !profile.data && profile.loading,
                error: profile.error,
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
                writable={writable}
                guardian={guardian}
                avatarFile={avatarFile}
                onAvatarRemove={() => {
                  setAvatarFile(null);
                  setAvatarPreview(profile.data?.avatar || null);
                }}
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
            <h2>{ar ? "الأمان وكلمة المرور" : "Security and password"}</h2>
            <p className="account-profile-description">
              {ar
                ? "استخدم كلمة مرور خاصة بحسابك للحفاظ على أمانه."
                : "Use a password unique to your account to keep it secure."}
            </p>
            <PasswordChange embedded onDone={onAuthUpdated} />
          </div>
        </div>
      </div>
    </section>
  );
}

function PersonalDetails({
  profile,
  path,
  role,
  writable,
  guardian,
  avatarFile,
  onAvatarRemove,
  onSaved,
}: {
  profile: Row;
  path: string;
  role: string;
  writable: boolean;
  guardian: boolean;
  avatarFile: File | null;
  onAvatarRemove: () => void;
  onSaved: (saved: Row) => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const [nameAr, setNameAr] = useState(profile.nameAr || "");
  const [nameEn, setNameEn] = useState(profile.nameEn || "");
  const [email, setEmail] = useState(profile.email || "");
  const [phone, setPhone] = useState(profile.phone || "");
  const [address, setAddress] = useState(profile.address || "");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [baseline, setBaseline] = useState({
    nameAr: profile.nameAr || "",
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
        nameAr: profile.nameAr || "",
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
  }, [profile.nameAr, profile.nameEn, profile.email, profile.phone, profile.address]);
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
        submitLabel={ar ? "حفظ التعديلات" : "Save changes"}
        onCancel={() => {
          setNameAr(baseline.nameAr);
          setNameEn(baseline.nameEn);
          setEmail(baseline.email);
          setPhone(baseline.phone);
          setAddress(baseline.address);
          setAvatarPreview(null);
        }}
        onSubmit={async () => {
          if (avatarFile) {
            const formData = new FormData();
            formData.append("nameAr", nameAr);
            formData.append("nameEn", nameEn);
            formData.append("email", email);
            formData.append("phone", phone);
            if (guardian && address !== baseline.address) {
              formData.append("address", address);
            }
            formData.append("avatar", avatarFile);
            const saved = await api<Row>(path, "PUT", formData);
            const next = {
              nameAr: saved.nameAr,
              nameEn: saved.nameEn,
              email: saved.email,
              phone: saved.phone,
              address: saved.address ?? address,
            };
            setNameAr(next.nameAr);
            setNameEn(next.nameEn);
            setEmail(next.email);
            setPhone(next.phone);
            setAddress(next.address);
            setAvatarPreview(null);
            setBaseline(next);
            onSaved(saved);
          } else {
            const saved = await api<Row>(path, "PUT", {
              nameAr,
              nameEn,
              email,
              phone,
              ...(guardian && address !== baseline.address ? { address } : {}),
            });
            const next = {
              nameAr: saved.nameAr,
              nameEn: saved.nameEn,
              email: saved.email,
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
          }
        }}
      >
        <label className="field">
          <span>
            {ar ? "اسم المستخدم بالعربي" : "Username in Arabic"}
            <b className="required" aria-hidden="true">
              {" "}
              *
            </b>
          </span>
          <input
            placeholder={fieldPlaceholder(
              ar ? "اسم المستخدم بالعربي" : "Username in Arabic",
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
            {ar ? "اسم المستخدم بالإنجليزي" : "Username in English"}
            <b className="required" aria-hidden="true">
              {" "}
              *
            </b>
          </span>
          <input
            placeholder={fieldPlaceholder(
              ar ? "اسم المستخدم بالإنجليزي" : "Username in English",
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
        {avatarFile && (
          <div className="account-avatar-preview">
            <img src={URL.createObjectURL(avatarFile)} alt="" />
            <button
              type="button"
              className="account-avatar-remove"
              onClick={() => {
                onAvatarRemove();
                setAvatarPreview(null);
              }}
            >
              ×
            </button>
          </div>
        )}
        <label className="field">
          <span>
            {ar ? "رقم الهاتف" : "Phone number"}
            <b className="required" aria-hidden="true">
              {" "}
              *
            </b>
          </span>
          <input
            placeholder={fieldPlaceholder(
              ar ? "رقم الهاتف" : "Phone number",
              "tel",
            )}
            name="phone"
            type="tel"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="tel"
            required
          />
        </label>
        {guardian && (
          <label className="field wide">
            <span>{ar ? "العنوان" : "Address"}</span>
            <textarea
              name="address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              autoComplete="street-address"
              placeholder={fieldPlaceholder(
                ar ? "العنوان" : "Address",
                "textarea",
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
                : "Account type"
              : ar
                ? "الدور الوظيفي"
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
                    ? "الدور الوظيفي"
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
