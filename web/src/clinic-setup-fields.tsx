import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import {
  MessageCircle,
  Phone,
  PhoneCall,
  Plus,
  Smartphone,
  Trash2,
} from "lucide-react";
import type { Row } from "./api";
import { displayLocale, type Lang } from "./i18n";
import { Field, useApp } from "./ui";
import "./clinic-setup-fields.css";

export type ClinicPhone = Record<string, unknown> & {
  id?: string;
  number: string;
  kind: "mobile" | "landline" | "whatsapp" | "other";
  label?: string;
  labelAr?: string;
  labelEn?: string;
};
export type WorkingDay = {
  day: number;
  enabled: boolean;
  opens: string;
  closes: string;
};
const phoneKinds = ["mobile", "landline", "whatsapp", "other"] as const;
const phoneKindIcons = {
  mobile: Smartphone,
  landline: Phone,
  whatsapp: MessageCircle,
  other: PhoneCall,
};

export function clinicPhones(current: Row = {}): ClinicPhone[] {
  if (Array.isArray(current.phones) && current.phones.length)
    return current.phones.map((phone: Row) => ({
      ...Object.fromEntries(
        Object.entries(phone).filter(
          ([key]) =>
            !["id", "number", "kind", "label", "labelAr", "labelEn"].includes(
              key,
            ),
        ),
      ),
      ...(typeof phone.id === "string" && phone.id ? { id: phone.id } : {}),
      number: String(phone.number || ""),
      kind: phoneKinds.includes(phone.kind) ? phone.kind : "mobile",
      ...(phone.label ? { label: String(phone.label) } : {}),
      ...(phone.labelAr !== undefined
        ? { labelAr: String(phone.labelAr ?? "") }
        : {}),
      ...(phone.labelEn !== undefined
        ? { labelEn: String(phone.labelEn ?? "") }
        : {}),
    }));
  return [{ number: String(current.phone || ""), kind: "mobile" }];
}

export function workingDays(current: Row = {}): WorkingDay[] {
  return Array.from({ length: 7 }, (_, day) => {
    if (Array.isArray(current.weeklyHours) && current.weeklyHours.length) {
      const hours = current.weeklyHours.find((row: Row) => row.day === day);
      return {
        day,
        enabled: !!hours,
        opens: String(hours?.opens || ""),
        closes: String(hours?.closes || ""),
      };
    }
    const enabled = Array.isArray(current.days) && current.days.includes(day);
    return {
      day,
      enabled,
      opens: enabled ? String(current.opens || "") : "",
      closes: enabled ? String(current.closes || "") : "",
    };
  });
}

export function clinicContactValue(
  phones: ClinicPhone[],
  mapsUrl: string | undefined,
  lang: Lang,
  current?: Row,
) {
  const numbers = phones.map((phone) => ({
    ...Object.fromEntries(
      Object.entries(phone).filter(
        ([key]) =>
          !["id", "number", "kind", "label", "labelAr", "labelEn"].includes(
            key,
          ),
      ),
    ),
    ...(phone.id ? { id: phone.id } : {}),
    number: phone.number.trim(),
    kind: phone.kind,
    ...(phone.label?.trim() ? { label: phone.label.trim() } : {}),
    ...(phone.labelAr?.trim() ? { labelAr: phone.labelAr.trim() } : {}),
    ...(phone.labelEn?.trim() ? { labelEn: phone.labelEn.trim() } : {}),
  }));
  if (!numbers.length || numbers.some((phone) => !phone.number))
    throw Error(
      lang === "ar"
        ? "أدخل رقم الهاتف لكل وسيلة اتصال"
        : "Enter a phone number for each contact",
    );
  const map = mapsUrl?.trim();
  if (map) {
    let valid = false;
    try {
      const parsed = new URL(map);
      const authority = /^https:\/\/([^/?#]+)/i.exec(map)?.[1];
      valid =
        parsed.protocol === "https:" &&
        !!parsed.hostname &&
        !!authority &&
        !authority.includes("@") &&
        !parsed.username &&
        !parsed.password &&
        !/[\p{White_Space}\p{Cc}]/u.test(map);
    } catch {}
    if (!valid)
      throw Error(
        lang === "ar"
          ? "أدخل رابط موقع العيادة على الخرائط يبدأ بـ https://"
          : "Enter an HTTPS link to the clinic location on Maps",
      );
  }
  const preserveLegacy =
    current &&
    !(Array.isArray(current.phones) && current.phones.length) &&
    phones.length === 1 &&
    phones[0].number === current.phone &&
    phones[0].kind === "mobile" &&
    ![phones[0].label, phones[0].labelAr, phones[0].labelEn].some((label) =>
      label?.trim(),
    );
  if (preserveLegacy)
    return {
      phones: undefined,
      phone: current.phone as string,
      mapsUrl: map || undefined,
    };
  if (
    numbers.length > 20 ||
    numbers.some(
      (phone) =>
        Array.from(phone.number).length > 30 ||
        !/^[\p{Nd} +().-]+$/u.test(phone.number) ||
        !/\p{Nd}/u.test(phone.number) ||
        !phoneKinds.includes(phone.kind) ||
        [phone.label, phone.labelAr, phone.labelEn].some(
          (label) => Array.from(label || "").length > 100,
        ),
    )
  )
    throw Error(
      lang === "ar"
        ? "أدخل رقم هاتف صالحاً (حتى 30 حرفاً من الأرقام والمسافات والرموز +()-.)، ووصفاً بكل لغة حتى 100 حرف. الحد الأقصى 20 رقم اتصال."
        : "Enter a valid phone number (up to 30 digits, spaces or +()-. characters), with each description up to 100 characters. Add no more than 20 contact numbers.",
    );
  return {
    phones: numbers,
    phone: numbers[0].number,
    mapsUrl: map || undefined,
  };
}

function phoneDescriptions(phone: ClinicPhone) {
  const legacy = phone.label || "";
  const arabicLegacy = /\p{Script=Arabic}/u.test(legacy);
  return {
    labelAr: phone.labelAr ?? (arabicLegacy ? legacy : ""),
    labelEn: phone.labelEn ?? (arabicLegacy ? "" : legacy),
  };
}

export function weekdayLabel(day: number, lang: Lang) {
  return new Intl.DateTimeFormat(displayLocale(lang), {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2026, 9, 4 + day)));
}

export function weeklyScheduleValue(rows: WorkingDay[], lang: Lang) {
  const weeklyHours = rows
    .filter((row) => row.enabled)
    .map(({ day, opens, closes }) => ({ day, opens, closes }))
    .sort((a, b) => a.day - b.day);
  if (!weeklyHours.length)
    throw Error(
      lang === "ar"
        ? "اختر أيام العمل الفعلية للعيادة"
        : "Choose the clinic's actual working days",
    );
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  for (const row of weeklyHours)
    if (
      !time.test(row.opens) ||
      !time.test(row.closes) ||
      row.closes <= row.opens
    )
      throw Error(
        lang === "ar"
          ? `أدخل وقت الفتح والإغلاق ليوم ${weekdayLabel(row.day, lang)}؛ يجب أن يكون الإغلاق بعد الفتح في اليوم نفسه`
          : `Enter opening and closing times for ${weekdayLabel(row.day, lang)}; closing must follow opening on the same day`,
      );
  return {
    weeklyHours,
    days: weeklyHours.map((row) => row.day),
    opens: weeklyHours[0].opens,
    closes: weeklyHours[0].closes,
  };
}

export function ClinicSloganFields({ current = {} }: { current?: Row }) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const help = ar
    ? "اختياري: يظهر أسفل الترحيب في الصفحة الرئيسية."
    : "Optional: shown below the welcome message on the homepage.";
  return (
    <div className="wide clinic-bilingual-fields">
      {[
        {
          name: "sloganAr",
          label: ar ? "شعار العيادة بالعربية" : "Clinic slogan in Arabic",
          dir: "rtl",
        },
        {
          name: "sloganEn",
          label: ar ? "شعار العيادة بالإنجليزية" : "Clinic slogan in English",
          dir: "ltr",
        },
      ].map(({ name, label, dir }) => (
        <label className="field" key={name}>
          <span>{label}</span>
          <input
            placeholder={fieldPlaceholder(label, "text")}
            name={name}
            aria-label={label}
            type="text"
            dir={dir}
            maxLength={200}
            defaultValue={current[name] || ""}
          />
          <small>{help}</small>
        </label>
      ))}
    </div>
  );
}

export function ClinicSpecialtyFields({
  current = {},
  required = false,
}: {
  current?: Row;
  required?: boolean;
}) {
  const { lang } = useApp();
  return (
    <div className="wide clinic-bilingual-fields">
      <Field
        name="specialtyAr"
        label={
          lang === "ar"
            ? "التخصص والمؤهلات بالعربية"
            : "Specialty and qualifications in Arabic"
        }
        type="textarea"
        required={required}
        defaultValue={current.specialtyAr}
        help={
          lang === "ar"
            ? "يمكن كتابة التخصص والدرجات العلمية في أسطر متعددة."
            : "Enter specialties, titles and qualifications on separate lines."
        }
      />
      <Field
        name="specialtyEn"
        label={
          lang === "ar"
            ? "التخصص والمؤهلات بالإنجليزية"
            : "Specialty and qualifications in English"
        }
        type="textarea"
        required={required}
        defaultValue={current.specialtyEn}
        help={
          lang === "ar"
            ? "يمكن كتابة التخصص والدرجات العلمية في أسطر متعددة."
            : "Enter specialties, titles and qualifications on separate lines."
        }
      />
    </div>
  );
}

export function ClinicContactFields({
  current = {},
  phones,
  onPhonesChange,
}: {
  current?: Row;
  phones: ClinicPhone[];
  onPhonesChange: (phones: ClinicPhone[]) => void;
}) {
  const { lang } = useApp();
  const labels =
    lang === "ar"
      ? { mobile: "محمول", landline: "أرضي", whatsapp: "واتساب", other: "أخرى" }
      : {
          mobile: "Mobile",
          landline: "Landline",
          whatsapp: "WhatsApp",
          other: "Other",
        };
  const update = (index: number, value: Partial<ClinicPhone>) =>
    onPhonesChange(
      phones.map((phone, i) => (i === index ? { ...phone, ...value } : phone)),
    );
  return (
    <>
      <div className="wide divider">
        {lang === "ar"
          ? "عنوان العيادة ووسائل الاتصال"
          : "Clinic address and contact details"}
      </div>
      <div className="wide clinic-bilingual-fields">
        <Field
          name="address"
          label={
            lang === "ar"
              ? "عنوان العيادة بالعربية"
              : "Clinic address in Arabic"
          }
          type="textarea"
          required
          defaultValue={current.address}
          help={
            lang === "ar"
              ? "اكتب العنوان بالتفصيل، ويمكن تقسيمه إلى عدة أسطر."
              : "Enter the full address, using multiple lines when useful."
          }
        />
        <Field
          name="addressEn"
          label={
            lang === "ar"
              ? "عنوان العيادة بالإنجليزية"
              : "Clinic address in English"
          }
          type="textarea"
          required
          defaultValue={current.addressEn}
          help={
            lang === "ar"
              ? "يظهر هذا العنوان عند استخدام الواجهة الإنجليزية."
              : "This address appears when using the English interface."
          }
        />
      </div>
      <div className="wide clinic-maps-field">
        <Field
          name="mapsUrl"
          label={
            lang === "ar"
              ? "رابط موقع العيادة على الخرائط (اختياري)"
              : "Clinic location on Maps (optional)"
          }
          type="url"
          defaultValue={current.mapsUrl}
          placeholder="https://maps.google.com/..."
          help={
            lang === "ar"
              ? "رابط HTTPS لموقع العيادة."
              : "An HTTPS link to the clinic location."
          }
        />
      </div>
      <div
        className="wide clinic-phone-editor"
        role="group"
        aria-label={
          lang === "ar" ? "أرقام اتصال العيادة" : "Clinic contact numbers"
        }
      >
        <h3>
          {lang === "ar" ? "أرقام اتصال العيادة" : "Clinic contact numbers"}
        </h3>
        <p className="muted small">
          {lang === "ar"
            ? "أضف رقماً لكل وسيلة اتصال، وحدد نوعه. الوصفان بالعربية والإنجليزية اختياريان."
            : "Add a number for each contact method and choose its type. Arabic and English descriptions are optional."}
        </p>
        {phones.map((phone, i) => {
          const PhoneIcon = phoneKindIcons[phone.kind];
          const title =
            lang === "ar"
              ? `وسيلة الاتصال ${i + 1}`
              : `Contact method ${i + 1}`;
          return (
            <div
              className="clinic-phone-row"
              key={phone.id || i}
              role="group"
              aria-label={title}
            >
              <header className="clinic-phone-card-header">
                <div className="clinic-phone-card-title">
                  <span className="clinic-phone-kind-icon">
                    <PhoneIcon size={18} aria-hidden="true" />
                  </span>
                  <strong>{title}</strong>
                </div>
                <button
                  data-action="delete"
                  className="clinic-phone-remove"
                  type="button"
                  disabled={phones.length === 1}
                  aria-label={
                    lang === "ar"
                      ? `حذف رقم الهاتف ${i + 1}`
                      : `Remove phone number ${i + 1}`
                  }
                  onClick={() =>
                    onPhonesChange(phones.filter((_, index) => index !== i))
                  }
                >
                  <Trash2 size={15} aria-hidden="true" />
                  {lang === "ar" ? "حذف" : "Remove"}
                </button>
              </header>
              <div className="clinic-phone-primary-fields">
                <label className="field">
                  <span>
                    {lang === "ar" ? "رقم الهاتف" : "Phone number"}
                    <b className="required" aria-hidden="true">
                      {" "}
                      *
                    </b>
                  </span>
                  <input
                    type="tel"
                    dir="ltr"
                    lang="en"
                    autoComplete="tel"
                    placeholder="01012345678"
                    required
                    value={phone.number}
                    onChange={(event) =>
                      update(i, { number: event.target.value })
                    }
                  />
                </label>
                <label className="field">
                  <span>
                    {lang === "ar"
                      ? "نوع وسيلة الإتصال"
                      : "Contact method type"}
                  </span>
                  <select
                    value={phone.kind}
                    onChange={(event) =>
                      update(i, {
                        kind: event.target.value as ClinicPhone["kind"],
                      })
                    }
                  >
                    {phoneKinds.map((kind) => (
                      <option value={kind} key={kind}>
                        {labels[kind]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="clinic-phone-descriptions">
                {[
                  {
                    key: "labelAr",
                    dir: "rtl",
                    language: "ar",
                    label:
                      lang === "ar"
                        ? "الوصف بالعربية"
                        : "Description in Arabic",
                  },
                  {
                    key: "labelEn",
                    dir: "ltr",
                    language: "en",
                    label:
                      lang === "ar"
                        ? "الوصف بالإنجليزية"
                        : "Description in English",
                  },
                ].map(({ key, dir, language, label }) => (
                  <label className="field clinic-phone-custom" key={key}>
                    <span>{label}</span>
                    <input
                      placeholder={fieldPlaceholder(label, "text")}
                      dir={dir}
                      lang={language}
                      value={
                        phoneDescriptions(phone)[key as "labelAr" | "labelEn"]
                      }
                      onChange={(event) =>
                        update(i, {
                          ...phoneDescriptions(phone),
                          label: undefined,
                          [key]: event.target.value,
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          );
        })}
        <button
          type="button"
          className="clinic-phone-add"
          onClick={() =>
            onPhonesChange([...phones, { number: "", kind: "mobile" }])
          }
        >
          <Plus size={16} aria-hidden="true" />
          {lang === "ar" ? "إضافة وسيلة إتصال" : "Add contact method"}
        </button>
      </div>
    </>
  );
}

export function WeeklyHoursEditor({
  days,
  onChange,
}: {
  days: WorkingDay[];
  onChange: (days: WorkingDay[]) => void;
}) {
  const { lang } = useApp();
  const update = (day: number, value: Partial<WorkingDay>) =>
    onChange(days.map((row) => (row.day === day ? { ...row, ...value } : row)));
  return (
    <div
      className="wide clinic-hours-editor"
      role="group"
      aria-label={
        lang === "ar"
          ? "أيام وساعات عمل العيادة"
          : "Clinic working days and hours"
      }
    >
      <h3>
        {lang === "ar"
          ? "أيام وساعات عمل العيادة"
          : "Clinic working days and hours"}
        <RequiredMark />
      </h3>
      <p className="muted small">
        {lang === "ar"
          ? "اختر أيام العمل، ثم أدخل وقت الفتح والإغلاق لكل يوم. الأيام غير المحددة مغلقة."
          : "Select working days, then enter each day's opening and closing times. Unselected days are closed."}
      </p>
      <div className="clinic-hours-list">
        <div className="clinic-hours-header" aria-hidden="true">
          <span>{lang === "ar" ? "يوم العمل" : "Working day"}</span>
          <span>{lang === "ar" ? "وقت الفتح" : "Opening time"}</span>
          <span>{lang === "ar" ? "وقت الإغلاق" : "Closing time"}</span>
        </div>
        {days.map((row) => {
          const day = weekdayLabel(row.day, lang);
          return (
            <div
              className={`clinic-hours-row ${row.enabled ? "is-open" : "is-closed"}`}
              key={row.day}
            >
              <label className="check system-toggle clinic-hours-toggle">
                <input
                  type="checkbox"
                  aria-label={day}
                  checked={row.enabled}
                  onChange={(event) =>
                    update(row.day, { enabled: event.target.checked })
                  }
                />
                <span>{day}</span>
                <small>
                  {row.enabled
                    ? lang === "ar"
                      ? "يوم عمل"
                      : "Open"
                    : lang === "ar"
                      ? "مغلق"
                      : "Closed"}
                </small>
              </label>
              <label className="field">
                <span>
                  {lang === "ar" ? "يفتح" : "Opens"}
                  <RequiredMark required={row.enabled} />
                </span>
                <input
                  type="time"
                  lang="en"
                  aria-label={
                    lang === "ar"
                      ? `وقت فتح العيادة يوم ${day}`
                      : `${day} opening time`
                  }
                  disabled={!row.enabled}
                  required={row.enabled}
                  value={row.opens}
                  onChange={(event) =>
                    update(row.day, { opens: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>
                  {lang === "ar" ? "يغلق" : "Closes"}
                  <RequiredMark required={row.enabled} />
                </span>
                <input
                  type="time"
                  lang="en"
                  aria-label={
                    lang === "ar"
                      ? `وقت إغلاق العيادة يوم ${day}`
                      : `${day} closing time`
                  }
                  disabled={!row.enabled}
                  required={row.enabled}
                  value={row.closes}
                  onChange={(event) =>
                    update(row.day, { closes: event.target.value })
                  }
                />
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}
