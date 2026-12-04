import { westernDigits, type Lang } from "./i18n";

/**
 * Phone numbers are stored in international form, "+20 1012345678": the
 * country calling code, one space, then the national number without its trunk
 * "0". Older records hold the local Egyptian form "01012345678"; they still
 * read as Egypt, the default country (DefaultDialCode in internal/identity).
 */
export const DEFAULT_PHONE_COUNTRY = "EG";

// ISO 3166 region and its ITU calling code. Regions that share a code list the
// one assumed when only the number is known first (US for +1, RU for +7, …).
const COUNTRY_CODES =
  "EG20 SA966 AE971 KW965 QA974 BH973 OM968 JO962 LB961 SY963 IQ964 PS970 YE967 LY218 TN216 DZ213 MA212 SD249 MR222 SO252 DJ253 KM269 " +
  "US1 CA1 AS1 AI1 AG1 BS1 BB1 BM1 VG1 KY1 DM1 DO1 GD1 GU1 JM1 MS1 MP1 PR1 KN1 LC1 VC1 SX1 TT1 TC1 VI1 " +
  "RU7 KZ7 GB44 GG44 IM44 JE44 IT39 VA39 NO47 SJ47 AU61 CX61 CC61 FI358 AX358 GP590 BL590 MF590 RE262 YT262 CW599 BQ599 EH212 " +
  "AF93 AL355 AD376 AO244 AR54 AM374 AW297 AT43 AZ994 BD880 BY375 BE32 BZ501 BJ229 BT975 BO591 BA387 BW267 BR55 IO246 BN673 BG359 " +
  "BF226 BI257 KH855 CM237 CV238 CF236 TD235 CL56 CN86 CO57 CG242 CD243 CK682 CR506 CI225 HR385 CU53 CY357 CZ420 DK45 EC593 SV503 " +
  "GQ240 ER291 EE372 SZ268 ET251 FK500 FO298 FJ679 FR33 GF594 PF689 GA241 GM220 GE995 DE49 GH233 GI350 GR30 GL299 GT502 GN224 GW245 " +
  "GY592 HT509 HN504 HK852 HU36 IS354 IN91 ID62 IR98 IE353 IL972 JP81 KE254 KI686 XK383 KG996 LA856 LV371 LS266 LR231 LI423 LT370 " +
  "LU352 MO853 MG261 MW265 MY60 MV960 ML223 MT356 MH692 MQ596 MU230 MX52 FM691 MD373 MC377 MN976 ME382 MZ258 MM95 NA264 NR674 NP977 " +
  "NL31 NC687 NZ64 NI505 NE227 NG234 NU683 KP850 MK389 PK92 PW680 PA507 PG675 PY595 PE51 PH63 PL48 PT351 RO40 RW250 SH290 PM508 " +
  "WS685 SM378 ST239 SN221 RS381 SC248 SL232 SG65 SK421 SI386 SB677 ZA27 KR82 SS211 ES34 LK94 SR597 SE46 CH41 TW886 TJ992 TZ255 " +
  "TH66 TL670 TG228 TK690 TO676 TR90 TM993 TV688 UG256 UA380 UY598 UZ998 VU678 VE58 VN84 WF681 ZM260 ZW263";

/** Egypt and the Arab League states, listed before the rest. */
const COMMON_COUNTRIES = new Set(
  COUNTRY_CODES.split(" ")
    .slice(0, 22)
    .map((entry) => entry.slice(0, 2)),
);

export const PHONE_COUNTRIES: { iso: string; dial: string }[] =
  COUNTRY_CODES.split(" ").map((entry) => ({
    iso: entry.slice(0, 2),
    dial: entry.slice(2),
  }));

const dialByIso = new Map(PHONE_COUNTRIES.map((c) => [c.iso, c.dial]));
const isoByDial = new Map<string, string>();
for (const { iso, dial } of PHONE_COUNTRIES)
  if (!isoByDial.has(dial)) isoByDial.set(dial, iso);

export const phoneDialCode = (iso: string) =>
  dialByIso.get(iso) ?? dialByIso.get(DEFAULT_PHONE_COUNTRY)!;

// Italy, San Marino and Vatican numbers keep their leading 0 after the code.
const KEEPS_LEADING_ZERO = new Set(["39", "378"]);

export type PhoneParts = { iso: string; national: string };

/** Splits a stored number into its country and national part for editing. */
export function parsePhone(
  value: string,
  preferredIso = DEFAULT_PHONE_COUNTRY,
): PhoneParts {
  const text = westernDigits(value).trim();
  const fallback = dialByIso.has(preferredIso)
    ? preferredIso
    : DEFAULT_PHONE_COUNTRY;
  const international = text.startsWith("+")
    ? text.slice(1)
    : /^00[1-9]/.test(text)
      ? text.slice(2)
      : undefined;
  if (international === undefined)
    // A local number: the default country, without its trunk "0".
    return {
      iso: DEFAULT_PHONE_COUNTRY,
      national: text.replace(/^0(?=\d)/, ""),
    };
  const spaced = /^(\d{1,4})[\s-]+(.*)$/.exec(international);
  if (spaced && isoByDial.has(spaced[1]))
    return {
      iso: isoFor(spaced[1], fallback),
      national: spaced[2].trim(),
    };
  const digits = international.replace(/[^\d]/g, "");
  for (let length = 4; length > 0; length--) {
    const dial = digits.slice(0, length);
    if (isoByDial.has(dial))
      return { iso: isoFor(dial, fallback), national: digits.slice(length) };
  }
  return { iso: fallback, national: international };
}

const isoFor = (dial: string, preferred: string) =>
  dialByIso.get(preferred) === dial ? preferred : isoByDial.get(dial)!;

/** Keeps only what a person types into a phone number: digits and spacing. */
export const cleanNationalNumber = (value: string) =>
  westernDigits(value).replace(/[^\d\s().-]/g, "");

/** "+20 1012345678" from the country and the typed national number. */
export function composePhone(iso: string, national: string) {
  const dial = phoneDialCode(iso);
  let digits = westernDigits(national).replace(/\D/g, "");
  if (!KEEPS_LEADING_ZERO.has(dial)) digits = digits.replace(/^0+/, "");
  return digits ? `+${dial} ${digits}` : "";
}

/**
 * A stored number as readers see it: an older local number gains its country
 * code. Hotlines and 0800/0900 numbers only work inside Egypt and stay as typed.
 */
export function displayPhone(value: string) {
  const text = westernDigits(value).trim();
  const digits = text.replace(/[\s().-]/g, "");
  return /^0(?![89]00)[1-9]\d{7,9}$/.test(digits)
    ? composePhone(DEFAULT_PHONE_COUNTRY, digits)
    : text;
}

/** Countries sorted for a picker: Egypt and Arab states first, then by name. */
export function phoneCountryOptions(lang: Lang) {
  const locale = lang === "ar" ? "ar" : "en";
  let names: Intl.DisplayNames | undefined;
  try {
    names = new Intl.DisplayNames([locale], { type: "region" });
  } catch {
    names = undefined;
  }
  const collator = new Intl.Collator(locale);
  const all = PHONE_COUNTRIES.map((country) => ({
    ...country,
    name: names?.of(country.iso) || country.iso,
  }));
  const byName = (a: { name: string }, b: { name: string }) =>
    collator.compare(a.name, b.name);
  const egypt = all.filter((c) => c.iso === DEFAULT_PHONE_COUNTRY);
  return {
    common: [
      ...egypt,
      ...all
        .filter(
          (c) => COMMON_COUNTRIES.has(c.iso) && c.iso !== DEFAULT_PHONE_COUNTRY,
        )
        .sort(byName),
    ],
    others: all.filter((c) => !COMMON_COUNTRIES.has(c.iso)).sort(byName),
  };
}
