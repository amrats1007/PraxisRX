import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";
import { dictionary, type Lang } from "../src/shared/i18n";

const require = createRequire(import.meta.url);
// Playwright transforms imported JSX for its own component fixtures, so compile
// the real React form together with its context using the project's compiler.
const bundle = buildSync({
  stdin: {
    contents:
      'export { Setup } from "./src/clinic-settings/clinic-setup"; export { AppContext } from "./src/shared/ui"; export { ClinicContactFields, clinicPhones, workingDays, clinicContactValue, weeklyScheduleValue } from "./src/clinic-settings/clinic-setup-fields";',
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  platform: "node",
  format: "cjs",
  jsx: "automatic",
  external: ["react", "react/*"],
  loader: { ".css": "empty" },
  write: false,
});
const compiled = { exports: {} as any };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  require,
  compiled,
  compiled.exports,
);
const { Setup, AppContext, ClinicContactFields } = compiled.exports;
const { clinicPhones, workingDays, clinicContactValue, weeklyScheduleValue } =
  compiled.exports;

async function setupMarkup(
  lang: Lang,
  child = createElement(Setup, { development: true, onDone: () => {} }),
) {
  return renderToStaticMarkup(
    createElement(
      AppContext.Provider,
      {
        value: {
          lang,
          t: (key: string) =>
            (dictionary[lang] as Record<string, string>)[key] || key,
          actor: null,
          online: true,
          refresh: 0,
          epochs: {},
          accessRevision: 0,
          clinicalContext: null,
          drafts: { current: {} },
          notify: () => {},
          changed: () => {},
        },
      },
      child,
    ),
  );
}

test("legacy phone and daily hours remain editable through the richer fields", () => {
  expect(clinicPhones({ phone: "0212345678" })).toEqual([
    { number: "0212345678", kind: "mobile" },
  ]);
  const days = workingDays({ days: [1, 4], opens: "09:00", closes: "15:30" });
  expect(weeklyScheduleValue(days, "en")).toEqual({
    days: [1, 4],
    opens: "09:00",
    closes: "15:30",
    weeklyHours: [
      { day: 1, opens: "09:00", closes: "15:30" },
      { day: 4, opens: "09:00", closes: "15:30" },
    ],
  });
});

test("an empty weekly-hours list keeps the legacy selected days and times", () => {
  const days = workingDays({
    weeklyHours: [],
    days: [1, 4],
    opens: "09:00",
    closes: "15:30",
  });
  expect(days.filter((day: any) => day.enabled)).toEqual([
    {
      day: 1,
      enabled: true,
      periods: [{ opens: "09:00", closes: "15:30" }],
    },
    {
      day: 4,
      enabled: true,
      periods: [{ opens: "09:00", closes: "15:30" }],
    },
  ]);
});

test("every phone kind retains its optional description on unrelated edits", () => {
  const phones = [
    { number: "01012345678", kind: "mobile", label: " Physician " },
    { number: "0212345678", kind: "landline", label: " Reception " },
    { number: "+201012345678", kind: "whatsapp", label: " Bookings " },
    { number: "+201012345679", kind: "telegram", label: " Messages " },
    { number: "0200000000", kind: "other", label: " Extension " },
  ];
  expect(clinicContactValue(phones, "", "en").phones).toEqual(
    phones.map((phone) => ({ ...phone, label: phone.label.trim() })),
  );
});

test("persisted phone IDs survive edits while new contacts omit an ID", () => {
  const current = {
    phones: [{ id: "phone-stable", number: "01012345678", kind: "mobile" }],
  };
  const phones = clinicPhones(current);
  phones[0] = { ...phones[0], number: "01012345679" };
  const result = clinicContactValue(
    [...phones, { id: "", number: "01012345670", kind: "mobile" }],
    "",
    "en",
    current,
  );
  expect(result.phones[0]).toMatchObject({
    id: "phone-stable",
    number: "01012345679",
  });
  expect(result.phones[1]).not.toHaveProperty("id");
});

test("unchanged legacy free-text phones remain legacy until explicitly edited", () => {
  const current = { phone: "01012345678 / 0212345678", phones: [] };
  expect(clinicContactValue(clinicPhones(current), "", "en", current)).toEqual({
    phone: current.phone,
    phones: undefined,
    mapsUrl: undefined,
  });
  expect(
    clinicContactValue(
      [{ number: "01012345678", kind: "mobile" }],
      "",
      "en",
      current,
    ).phones,
  ).toEqual([{ number: "01012345678", kind: "mobile" }]);
});

test("new or explicitly migrated contacts reject legacy free-text numbers", () => {
  const current = { phone: "01012345678 / 0212345678" };
  expect(() => clinicContactValue(clinicPhones(current), "", "en")).toThrow(
    /phone number/,
  );
  expect(() =>
    clinicContactValue(
      [{ number: current.phone, kind: "landline" }],
      "",
      "en",
      current,
    ),
  ).toThrow(/phone number/);
  expect(() =>
    clinicContactValue(
      [...clinicPhones(current), { number: "01000000000", kind: "mobile" }],
      "",
      "en",
      current,
    ),
  ).toThrow(/phone number/);
});

test("map links reject credentials and literal whitespace or controls", () => {
  const phones = [{ number: "01012345678", kind: "mobile" }];
  for (const map of [
    "https://user:password@maps.example/clinic",
    "https://@maps.example/clinic",
    "https:///maps",
    "https:maps.example/clinic",
    "https://maps.example/clinic?q=New Cairo",
    "https://maps.example/cli\nnic",
    "https://maps.example/cli\u0001nic",
  ])
    expect(() => clinicContactValue(phones, map, "en")).toThrow(/HTTPS/);
  expect(
    clinicContactValue(
      phones,
      " https://maps.example/clinic?q=New%20Cairo ",
      "en",
    ).mapsUrl,
  ).toBe("https://maps.example/clinic?q=New%20Cairo");
});

test("localized contact descriptions are trimmed separately and retain the legacy fallback", () => {
  expect(
    clinicContactValue(
      [
        {
          number: "01012345678",
          kind: "mobile",
          label: " Legacy reception ",
          labelAr: " استقبال العيادة ",
          labelEn: " Clinic reception ",
        },
      ],
      "",
      "en",
    ).phones,
  ).toEqual([
    {
      number: "01012345678",
      kind: "mobile",
      label: "Legacy reception",
      labelAr: "استقبال العيادة",
      labelEn: "Clinic reception",
    },
  ]);
});

test("loading stored contacts keeps both language descriptions and opaque metadata", () => {
  const stored = {
    phones: [
      {
        number: "01012345678",
        kind: "whatsapp",
        label: "Previous description",
        labelAr: "حجز المواعيد",
        labelEn: "Appointment booking",
        imported: { source: "fixture" },
      },
    ],
  };
  expect(clinicPhones(stored)).toEqual(stored.phones);
  expect(
    clinicContactValue(clinicPhones(stored), "", "ar", stored).phones,
  ).toEqual(stored.phones);
});

for (const field of ["labelAr", "labelEn"] as const) {
  test(`${field} descriptions allow 100 Unicode characters and reject 101`, () => {
    const contact = { number: "01012345678", kind: "mobile" };
    expect(
      clinicContactValue([{ ...contact, [field]: "🩺".repeat(100) }], "", "en")
        .phones[0][field],
    ).toBe("🩺".repeat(100));
    expect(() =>
      clinicContactValue([{ ...contact, [field]: "🩺".repeat(101) }], "", "en"),
    ).toThrow(/100/);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`initial ${lang} setup exposes separate optional Arabic and English descriptions with matching directions`, async () => {
    const html = await setupMarkup(lang);
    for (const [label, direction] of [
      [lang === "ar" ? "الوصف بالعربية" : "Description in Arabic", "rtl"],
      [lang === "ar" ? "الوصف بالإنجليزية" : "Description in English", "ltr"],
    ]) {
      const input = html.match(
        new RegExp(`<label[^>]*><span>${label}</span>(<input[^>]*>)</label>`),
      )?.[1];
      expect(input, label).toBeDefined();
      expect(input).toContain(`dir="${direction}"`);
      expect(input).not.toContain("required");
    }
  });

  test(`${lang} contact labels omit row numbers while removal stays unambiguous`, async () => {
    const html = await setupMarkup(
      lang,
      createElement(ClinicContactFields, {
        phones: [
          { number: "01012345678", kind: "mobile" },
          { number: "0212345678", kind: "other", label: "Reception" },
        ],
        onPhonesChange: () => {},
      }),
    );
    const visibleLabels = [...html.matchAll(/<span>(.*?)<\/span>/g)].map(
      (match) => match[1].replace(/<[^>]*>/g, "").trim(),
    );
    for (const text of visibleLabels)
      expect(text).not.toMatch(/(?:Phone|رقم|نوع|وصف).*\d/);
    expect(html).toContain(
      lang === "ar"
        ? 'aria-label="حذف رقم الهاتف 1"'
        : 'aria-label="Remove Phone Number 1"',
    );
    expect(html).toContain(
      lang === "ar"
        ? 'aria-label="حذف رقم الهاتف 2"'
        : 'aria-label="Remove Phone Number 2"',
    );
  });

  test(`${lang} contact fields retain and require bilingual multiline addresses`, async () => {
    const html = await setupMarkup(
      lang,
      createElement(ClinicContactFields, {
        current: {
          address: "العنوان العربي\nالطابق الأول",
          addressEn: "English address\nFirst floor",
        },
        phones: [{ number: "01012345678", kind: "mobile" }],
        onPhonesChange: () => {},
      }),
    );
    const address = html.match(/<textarea[^>]*name="address"[^>]*>/)?.[0];
    const addressEn = html.match(/<textarea[^>]*name="addressEn"[^>]*>/)?.[0];
    expect(address).toContain("required");
    expect(addressEn).toBeDefined();
    expect(addressEn).toContain("required");
    expect(html).toContain("العنوان العربي\nالطابق الأول");
    expect(html).toContain("English address\nFirst floor");
  });
}

test("per-day hours override legacy hours and exclude closed draft rows", () => {
  const days = workingDays({
    days: [0, 1],
    opens: "08:00",
    closes: "16:00",
    weeklyHours: [
      { day: 0, opens: "09:30", closes: "13:00" },
      { day: 2, opens: "12:00", closes: "18:30" },
    ],
  });
  days[0].enabled = false;
  expect(weeklyScheduleValue(days, "en")).toEqual({
    days: [2],
    opens: "12:00",
    closes: "18:30",
    weeklyHours: [{ day: 2, opens: "12:00", closes: "18:30" }],
  });
  expect(days[0].periods[0].opens).toBe("09:30");
});

test("a day keeps several separate periods in order and rejects overlaps", () => {
  const weeklyHours = [
    { day: 0, opens: "09:00", closes: "12:00" },
    { day: 0, opens: "17:00", closes: "21:00" },
    { day: 2, opens: "10:00", closes: "14:00" },
  ];
  const days = workingDays({ weeklyHours: [...weeklyHours].reverse() });
  expect(days[0].periods).toHaveLength(2);
  expect(weeklyScheduleValue(days, "en")).toEqual({
    days: [0, 2],
    opens: "09:00",
    closes: "12:00",
    weeklyHours,
  });
  for (const opens of ["11:00", "12:00"]) {
    days[0].periods[1].opens = opens;
    expect(() => weeklyScheduleValue(days, "en")).toThrow(/Sunday overlap/);
  }
});

test("typed contacts retain order, mirror the first number and accept an optional HTTPS map", () => {
  const phones = [
    { number: " 0212345678 ", kind: "landline" },
    { number: "01012345678", kind: "whatsapp" },
    { number: "0200000000", kind: "other", label: " Reception " },
  ];
  expect(
    clinicContactValue(phones, " https://maps.example/clinic ", "en"),
  ).toEqual({
    phone: "0212345678",
    mapsUrl: "https://maps.example/clinic",
    phones: [
      { number: "0212345678", kind: "landline" },
      { number: "01012345678", kind: "whatsapp" },
      { number: "0200000000", kind: "other", label: "Reception" },
    ],
  });
  expect(clinicContactValue(phones, "", "en").mapsUrl).toBeUndefined();
  expect(() =>
    clinicContactValue(phones, "http://maps.example/clinic", "en"),
  ).toThrow(/HTTPS/);
});

for (const lang of ["ar", "en"] as const) {
  test(`initial ${lang} setup supports multiline clinic details and an optional map link`, async () => {
    const html = await setupMarkup(lang);
    for (const name of ["specialtyAr", "specialtyEn", "address", "addressEn"])
      expect(html).toMatch(new RegExp(`<textarea[^>]*name="${name}"`));
    const mapInput = html.match(/<input[^>]*name="mapsUrl"[^>]*>/)?.[0];
    expect(mapInput).toContain('type="url"');
    expect(mapInput).not.toContain("required");
  });

  test(`initial ${lang} setup defers visit rules and required measurements to Settings`, async () => {
    const html = await setupMarkup(lang);
    for (const section of ["setup-visits", "setup-booking", "setup-clinical"]) {
      expect(html).not.toContain(`id="${section}"`);
      expect(html).not.toContain(`href="#${section}"`);
    }
    for (const name of ["duration", "price", "urgentPrice"])
      expect(html).not.toContain(`name="${name}"`);
    expect(html).not.toContain("setup-measurements");
    const links = [...html.matchAll(/href="#(setup-[^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(links).toEqual([
      "setup-token",
      "setup-identity",
      "setup-contact",
      "setup-hours",
      "setup-services",
      "setup-workflow",
      "setup-admin",
    ]);
    // The workflow mode is chosen during setup, with separate workspaces first.
    expect(html).toContain('id="setup-workflow"');
    expect(html).toContain('value="separate"');
    expect(html).toContain('value="combined"');
    expect(html).toContain(
      lang === "ar" ? "شعار العيادة بالعربية" : "Clinic Slogan in Arabic",
    );
    expect(html).toContain(
      lang === "ar" ? "شعار العيادة بالإنجليزية" : "Clinic Slogan in English",
    );
    expect(html).not.toContain("سلوجان");
  });
}
