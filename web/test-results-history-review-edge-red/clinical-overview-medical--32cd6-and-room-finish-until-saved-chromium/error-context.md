# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: clinical-overview.spec.ts >> medical history row removal blocks signing and room finish until saved
- Location: tests\clinical-overview.spec.ts:109:1

# Error details

```
Error: expect(locator).toBeEnabled() failed

Locator: locator('.medical-history-card').getByRole('button', { name: 'Sign', exact: true })
Expected: enabled
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeEnabled" locator('.medical-history-card').getByRole('button', { name: 'Sign', exact: true }) with timeout 5000ms
  - waiting for locator('.medical-history-card').getByRole('button', { name: 'Sign', exact: true })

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
        - strong: Latex
      - term: Reaction
      - definition: Itching
      - term: Severity
      - definition: moderate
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
    - region "Allergies":
      - heading "Allergies" [level=3]:
        - img
        - text: Allergies
      - text: Name Latex Reaction Itching Severity moderate
      - button "Add" [disabled]:
        - img
        - text: Add
    - region "Chronic conditions":
      - heading "Chronic conditions" [level=3]:
        - img
        - text: Chronic conditions
      - text: Name — Status Unknown Onset date — Notes —
    - text: Birth history
    - textbox "Birth history" [disabled]
    - text: Medical history
    - textbox "Medical history" [disabled]
    - text: Surgical history
    - textbox "Surgical history" [disabled]
    - text: Family history
    - textbox "Family history" [disabled]
  - button "Edit"
  - text: Draft saved. Physician signature is required for publication.
  - button "Sign record"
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
  30  |       {id:"counter",nameAr:"عدد سابق",nameEn:"Previous count",type:"number",enabled:true},
  31  |       {id:"emptyChoices",nameAr:"اختيارات",nameEn:"Old choices",type:"multiselect",enabled:true,options:[{id:"a",nameAr:"أ",nameEn:"A"}]},
  32  |     ],
  33  |   });
  34  |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  35  |   await page
  36  |     .getByRole("button", { name: "Medical history", exact: true })
  37  |     .click();
  38  |   const form = page.locator(".medical-history-form");
  39  |   await form.getByRole("button", { name: "Edit", exact: true }).click();
  40  |   await form
  41  |     .getByLabel("Birth history", { exact: true })
  42  |     .fill("Unsaved birth details");
  43  |   await form
  44  |     .getByLabel("Details", { exact: true })
  45  |     .fill("Unsaved previous detail");
  46  |   await form.getByLabel("Previous count",{exact:true}).fill("0");
  47  |   await form.getByRole("group",{name:"Old choices",exact:true}).getByRole("checkbox").check();
  48  |   await form.getByRole("group",{name:"Old choices",exact:true}).getByRole("checkbox").uncheck();
  49  |   await page.route("**/api/v1/staff/clinical-master-data", (route) =>
  50  |     route.fulfill({
  51  |       json: {
  52  |         data: {
  53  |           version: 1,
  54  |           value: {
  55  |             medicalHistoryFields: [
  56  |               {
  57  |                 id: "details",
  58  |                 nameAr: "تفاصيل",
  59  |                 nameEn: "Details",
  60  |                 type: "radio",
  61  |                 enabled: true,
  62  |                 required: true,
  63  |                 options: [{ id: "a", nameAr: "أ", nameEn: "A" }],
  64  |               },
  65  |             ],
  66  |           },
  67  |         },
  68  |       },
  69  |     }),
  70  |   );
  71  |   let rejected = false;
  72  |   await page.route("**/api/v1/staff/clinical-profiles", async (route) => {
  73  |     if (route.request().method() === "POST" && !rejected) {
  74  |       rejected = true;
  75  |       await route.fulfill({
  76  |         status: 409,
  77  |         json: { error: { code: "conflict", message: "Settings changed" } },
  78  |       });
  79  |     } else await route.fallback();
  80  |   });
  81  |   await form.getByRole("button", { name: "Save", exact: true }).click();
  82  |   await form
  83  |     .getByRole("button", { name: "Review current fields", exact: true })
  84  |     .click();
  85  |   const retained = form.locator(".medical-history-archive");
  86  |   await expect(retained).toContainText("Unsaved birth details");
  87  |   await expect(retained).toContainText("Unsaved previous detail");
  88  |   await form.getByRole("radio", { name: "A", exact: true }).check();
  89  |   await form.getByRole("button", { name: "Save", exact: true }).click();
  90  |   await expect(
  91  |     form.getByRole("button", { name: "Edit", exact: true }),
  92  |   ).toBeEnabled();
  93  |   const retainedPayload=f.writes.find(w=>w.path==="/staff/clinical-profiles")?.body.profile.retainedHistoryEntries;
  94  |   expect(retainedPayload).toContainEqual(expect.objectContaining({field:expect.objectContaining({id:"counter"}),value:0}));
  95  |   expect(retainedPayload.some((entry:any)=>entry.field.id==="emptyChoices")).toBe(false);
  96  |   await page.reload();
  97  |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  98  |   await page
  99  |     .getByRole("button", { name: "Medical history", exact: true })
  100 |     .click();
  101 |   await expect(form.locator(".medical-history-archive")).toContainText(
  102 |     "Unsaved birth details",
  103 |   );
  104 |   await expect(form.locator(".medical-history-archive")).toContainText(
  105 |     "Unsaved previous detail",
  106 |   );
  107 | });
  108 | 
  109 | test("medical history row removal blocks signing and room finish until saved", async ({page})=>{
  110 |   await fixture(page,{lang:"en",draftAssessment:"recorded"});
  111 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  112 |   await page.getByRole("button",{name:"Medical history",exact:true}).click();
  113 |   const card=page.locator(".medical-history-card");
> 114 |   await expect(card.getByRole("button",{name:"Sign",exact:true})).toBeEnabled();
      |                                                                   ^ Error: expect(locator).toBeEnabled() failed
  115 |   await card.getByRole("button",{name:"Edit",exact:true}).click();
  116 |   await card.getByRole("button",{name:"Remove: Latex",exact:true}).click();
  117 |   await expect(card.getByRole("button",{name:"Sign",exact:true})).toHaveCount(0);
  118 |   await page.getByRole("button",{name:"Finish consultation: آدم أحمد",exact:true}).click();
  119 |   await expect(page.getByRole("dialog").getByRole("button",{name:"Finish consultation",exact:true})).toBeDisabled();
  120 |   await page.getByRole("dialog").getByRole("button",{name:"Cancel",exact:true}).click();
  121 |   await card.getByRole("button",{name:"Save",exact:true}).click();
  122 |   await expect(card.getByRole("button",{name:"Sign",exact:true})).toBeEnabled();
  123 | });
  124 | 
  125 | for (const lang of ["ar", "en"] as const)
  126 |   test(`${lang} configured medical history controls sections and typed answers through save and reload`, async ({
  127 |     page,
  128 |   }) => {
  129 |     const ar = lang === "ar";
  130 |     const options = [
  131 |       { id: "a", nameAr: "اختيار أ", nameEn: "Choice A" },
  132 |       { id: "b", nameAr: "اختيار ب", nameEn: "Choice B" },
  133 |     ];
  134 |     const fields = [
  135 |       {
  136 |         id: "allergy",
  137 |         type: "allergies",
  138 |         nameAr: "حساسية الطفل",
  139 |         nameEn: "Child allergies",
  140 |         enabled: true,
  141 |         required: true,
  142 |       },
  143 |       {
  144 |         id: "conditions",
  145 |         type: "chronic_conditions",
  146 |         nameAr: "الأمراض المزمنة",
  147 |         nameEn: "Chronic conditions",
  148 |         enabled: false,
  149 |       },
  150 |       {
  151 |         id: "birthHistory",
  152 |         type: "textarea",
  153 |         nameAr: "تاريخ الولادة",
  154 |         nameEn: "Birth history",
  155 |         enabled: true,
  156 |       },
  157 |       {
  158 |         id: "score",
  159 |         type: "number",
  160 |         nameAr: "عدد مرات سابقة",
  161 |         nameEn: "Previous count",
  162 |         enabled: true,
  163 |         required: true,
  164 |       },
  165 |       {
  166 |         id: "flag",
  167 |         type: "checkbox",
  168 |         nameAr: "تأكيد اختياري",
  169 |         nameEn: "Optional confirmation",
  170 |         enabled: true,
  171 |       },
  172 |       {
  173 |         id: "multiple",
  174 |         type: "multiselect",
  175 |         nameAr: "تفاصيل متعددة",
  176 |         nameEn: "Multiple details",
  177 |         enabled: true,
  178 |         options,
  179 |       },
  180 |       {
  181 |         id: "choice",
  182 |         type: "radio",
  183 |         nameAr: "التاريخ المسجل",
  184 |         nameEn: "Recorded history",
  185 |         enabled: true,
  186 |         required: true,
  187 |         options,
  188 |       },
  189 |       {
  190 |         id: "off",
  191 |         type: "text",
  192 |         nameAr: "بند معطل",
  193 |         nameEn: "Disabled field",
  194 |         enabled: false,
  195 |       },
  196 |     ];
  197 |     const f = await fixture(page, { lang, medicalHistoryFields: fields });
  198 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  199 |     await page
  200 |       .getByRole("button", {
  201 |         name: ar ? "التاريخ المرضى" : "Medical history",
  202 |         exact: true,
  203 |       })
  204 |       .click();
  205 |     const form = page.locator(".medical-history-form");
  206 |     await expect(
  207 |       form.getByRole("heading", {
  208 |         name: ar ? "حساسية الطفل" : "Child allergies",
  209 |       }),
  210 |     ).toBeVisible();
  211 |     await expect(
  212 |       form.getByRole("heading", {
  213 |         name: ar ? "الأمراض المزمنة" : "Chronic conditions",
  214 |         exact: true,
```