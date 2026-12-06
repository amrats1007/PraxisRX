import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { Plus, Trash2 } from "lucide-react";
import { AdministrationStatus } from "../administration/administration-design";
import type { Row } from "../shared/api";
import { displayLocale, type Lang } from "../shared/i18n";
import { Field, useApp } from "../shared/ui";
import { PhoneInput } from "../shared/contact-phone-input";
import "./clinic-setup-fields.css";

export type ClinicPhone = Record<string, unknown> & {
  id?: string;
  number: string;
  kind: "mobile" | "landline" | "whatsapp" | "telegram" | "other";
  label?: string;
  labelAr?: string;
  labelEn?: string;
};
export type WorkingPeriod = { opens: string; closes: string };
/** A day always has at least one period, left empty until it is filled in. */
export type WorkingDay = {
  day: number;
  enabled: boolean;
  periods: WorkingPeriod[];
};
const phoneKinds = [
  "mobile",
  "landline",
  "whatsapp",
  "telegram",
  "other",
] as const;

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

const byOpening = (a: WorkingPeriod, b: WorkingPeriod) =>
  a.opens.localeCompare(b.opens);

export function workingDays(current: Row = {}): WorkingDay[] {
  return Array.from({ length: 7 }, (_, day) => {
    if (Array.isArray(current.weeklyHours) && current.weeklyHours.length) {
      const periods = current.weeklyHours
        .filter((row: Row) => row.day === day)
        .map((row: Row) => ({
          opens: String(row.opens || ""),
          closes: String(row.closes || ""),
        }))
        .sort(byOpening);
      return {
        day,
        enabled: periods.length > 0,
        periods: periods.length ? periods : [{ opens: "", closes: "" }],
      };
    }
    const enabled = Array.isArray(current.days) && current.days.includes(day);
    return {
      day,
      enabled,
      periods: [
        {
          opens: enabled ? String(current.opens || "") : "",
          closes: enabled ? String(current.closes || "") : "",
        },
      ],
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
    .sort((a, b) => a.day - b.day)
    .flatMap(({ day, periods }) =>
      [...periods]
        .sort(byOpening)
        .map(({ opens, closes }) => ({ day, opens, closes })),
    );
  if (!weeklyHours.length)
    throw Error(
      lang === "ar"
        ? "اختر أيام العمل الفعلية للعيادة"
        : "Choose the clinic's working days",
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
  for (const [index, row] of weeklyHours.entries()) {
    const previous = weeklyHours[index - 1];
    if (previous?.day === row.day && row.opens <= previous.closes)
      throw Error(
        lang === "ar"
          ? `فترات العمل يوم ${weekdayLabel(row.day, lang)} متداخلة أو متصلة؛ يجب أن تبدأ كل فترة بعد انتهاء الفترة السابقة`
          : `Working periods on ${weekdayLabel(row.day, lang)} overlap or touch; each period must start after the previous one ends`,
      );
  }
  return {
    weeklyHours,
    days: [...new Set(weeklyHours.map((row) => row.day))],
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
          label: ar ? "شعار العيادة بالعربية" : "Clinic Slogan in Arabic",
          dir: "rtl",
        },
        {
          name: "sloganEn",
          label: ar ? "شعار العيادة بالإنجليزية" : "Clinic Slogan in English",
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
            : "Specialty and Qualifications in Arabic"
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
            : "Specialty and Qualifications in English"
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
      ? {
          mobile: "محمول",
          landline: "أرضي",
          whatsapp: "واتساب",
          telegram: "تليجرام",
          other: "أخرى",
        }
      : {
          mobile: "Mobile",
          landline: "Landline",
          whatsapp: "WhatsApp",
          telegram: "Telegram",
          other: "Other",
        };
  const update = (index: number, value: Partial<ClinicPhone>) =>
    onPhonesChange(
      phones.map((phone, i) => (i === index ? { ...phone, ...value } : phone)),
    );
  return (
    <>
      <div className="wide clinic-contact-heading">
        <h3>{lang === "ar" ? "عنوان العيادة" : "Clinic Address"}</h3>
        <p className="muted small">
          {lang === "ar"
            ? "عنوان العيادة بالعربية والإنجليزية ورابط موقع العيادة على الخرائط."
            : "Clinic address in Arabic and English and its location link on Maps."}
        </p>
      </div>
      <div className="wide clinic-bilingual-fields">
        <Field
          name="address"
          label={
            lang === "ar"
              ? "عنوان العيادة بالعربية"
              : "Clinic Address in Arabic"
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
              : "Clinic Address in English"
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
              : "Clinic Location on Maps (Optional)"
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
          lang === "ar" ? "أرقام اتصال العيادة" : "Clinic Contact Numbers"
        }
      >
        <div className="clinic-contact-heading">
          <h3>
            {lang === "ar" ? "أرقام اتصال العيادة" : "Clinic Contact Numbers"}
          </h3>
          <p className="muted small">
            {lang === "ar"
              ? "أضف رقماً لكل وسيلة اتصال، وحدد نوعه. الوصفان بالعربية والإنجليزية اختياريان."
              : "Add a number for each contact method and choose its type. Arabic and English descriptions are optional."}
          </p>
        </div>
        {phones.map((phone, i) => {
          const title =
            lang === "ar"
              ? `وسيلة الاتصال ${i + 1}`
              : `Contact Method ${i + 1}`;
          return (
            <div
              className="clinic-phone-row"
              key={phone.id || i}
              role="group"
              aria-label={title}
            >
              <div className="clinic-phone-primary-fields">
                <label className="field">
                  <span>
                    {lang === "ar" ? "رقم الهاتف" : "Phone Number"}
                    <b className="required" aria-hidden="true">
                      {" "}
                      *
                    </b>
                  </span>
                  <PhoneInput
                    label={`${lang === "ar" ? "رقم الهاتف" : "Phone Number"} ${i + 1}`}
                    autoComplete="tel"
                    placeholder="1012345678"
                    minNationalDigits={3}
                    required
                    value={phone.number}
                    onValue={(number) => update(i, { number })}
                  />
                </label>
                <label className="field">
                  <span>
                    {lang === "ar"
                      ? "نوع وسيلة الإتصال"
                      : "Contact Method Type"}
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
              <button
                data-action="delete"
                className="clinic-phone-remove"
                type="button"
                disabled={phones.length === 1}
                aria-label={
                  lang === "ar"
                    ? `حذف رقم الهاتف ${i + 1}`
                    : `Remove Phone Number ${i + 1}`
                }
                onClick={() =>
                  onPhonesChange(phones.filter((_, index) => index !== i))
                }
              >
                <Trash2 size={15} aria-hidden="true" />
                {lang === "ar" ? "حذف" : "Remove"}
              </button>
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
          {lang === "ar" ? "إضافة وسيلة إتصال" : "Add Contact Method"}
        </button>
      </div>
    </>
  );
}

export function WeeklyHoursEditor({
  days,
  onChange,
  showHeading = true,
}: {
  days: WorkingDay[];
  onChange: (days: WorkingDay[]) => void;
  showHeading?: boolean;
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
          : "Clinic Working Days and Hours"
      }
    >
      {showHeading && (
        <>
          <h3>
            {lang === "ar"
              ? "أيام وساعات عمل العيادة"
              : "Clinic Working Days and Hours"}
            <RequiredMark />
          </h3>
          <p className="muted small">
            {lang === "ar"
              ? "اختر أيام العمل، ثم أدخل وقت الفتح والإغلاق لكل يوم. يمكن إضافة أكثر من فترة لليوم. الأيام غير المحددة مغلقة."
              : "Select working days, then enter each day's opening and closing times. A day can have more than one period. Unselected days are closed."}
          </p>
        </>
      )}
      <div className="clinic-hours-list">
        <div className="clinic-hours-header" aria-hidden="true">
          <span>{lang === "ar" ? "يوم العمل" : "Working Day"}</span>
          <div className="clinic-hours-header-times">
            <span>{lang === "ar" ? "وقت الفتح" : "Opening Time"}</span>
            <span>{lang === "ar" ? "وقت الإغلاق" : "Closing Time"}</span>
          </div>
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
                <span className="clinic-hours-day">
                  <span>{day}</span>
                  <AdministrationStatus
                    tone={row.enabled ? "success" : "neutral"}
                    showDot={false}
                  >
                    {row.enabled
                      ? lang === "ar"
                        ? "يوم عمل"
                        : "Open"
                      : lang === "ar"
                        ? "مغلق"
                        : "Closed"}
                  </AdministrationStatus>
                </span>
              </label>
              <div className="clinic-hours-periods">
                {row.periods.map((period, index) => {
                  // The first period keeps the day's plain name.
                  const suffix =
                    index === 0
                      ? ""
                      : lang === "ar"
                        ? ` - الفترة ${index + 1}`
                        : `, period ${index + 1}`;
                  const updatePeriod = (value: Partial<WorkingPeriod>) =>
                    update(row.day, {
                      periods: row.periods.map((item, i) =>
                        i === index ? { ...item, ...value } : item,
                      ),
                    });
                  const addLabel =
                    lang === "ar"
                      ? `إضافة فترة ليوم ${day}`
                      : `Add a period to ${day}`;
                  const removeLabel =
                    lang === "ar"
                      ? `حذف الفترة ${index + 1} من يوم ${day}`
                      : `Remove period ${index + 1} from ${day}`;
                  return (
                    <div className="clinic-hours-period" key={index}>
                      <label className="field">
                        <span>
                          {lang === "ar" ? "يفتح" : "Opens"}
                          <RequiredMark required={row.enabled} />
                        </span>
                        <input
                          type="time"
                          lang="en"
                          aria-label={
                            (lang === "ar"
                              ? `وقت فتح العيادة يوم ${day}`
                              : `${day} opening time`) + suffix
                          }
                          disabled={!row.enabled}
                          required={row.enabled}
                          value={period.opens}
                          onChange={(event) =>
                            updatePeriod({ opens: event.target.value })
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
                            (lang === "ar"
                              ? `وقت إغلاق العيادة يوم ${day}`
                              : `${day} closing time`) + suffix
                          }
                          disabled={!row.enabled}
                          required={row.enabled}
                          value={period.closes}
                          onChange={(event) =>
                            updatePeriod({ closes: event.target.value })
                          }
                        />
                      </label>
                      <div className="clinic-hours-actions">
                        {row.enabled && index === row.periods.length - 1 && (
                          <button
                            type="button"
                            className="clinic-hours-action"
                            aria-label={addLabel}
                            data-tooltip={addLabel}
                            onClick={() =>
                              update(row.day, {
                                periods: [
                                  ...row.periods,
                                  { opens: "", closes: "" },
                                ],
                              })
                            }
                          >
                            <Plus size={16} aria-hidden="true" />
                          </button>
                        )}
                        {row.enabled && row.periods.length > 1 && (
                          <button
                            type="button"
                            className="clinic-hours-action"
                            data-action="delete"
                            aria-label={removeLabel}
                            data-tooltip={removeLabel}
                            onClick={() =>
                              update(row.day, {
                                periods: row.periods.filter(
                                  (_, i) => i !== index,
                                ),
                              })
                            }
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
