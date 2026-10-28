import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { fieldPlaceholder } from "../src/field-placeholder";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    contents: `
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {AppContext,Field} from './src/ui';
      import {ExaminationInput} from './src/examination-fields';
      import {MeasurementFieldInput} from './src/measurement-input-group';
      import {ClinicalNoteField} from './src/clinical-note-field';
      import {PatientSearch} from './src/patient-search';
      import {FileText} from 'lucide-react';
      import {dictionary} from './src/i18n';
      import {observePlaceholderAlignment} from './src/placeholder-alignment';
      function Fixture(){
        const [lang,setLang]=useState(location.hash.slice(1));
        window.switchHintLanguage=()=>setLang(l=>l==='ar'?'en':'ar');
        const ar=lang==='ar',label=(a,e)=>ar?a:e;
        return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{portal:'staff',permissions:['patients.read']},epochs:{patients:0}}}><form id="hints">
          <PatientSearch value="" onSelect={()=>{}} onNew={()=>{}} showNew={false}/>
          <Field name="name" label={label('الاسم','Name')}/>
          <Field name="mixed-label" label={label('سبب القرار لـ Alex','Decision reason for أحمد')}/>
          <Field name="latin-label" label="LDL"/>
          <Field name="notes" type="textarea" label={label('ملاحظات','Notes')}/>
          <Field name="search" type="search" label={label('بحث الحسابات','Search accounts')}/>
          <Field name="custom" label={label('البريد الإلكتروني','Email')} placeholder="name@example.com"/>
          <Field name="blank-custom" label={label('رقم الهاتف','Phone number')} placeholder="   " type="tel"/>
          <Field name="amount" type="number" label={label('المبلغ','Amount')} defaultValue={0}/>
          <Field name="date" type="date" label={label('التاريخ','Date')} defaultValue="2026-10-27"/>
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
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const styles = ["style.css", "placeholder-alignment.css"]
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
        name: ar ? "البحث عن المريض" : "Search patient",
      }),
    ).toHaveAttribute("placeholder", ar ? "ابحث عن المريض" : "Search patient");
    await expect(name).toHaveAttribute(
      "placeholder",
      ar ? "أدخل الاسم" : "Enter Name",
    );
    await expect(page.locator('[name="mixed-label"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل سبب القرار لـ Alex" : "Enter Decision reason for أحمد",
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
    ).toHaveText(ar ? "اختر اختيار الفحص" : "Choose Examination choice");
    await expect(page.locator('[name="notes"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل ملاحظات" : "Enter Notes",
    );
    await expect(page.locator('[name="search"]')).toHaveAttribute(
      "placeholder",
      ar ? "ابحث عن الحسابات" : "Search accounts",
    );
    await expect(page.locator('[name="custom"]')).toHaveAttribute(
      "placeholder",
      "name@example.com",
    );
    await expect(page.locator('[name="blank-custom"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل رقم الهاتف" : "Enter Phone number",
    );
    await expect(page.locator('[name="amount"]')).toHaveValue("0");
    await expect(page.locator('[name="date"]')).toHaveValue("2026-10-27");
    await expect(page.locator('[name="date"]')).not.toHaveAttribute(
      "placeholder",
    );
    await expect(page.locator('[name="choice"] option[value=""]')).toHaveText(
      ar ? "اختر الحالة" : "Choose Status",
    );
    await expect(page.locator('[name="choice"]')).toHaveValue("");
    await expect(page.locator('[name="saved-choice"]')).toHaveValue("active");
    await expect(page.locator('[name="doctor-note"]')).toHaveAttribute(
      "placeholder",
      ar ? "أدخل ملاحظة للطبيب" : "Enter Note for the doctor",
    );
    await expect(
      page.getByRole("textbox", {
        name: ar ? "نتيجة الفحص" : "Examination finding",
        exact: true,
      }),
    ).toHaveAttribute(
      "placeholder",
      ar ? "أدخل نتيجة الفحص" : "Enter Examination finding",
    );
    await expect(
      page.getByRole("textbox", {
        name: ar ? "نص القياس" : "Measurement text",
        exact: true,
      }),
    ).toHaveAttribute(
      "placeholder",
      ar ? "أدخل نص القياس" : "Enter Measurement text",
    );
    await expect(
      page.getByRole("spinbutton", {
        name: ar ? "الوزن" : "Weight",
        exact: true,
      }),
    ).toHaveAttribute("placeholder", "kg");
    await name.fill("Saved draft");
    await name.focus();
    await page.evaluate(() => (window as any).switchHintLanguage());
    await expect(name).toHaveAttribute(
      "placeholder",
      ar ? "Enter Name" : "أدخل الاسم",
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
    "Enter Decision reason for أحمد",
  );
  expect(fieldPlaceholder("LDL", "text", "ar")).toBe("أدخل LDL");
});
