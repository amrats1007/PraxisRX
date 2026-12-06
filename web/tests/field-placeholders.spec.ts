import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { fieldPlaceholder } from "../src/shared/field-placeholder";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    contents: `
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {AppContext,Field} from './src/shared/ui';
      import {ExaminationInput} from './src/clinical/examination-fields';
      import {MeasurementFieldInput} from './src/measurements/measurement-input-group';
      import {ClinicalNoteField} from './src/clinical/clinical-note-field';
      import {PatientSearch} from './src/patients/patient-search';
      import {FileText} from 'lucide-react';
      import {dictionary} from './src/shared/i18n';
      import {observePlaceholderAlignment} from './src/shared/placeholder-alignment';
      function Fixture(){
        const [lang,setLang]=useState(location.hash.slice(1));
        const [nativeDate,setNativeDate]=useState('');
        window.setNativeHintDate=setNativeDate;
        window.switchHintLanguage=()=>setLang(l=>l==='ar'?'en':'ar');
        const ar=lang==='ar',label=(a,e)=>ar?a:e;
        return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{portal:'staff',permissions:['patients.read']},epochs:{patients:0}}}><form id="hints">
          <PatientSearch value="" onSelect={()=>{}} onNew={()=>{}} showNew={false}/>
          <Field name="name" label={label('الاسم','Name')}/>
          <Field name="readonly-hint" label={label('للقراءة فقط','Read only')} readOnly/>
          <Field name="disabled-hint" label={label('غير متاح','Unavailable')} disabled/>
          <div id="reception-registration-dialog" className="registration-design">
            <Field name="registration-hint" label={label('العنوان','Address')}/>
          </div>
          <select name="all-filter" aria-label="All filter"><option value="">{label('الكل','All')}</option><option value="active">{label('نشط','Active')}</option></select>
          <Field name="mixed-label" label={label('سبب القرار لـ Alex','Decision reason for أحمد')}/>
          <Field name="latin-label" label="LDL"/>
          <Field name="notes" type="textarea" label={label('ملاحظات','Notes')}/>
          <Field name="search" type="search" label={label('بحث الحسابات','Search accounts')}/>
          <Field name="custom" label={label('البريد الإلكتروني','Email')} placeholder="name@example.com"/>
          <Field name="blank-custom" label={label('رقم الهاتف','Phone number')} placeholder="   " type="tel"/>
          <Field name="amount" type="number" label={label('المبلغ','Amount')} defaultValue={0}/>
          <Field name="date" type="date" label={label('التاريخ','Date')} defaultValue="2026-10-27"/>
          <Field name="empty-date" type="date" label={label('تاريخ فارغ','Empty date')}/>
          <Field name="empty-time" type="time" label={label('وقت فارغ','Empty time')}/>
          <Field name="readonly-date" type="date" label="Read-only date" readOnly/>
          <Field name="controlled-date" type="date" label="Controlled date" value={nativeDate} onValue={setNativeDate}/>
          <Field name="choice" label={label('الحالة','Status')} options={[{value:'active',label:label('نشط','Active')}]} required/>
          <Field name="saved-choice" label={label('الحالة المحفوظة','Saved status')} options={[{value:'active',label:label('نشط','Active')}]} defaultValue="active"/>
          <ClinicalNoteField name="doctor-note" label={label('ملاحظة للطبيب','Note for the doctor')} placeholder="" Icon={FileText}/>
          <ExaminationInput field={{id:'finding',type:'textarea',nameAr:'نتيجة الفحص',nameEn:'Examination finding'}} value="" onChange={()=>{}}/>
          <ExaminationInput field={{id:'latin-finding',type:'text',nameAr:'LDL',nameEn:'LDL'}} value="" onChange={()=>{}}/>
          <ExaminationInput field={{id:'exam-choice',type:'select',nameAr:'اختيار الفحص',nameEn:'Examination choice',options:[{id:'normal',nameAr:'طبيعي',nameEn:'Normal'}]}} value="" onChange={()=>{}}/>
          <MeasurementFieldInput field={{key:'measurement-note',type:'textarea',nameAr:'نص القياس',nameEn:'Measurement text'}}/>
          <MeasurementFieldInput field={{key:'weight',type:'number',unit:'kg',nameAr:'الوزن',nameEn:'Weight'}}/>
          <MeasurementFieldInput field={{key:'unitless',type:'number',nameAr:'ALT',nameEn:'ALT'}}/>
        </form></AppContext.Provider>;
      }
      observePlaceholderAlignment();
      createRoot(document.getElementById('root')).render(<Fixture/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const styles = [
  "style.css",
  "shared/design-system.css",
  "registration/registration-design.css",
  "shared/system-theme.css",
  "shared/placeholder-alignment.css",
]
  .map((name) =>
    readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8"),
  )
  .join("\n");

for (const lang of ["ar", "en"] as const)
  test(`${lang} fields provide useful hints while preserving custom text, defaults and configured fields`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.route("https://field-hints.praxisrx.invalid/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}" dir="${ar ? "rtl" : "ltr"}"><head><style>${styles}</style></head><body><div id="root"></div></body></html>`,
      }),
    );
    await page.goto(`https://field-hints.praxisrx.invalid/#${lang}`);
    await page.addScriptTag({ content: script });
    const name = page.locator('[name="name"]');
    await expect(
      page.getByRole("combobox", {
        name: ar ? "البحث عن المريض" : "Search Patient",
      }),
    ).toHaveAttribute("placeholder", ar ? "ابحث عن المريض" : "Search patient");
    await expect(name).toHaveAttribute(
      "placeholder",
      ar ? "أدخل الاسم" : "Enter name",
    );
    await expect(page.locator('[name="mixed-label"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل سبب القرار لـ Alex" : "Enter decision reason for أحمد",
    );
    await expect(page.locator('[name="latin-label"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل LDL" : "Enter LDL",
    );
    await expect(
      page.locator('[name="examination-latin-finding"]'),
    ).toHaveAttribute("placeholder", ar ? "أدخل LDL" : "Enter LDL");
    await expect(page.locator('[name="unitless"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل ALT" : "Enter ALT",
    );
    await expect(
      page.locator('[name="examination-exam-choice"] option').first(),
    ).toHaveText(ar ? "اختر اختيار الفحص" : "Choose examination choice");
    await expect(page.locator('[name="notes"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل ملاحظات" : "Enter notes",
    );
    await expect(page.locator('[name="search"]')).toHaveAttribute(
      "placeholder",
      ar ? "ابحث عن الحسابات" : "Search accounts",
    );
    await expect(page.locator('[name="custom"]')).toHaveAttribute(
      "placeholder",
      "name@example.com",
    );
    await expect(page.locator('[data-phone-name="blank-custom"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل رقم الهاتف" : "Enter phone number",
    );
    await expect(page.locator('[name="amount"]')).toHaveValue("0");
    await expect(page.locator('[name="date"]')).toHaveValue("2026-10-27");
    await expect(page.locator('[name="date"]')).not.toHaveAttribute(
      "placeholder",
    );
    await expect(page.locator('[name="choice"] option[value=""]')).toHaveText(
      ar ? "اختر الحالة" : "Choose status",
    );
    await expect(page.locator('[name="choice"]')).toHaveValue("");
    await expect(page.locator('[name="saved-choice"]')).toHaveValue("active");
    await expect(page.locator('[name="doctor-note"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل ملاحظة للطبيب" : "Enter note for the doctor",
    );
    await expect(
      page.getByRole("textbox", {
        name: ar ? "نتيجة الفحص" : "Examination finding",
        exact: true,
      }),
    ).toHaveAttribute(
      "placeholder",
      ar ? "أدخل نتيجة الفحص" : "Enter examination finding",
    );
    await expect(
      page.getByRole("textbox", {
        name: ar ? "نص القياس" : "Measurement text",
        exact: true,
      }),
    ).toHaveAttribute(
      "placeholder",
      ar ? "أدخل نص القياس" : "Enter measurement text",
    );
    await expect(
      page.getByRole("spinbutton", {
        name: ar ? "الوزن" : "Weight",
        exact: true,
      }),
    ).toHaveAttribute("placeholder", ar ? "كيلوجرام" : "kg");
    await name.fill("Saved draft");
    await name.focus();
    await page.evaluate(() => (window as any).switchHintLanguage());
    await expect(name).toHaveAttribute(
      "placeholder",
      ar ? "Enter name" : "أدخل الاسم",
    );
    await expect(name).toHaveValue("Saved draft");
    await expect(name).toBeFocused();
    await expect(page.locator('[name="saved-choice"]')).toHaveValue("active");
    expect(
      await page
        .locator("#hints")
        .evaluate((form) =>
          Object.fromEntries(new FormData(form as HTMLFormElement)),
        ),
    ).toMatchObject({
      name: "Saved draft",
      amount: "0",
      date: "2026-10-27",
      "saved-choice": "active",
    });
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} placeholders stay visually distinct across themes and return to value styling on entry`, async ({
    page,
  }) => {
    await page.route("https://field-appearance.praxisrx.invalid/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><style>${styles}</style></head><body><div id="root"></div></body></html>`,
      }),
    );
    await page.goto(`https://field-appearance.praxisrx.invalid/#${lang}`);
    await page.addScriptTag({ content: script });
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      const colors = await page.evaluate(() => {
        const probe = document.createElement("span");
        document.body.append(probe);
        probe.style.color = "var(--placeholder)";
        const hint = getComputedStyle(probe).color;
        probe.style.color = "var(--text)";
        const value = getComputedStyle(probe).color;
        probe.remove();
        return { hint, value };
      });
      expect(colors.hint).not.toBe(colors.value);
      for (const name of [
        "name",
        "readonly-hint",
        "disabled-hint",
        "registration-hint",
        "notes",
        "custom",
        "blank-custom",
        "weight",
      ]) {
        const appearance = await page
          .locator(`[name="${name}"]:not([type="hidden"]), [data-phone-name="${name}"]`)
          .evaluate((element) => {
            const hint = getComputedStyle(element, "::placeholder");
            return {
              color: hint.color,
              weight: hint.fontWeight,
              fill: hint.getPropertyValue("-webkit-text-fill-color"),
              opacity: hint.opacity,
            };
          });
        expect(appearance.color, `${theme} ${name}`).toBe(colors.hint);
        expect(appearance.weight).toBe("400");
        expect(appearance.opacity).toBe("1");
        if (appearance.fill) expect(appearance.fill).toBe(colors.hint);
      }
      const choice = page.locator('[name="choice"]');
      await choice.selectOption("");
      await expect(choice).toHaveCSS("color", colors.hint);
      await expect(choice.locator('option[value="active"]')).toHaveCSS(
        "color",
        colors.value,
      );
      await choice.selectOption("active");
      await expect(choice).toHaveCSS("color", colors.value);
      await expect(choice).toHaveCSS("font-size", "16px");
      await expect(page.locator('[name="all-filter"]')).toHaveCSS(
        "color",
        colors.value,
      );
      await expect(page.locator('[name="all-filter"]')).toHaveCSS(
        "font-size",
        "16px",
      );
      const name = page.locator('[name="name"]');
      await name.fill(lang === "ar" ? "قيمة مكتوبة" : "Entered value");
      await expect(name).toHaveCSS("color", colors.value);
      await expect(name).toHaveCSS("font-weight", "600");
      await expect(name).toHaveCSS("font-size", "16px");
      await name.clear();
      await expect(name).toHaveValue("");
      const emptyTime = page.locator('[name="empty-time"]');
      await expect(emptyTime).toHaveAttribute("data-native-placeholder", "");
      await expect(emptyTime).toHaveCSS("color", colors.hint);
      for (const label of [
        lang === "ar" ? "تاريخ فارغ" : "Empty date",
        "Read-only date",
        "Controlled date",
      ]) {
        const control = page.getByLabel(label, { exact: true });
        await expect(control).toHaveAttribute(
          "placeholder",
          lang === "ar" ? "YYYY/MM/DD" : "DD/MM/YYYY",
        );
        await expect(control).toHaveValue("");
      }
      const date = page.getByLabel(
        lang === "ar" ? "تاريخ فارغ" : "Empty date",
        { exact: true },
      );
      await date.fill(lang === "ar" ? "2026/10/29" : "29/10/2026");
      await date.blur();
      await expect(date).toHaveCSS("color", colors.value);
      await page
        .locator("#hints")
        .evaluate((form) => (form as HTMLFormElement).reset());
      await expect(date).toHaveValue("");
      const controlledDate = page.getByLabel("Controlled date", {
        exact: true,
      });
      await page.evaluate(() =>
        (window as any).setNativeHintDate("2026-10-29"),
      );
      await expect(controlledDate).toHaveValue(
        lang === "ar" ? "2026/10/29" : "29/10/2026",
      );
      await expect(controlledDate).toHaveCSS("color", colors.value);
      await page.evaluate(() => (window as any).setNativeHintDate(""));
      await expect(controlledDate).toHaveValue("");
    }
  });

test("hint generation respects native types and existing instruction labels", () => {
  for (const type of [
    "checkbox",
    "radio",
    "file",
    "range",
    "color",
    "date",
    "time",
    "datetime-local",
    "month",
    "week",
    "hidden",
    "button",
    "submit",
    "reset",
  ])
    expect(fieldPlaceholder("Label", type)).toBeUndefined();
  expect(fieldPlaceholder("الاسم *")).toBe("أدخل الاسم");
  expect(fieldPlaceholder("أدخل ملاحظة", "textarea")).toBe("أدخل ملاحظة");
  expect(fieldPlaceholder("Enter name")).toBe("Enter name");
  expect(fieldPlaceholder("ابحث عن المريض", "search")).toBe("ابحث عن المريض");
  expect(fieldPlaceholder("البحث عن المريض", "search")).toBe("ابحث عن المريض");
  expect(fieldPlaceholder("Search", "search")).toBe("Search...");
  expect(fieldPlaceholder("اختر الحالة", "select")).toBe("اختر الحالة");
  expect(fieldPlaceholder("Select status", "select")).toBe("Select status");
  expect(fieldPlaceholder("Decision reason for أحمد", "textarea")).toBe(
    "Enter decision reason for أحمد",
  );
  expect(fieldPlaceholder("LDL", "text", "ar")).toBe("أدخل LDL");
  // English hints read as sentences: the label's leading capital is lowered,
  // except for acronyms, mixed-case brands and language names.
  expect(fieldPlaceholder("Clinic Name in Arabic")).toBe(
    "Enter clinic name in Arabic",
  );
  expect(fieldPlaceholder("Visit Type", "select")).toBe("Choose visit type");
  expect(fieldPlaceholder("Patients", "search")).toBe("Search patients");
  expect(fieldPlaceholder("National ID")).toBe("Enter national ID");
  expect(fieldPlaceholder("LDL")).toBe("Enter LDL");
  expect(fieldPlaceholder("WhatsApp number")).toBe("Enter WhatsApp number");
  expect(fieldPlaceholder("English Role Name")).toBe("Enter English role name");
  expect(fieldPlaceholder("Z-Score")).toBe("Enter Z-score");
});
