# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: clinical-overview.spec.ts >> medical history reviews changed settings without losing incompatible entered answers
- Location: tests\clinical-overview.spec.ts:10:1

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('.medical-history-form').locator('.medical-history-archive')
Expected substring: "Unsaved birth details"
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toContainText" locator('.medical-history-form').locator('.medical-history-archive') with timeout 5000ms
  - waiting for locator('.medical-history-form').locator('.medical-history-archive')

```

```yaml
- banner:
  - button "Workspace home": Synthetic clinic
  - button "Doctor workspace"
  - img
  - text: Connected to server
  - button "Install app"
  - button "Language"
  - button "Appearance"
  - button "Change password": Synthetic doctor
  - button "Sign out"
  - button "Notifications":
    - img
- main:
  - region "Patients in the room":
    - heading "Patients in the room" [level=2]:
      - img
      - text: Patients in the room
    - text: "3"
    - button "آدم أحمد · Record 2046" [pressed]:
      - strong: آدم أحمد
      - img
      - text: Urgent Record 2046 5 years 5 months In room
      - time: 10:15
    - 'button "Finish consultation: آدم أحمد"'
    - button "ليلى عمر · Record 2047":
      - strong: ليلى عمر
      - text: Record 2047 5 years 5 months In room
      - time: 10:20
    - 'button "Finish consultation: ليلى عمر"'
    - button "سليم يوسف · Record 2048":
      - strong: سليم يوسف
      - text: Record 2048 5 years 5 months In room
      - time: 10:25
    - 'button "Finish consultation: سليم يوسف"'
  - region "Patient and visit summary":
    - region "Recorded allergies":
      - strong:
        - img
        - text: Allergies
      - term: Trigger
      - definition:
        - strong: Penicillin
      - term: Reaction
      - definition: Rash
      - term: Severity
      - definition: Unknown
      - button "Details"
    - region "Recorded chronic conditions":
      - strong:
        - img
        - text: Chronic conditions
      - text: Chronic-condition status unknown; no assessment recorded.
    - strong: "Chief complaint:"
    - paragraph: سعال وحرارة منذ يومين
    - strong: "Measurements:"
    - text: "Weight: 18 kg Temperature: 38.2 °C Height: 108 cm"
    - heading "Previous tests" [level=3]:
      - img
      - text: Previous tests
    - button "All tests"
    - strong: CBC
    - text: Captured; not reviewed
    - button "View result CBC":
      - img
      - text: View result
    - strong: CRP
    - text: Awaiting result
    - button "Enter result CRP":
      - img
      - text: Enter result
    - heading "Vaccinations" [level=3]:
      - img
      - text: Vaccinations
    - button "Full history"
    - strong: MMR
    - text: 12/08/2026 Documented
    - strong: Influenza
    - text: 24/10/2026 In 7 days
    - strong: Hepatitis A
    - text: 10/10/2026 Recommended 7 days ago
  - navigation "Child care sections":
    - button "Complaint and measurements"
    - button "Medical history" [pressed]
    - button "Medical examination"
    - button "Diagnosis"
    - button "Treatment plan"
    - button "Growth"
    - button "Prescription"
    - button "Vaccination"
    - button "Follow-up"
    - button "Test"
  - group:
    - group "Details":
      - text: Details
      - radio "A"
      - text: A
    - paragraph: Recorded allergies are preserved and remain in the patient summary.
  - button "Save":
    - img
    - text: Save
- contentinfo:
  - text: PraxisRX
  - paragraph: Organized care, a secure record.
  - text: Version 1.0.0 Cairo time · EGP
  - navigation "Clinic policies":
    - button "Terms of use"
    - button "Privacy"
    - button "Refund"
  - paragraph:
    - text: PraxisRX is developed and owned by
    - link "MiskTech":
      - /url: https://misktech.vercel.app/
    - text: . All rights to the system are reserved.
- alert:
  - img
  - text: Settings changed
  - button "Close":
    - img
```

# Test source

```ts
  1   | import { expect, test, type Page } from "@playwright/test";
  2   | import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
  3   | import {
  4   |   vaccinationEntries,
  5   |   vaccinationPreview,
  6   | } from "../src/clinical-overview-model";
  7   | 
  8   | test.use({ serviceWorkers: "block" });
  9   | 
  10  | test("medical history reviews changed settings without losing incompatible entered answers", async ({ page }) => {
  11  |   await fixture(page, { lang: "en", medicalHistoryFields: [
  12  |     {id:"birthHistory",nameAr:"تاريخ الولادة",nameEn:"Birth history",type:"textarea",enabled:true},
  13  |     {id:"details",nameAr:"تفاصيل",nameEn:"Details",type:"text",enabled:true},
  14  |   ] });
  15  |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  16  |   await page.getByRole("button", {name:"Medical history",exact:true}).click();
  17  |   const form=page.locator(".medical-history-form");
  18  |   await form.getByRole("button",{name:"Edit",exact:true}).click();
  19  |   await form.getByLabel("Birth history",{exact:true}).fill("Unsaved birth details");
  20  |   await form.getByLabel("Details",{exact:true}).fill("Unsaved previous detail");
  21  |   await page.route("**/api/v1/staff/clinical-master-data",route=>route.fulfill({json:{data:{version:1,value:{medicalHistoryFields:[
  22  |     {id:"details",nameAr:"تفاصيل",nameEn:"Details",type:"radio",enabled:true,required:true,options:[{id:"a",nameAr:"أ",nameEn:"A"}]},
  23  |   ]}}}}));
  24  |   let rejected=false;
  25  |   await page.route("**/api/v1/staff/clinical-profiles",async route=>{
  26  |     if(route.request().method()==="POST"&&!rejected){
  27  |       rejected=true;
  28  |       await route.fulfill({status:409,json:{error:{code:"conflict",message:"Settings changed"}}});
  29  |     } else await route.fallback();
  30  |   });
  31  |   await form.getByRole("button",{name:"Save",exact:true}).click();
  32  |   await form.getByRole("button",{name:"Review current fields",exact:true}).click();
  33  |   const retained=form.locator(".medical-history-archive");
> 34  |   await expect(retained).toContainText("Unsaved birth details");
      |                          ^ Error: expect(locator).toContainText(expected) failed
  35  |   await expect(retained).toContainText("Unsaved previous detail");
  36  |   await form.getByRole("radio",{name:"A",exact:true}).check();
  37  |   await form.getByRole("button",{name:"Save",exact:true}).click();
  38  |   await expect(form.getByRole("button",{name:"Edit",exact:true})).toBeEnabled();
  39  | });
  40  | 
  41  | for (const lang of ["ar", "en"] as const)
  42  |   test(`${lang} configured medical history controls sections and typed answers through save and reload`, async ({
  43  |     page,
  44  |   }) => {
  45  |     const ar = lang === "ar";
  46  |     const options = [
  47  |       { id: "a", nameAr: "اختيار أ", nameEn: "Choice A" },
  48  |       { id: "b", nameAr: "اختيار ب", nameEn: "Choice B" },
  49  |     ];
  50  |     const fields = [
  51  |       {
  52  |         id: "allergy",
  53  |         type: "allergies",
  54  |         nameAr: "حساسية الطفل",
  55  |         nameEn: "Child allergies",
  56  |         enabled: true,
  57  |         required: true,
  58  |       },
  59  |       {
  60  |         id: "conditions",
  61  |         type: "chronic_conditions",
  62  |         nameAr: "الأمراض المزمنة",
  63  |         nameEn: "Chronic conditions",
  64  |         enabled: false,
  65  |       },
  66  |       {
  67  |         id: "birthHistory",
  68  |         type: "textarea",
  69  |         nameAr: "تاريخ الولادة",
  70  |         nameEn: "Birth history",
  71  |         enabled: true,
  72  |       },
  73  |       {
  74  |         id: "score",
  75  |         type: "number",
  76  |         nameAr: "عدد مرات سابقة",
  77  |         nameEn: "Previous count",
  78  |         enabled: true,
  79  |         required: true,
  80  |       },
  81  |       {
  82  |         id: "flag",
  83  |         type: "checkbox",
  84  |         nameAr: "تأكيد اختياري",
  85  |         nameEn: "Optional confirmation",
  86  |         enabled: true,
  87  |       },
  88  |       {
  89  |         id: "multiple",
  90  |         type: "multiselect",
  91  |         nameAr: "تفاصيل متعددة",
  92  |         nameEn: "Multiple details",
  93  |         enabled: true,
  94  |         options,
  95  |       },
  96  |       {
  97  |         id: "choice",
  98  |         type: "radio",
  99  |         nameAr: "التاريخ المسجل",
  100 |         nameEn: "Recorded history",
  101 |         enabled: true,
  102 |         required: true,
  103 |         options,
  104 |       },
  105 |       {
  106 |         id: "off",
  107 |         type: "text",
  108 |         nameAr: "بند معطل",
  109 |         nameEn: "Disabled field",
  110 |         enabled: false,
  111 |       },
  112 |     ];
  113 |     const f = await fixture(page, { lang, medicalHistoryFields: fields });
  114 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  115 |     await page
  116 |       .getByRole("button", {
  117 |         name: ar ? "التاريخ المرضى" : "Medical history",
  118 |         exact: true,
  119 |       })
  120 |       .click();
  121 |     const form = page.locator(".medical-history-form");
  122 |     await expect(
  123 |       form.getByRole("heading", {
  124 |         name: ar ? "حساسية الطفل" : "Child allergies",
  125 |       }),
  126 |     ).toBeVisible();
  127 |     await expect(
  128 |       form.getByRole("heading", {
  129 |         name: ar ? "الأمراض المزمنة" : "Chronic conditions",
  130 |         exact: true,
  131 |       }),
  132 |     ).toHaveCount(0);
  133 |     await expect(
  134 |       form.getByLabel(ar ? "بند معطل" : "Disabled field", { exact: true }),
```