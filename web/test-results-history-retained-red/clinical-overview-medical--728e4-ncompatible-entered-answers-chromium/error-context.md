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
      - text: Chronic-condition status unknown; no assessment recorded. Chronic-condition status unknown; no assessment recorded.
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
      - radio "A" [checked] [disabled]
      - text: A
    - paragraph: Recorded allergies are preserved and remain in the patient summary.
  - button "Edit"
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
  10  | test("medical history reviews changed settings without losing incompatible entered answers", async ({
  11  |   page,
  12  | }) => {
  13  |   await fixture(page, {
  14  |     lang: "en",
  15  |     medicalHistoryFields: [
  16  |       {
  17  |         id: "birthHistory",
  18  |         nameAr: "تاريخ الولادة",
  19  |         nameEn: "Birth history",
  20  |         type: "textarea",
  21  |         enabled: true,
  22  |       },
  23  |       {
  24  |         id: "details",
  25  |         nameAr: "تفاصيل",
  26  |         nameEn: "Details",
  27  |         type: "text",
  28  |         enabled: true,
  29  |       },
  30  |     ],
  31  |   });
  32  |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  33  |   await page
  34  |     .getByRole("button", { name: "Medical history", exact: true })
  35  |     .click();
  36  |   const form = page.locator(".medical-history-form");
  37  |   await form.getByRole("button", { name: "Edit", exact: true }).click();
  38  |   await form
  39  |     .getByLabel("Birth history", { exact: true })
  40  |     .fill("Unsaved birth details");
  41  |   await form
  42  |     .getByLabel("Details", { exact: true })
  43  |     .fill("Unsaved previous detail");
  44  |   await page.route("**/api/v1/staff/clinical-master-data", (route) =>
  45  |     route.fulfill({
  46  |       json: {
  47  |         data: {
  48  |           version: 1,
  49  |           value: {
  50  |             medicalHistoryFields: [
  51  |               {
  52  |                 id: "details",
  53  |                 nameAr: "تفاصيل",
  54  |                 nameEn: "Details",
  55  |                 type: "radio",
  56  |                 enabled: true,
  57  |                 required: true,
  58  |                 options: [{ id: "a", nameAr: "أ", nameEn: "A" }],
  59  |               },
  60  |             ],
  61  |           },
  62  |         },
  63  |       },
  64  |     }),
  65  |   );
  66  |   let rejected = false;
  67  |   await page.route("**/api/v1/staff/clinical-profiles", async (route) => {
  68  |     if (route.request().method() === "POST" && !rejected) {
  69  |       rejected = true;
  70  |       await route.fulfill({
  71  |         status: 409,
  72  |         json: { error: { code: "conflict", message: "Settings changed" } },
  73  |       });
  74  |     } else await route.fallback();
  75  |   });
  76  |   await form.getByRole("button", { name: "Save", exact: true }).click();
  77  |   await form
  78  |     .getByRole("button", { name: "Review current fields", exact: true })
  79  |     .click();
  80  |   const retained = form.locator(".medical-history-archive");
  81  |   await expect(retained).toContainText("Unsaved birth details");
  82  |   await expect(retained).toContainText("Unsaved previous detail");
  83  |   await form.getByRole("radio", { name: "A", exact: true }).check();
  84  |   await form.getByRole("button", { name: "Save", exact: true }).click();
  85  |   await expect(
  86  |     form.getByRole("button", { name: "Edit", exact: true }),
  87  |   ).toBeEnabled();
  88  |   await page.reload();
  89  |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  90  |   await page.getByRole("button", {name:"Medical history",exact:true}).click();
> 91  |   await expect(form.locator(".medical-history-archive")).toContainText("Unsaved birth details");
      |                                                          ^ Error: expect(locator).toContainText(expected) failed
  92  |   await expect(form.locator(".medical-history-archive")).toContainText("Unsaved previous detail");
  93  | });
  94  | 
  95  | for (const lang of ["ar", "en"] as const)
  96  |   test(`${lang} configured medical history controls sections and typed answers through save and reload`, async ({
  97  |     page,
  98  |   }) => {
  99  |     const ar = lang === "ar";
  100 |     const options = [
  101 |       { id: "a", nameAr: "اختيار أ", nameEn: "Choice A" },
  102 |       { id: "b", nameAr: "اختيار ب", nameEn: "Choice B" },
  103 |     ];
  104 |     const fields = [
  105 |       {
  106 |         id: "allergy",
  107 |         type: "allergies",
  108 |         nameAr: "حساسية الطفل",
  109 |         nameEn: "Child allergies",
  110 |         enabled: true,
  111 |         required: true,
  112 |       },
  113 |       {
  114 |         id: "conditions",
  115 |         type: "chronic_conditions",
  116 |         nameAr: "الأمراض المزمنة",
  117 |         nameEn: "Chronic conditions",
  118 |         enabled: false,
  119 |       },
  120 |       {
  121 |         id: "birthHistory",
  122 |         type: "textarea",
  123 |         nameAr: "تاريخ الولادة",
  124 |         nameEn: "Birth history",
  125 |         enabled: true,
  126 |       },
  127 |       {
  128 |         id: "score",
  129 |         type: "number",
  130 |         nameAr: "عدد مرات سابقة",
  131 |         nameEn: "Previous count",
  132 |         enabled: true,
  133 |         required: true,
  134 |       },
  135 |       {
  136 |         id: "flag",
  137 |         type: "checkbox",
  138 |         nameAr: "تأكيد اختياري",
  139 |         nameEn: "Optional confirmation",
  140 |         enabled: true,
  141 |       },
  142 |       {
  143 |         id: "multiple",
  144 |         type: "multiselect",
  145 |         nameAr: "تفاصيل متعددة",
  146 |         nameEn: "Multiple details",
  147 |         enabled: true,
  148 |         options,
  149 |       },
  150 |       {
  151 |         id: "choice",
  152 |         type: "radio",
  153 |         nameAr: "التاريخ المسجل",
  154 |         nameEn: "Recorded history",
  155 |         enabled: true,
  156 |         required: true,
  157 |         options,
  158 |       },
  159 |       {
  160 |         id: "off",
  161 |         type: "text",
  162 |         nameAr: "بند معطل",
  163 |         nameEn: "Disabled field",
  164 |         enabled: false,
  165 |       },
  166 |     ];
  167 |     const f = await fixture(page, { lang, medicalHistoryFields: fields });
  168 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  169 |     await page
  170 |       .getByRole("button", {
  171 |         name: ar ? "التاريخ المرضى" : "Medical history",
  172 |         exact: true,
  173 |       })
  174 |       .click();
  175 |     const form = page.locator(".medical-history-form");
  176 |     await expect(
  177 |       form.getByRole("heading", {
  178 |         name: ar ? "حساسية الطفل" : "Child allergies",
  179 |       }),
  180 |     ).toBeVisible();
  181 |     await expect(
  182 |       form.getByRole("heading", {
  183 |         name: ar ? "الأمراض المزمنة" : "Chronic conditions",
  184 |         exact: true,
  185 |       }),
  186 |     ).toHaveCount(0);
  187 |     await expect(
  188 |       form.getByLabel(ar ? "بند معطل" : "Disabled field", { exact: true }),
  189 |     ).toHaveCount(0);
  190 |     await form
  191 |       .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
```