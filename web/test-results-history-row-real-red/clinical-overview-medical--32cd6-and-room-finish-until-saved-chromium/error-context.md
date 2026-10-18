# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: clinical-overview.spec.ts >> medical history row removal blocks signing and room finish until saved
- Location: tests\clinical-overview.spec.ts:109:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  locator('.medical-history-card').getByRole('button', { name: 'Sign record', exact: true })
Expected: 0
Received: 1
Timeout:  5000ms

Call log:
  - Expect "toHaveCount" locator('.medical-history-card').getByRole('button', { name: 'Sign record', exact: true }) with timeout 5000ms
  - waiting for locator('.medical-history-card').getByRole('button', { name: 'Sign record', exact: true })
    14 × locator resolved to 1 element
       - unexpected value "1"

```

# Page snapshot

```yaml
- generic [ref=e2]:
  - banner [ref=e3]:
    - generic [ref=e4]:
      - button "Workspace home" [ref=e5] [cursor=pointer]:
        - generic [ref=e6]: Synthetic clinic
      - button "Doctor workspace" [ref=e13] [cursor=pointer]
    - generic [ref=e18]:
      - generic [ref=e19]:
        - generic "Live updates connected" [ref=e24]
        - generic [ref=e25]: Connected to server
      - generic [ref=e26]:
        - button "Install app" [ref=e27] [cursor=pointer]
        - button "Language" [ref=e31] [cursor=pointer]
        - button "Appearance" [ref=e35] [cursor=pointer]
      - button "Change password" [ref=e38] [cursor=pointer]:
        - generic [ref=e42]: Synthetic doctor
      - button "Sign out" [ref=e43] [cursor=pointer]
      - button "Notifications" [ref=e48] [cursor=pointer]
  - generic [ref=e53]:
    - main [ref=e54]:
      - generic [ref=e55]:
        - generic [ref=e56]:
          - region "Patients in the room" [ref=e57]:
            - generic [ref=e58]:
              - heading "Patients in the room" [level=2] [ref=e59]
              - generic [ref=e65]: "3"
            - generic [ref=e66]:
              - generic [ref=e67]:
                - button "آدم أحمد · Record 2046" [pressed] [ref=e68] [cursor=pointer]:
                  - strong [ref=e74]: آدم أحمد
                  - generic [ref=e77]:
                    - generic [ref=e78]: Urgent
                    - generic [ref=e82]: Record 2046
                    - generic [ref=e86]: 5 years 5 months
                    - generic [ref=e91]: In room
                    - time [ref=e101]: 10:15
                - 'button "Finish consultation: آدم أحمد" [ref=e102] [cursor=pointer]'
              - generic [ref=e107]:
                - button "ليلى عمر · Record 2047" [ref=e108] [cursor=pointer]:
                  - strong [ref=e114]: ليلى عمر
                  - generic [ref=e115]:
                    - generic [ref=e116]: Record 2047
                    - generic [ref=e120]: 5 years 5 months
                    - generic [ref=e125]: In room
                    - time [ref=e135]: 10:20
                - 'button "Finish consultation: ليلى عمر" [ref=e136] [cursor=pointer]'
              - generic [ref=e141]:
                - button "سليم يوسف · Record 2048" [ref=e142] [cursor=pointer]:
                  - strong [ref=e148]: سليم يوسف
                  - generic [ref=e149]:
                    - generic [ref=e150]: Record 2048
                    - generic [ref=e154]: 5 years 5 months
                    - generic [ref=e159]: In room
                    - time [ref=e169]: 10:25
                - 'button "Finish consultation: سليم يوسف" [ref=e170] [cursor=pointer]'
          - region "Patient and visit summary" [ref=e175]:
            - generic [ref=e176]:
              - region "Recorded allergies" [ref=e177]:
                - strong [ref=e178]: Allergies
                - generic [ref=e182]:
                  - generic [ref=e184]:
                    - generic [ref=e185]:
                      - term [ref=e186]: Trigger
                      - definition [ref=e187]:
                        - strong [ref=e188]: Latex
                    - generic [ref=e189]:
                      - term [ref=e190]: Reaction
                      - definition [ref=e191]: Itching
                    - generic [ref=e192]:
                      - term [ref=e193]: Severity
                      - definition [ref=e194]: moderate
                  - button "Details" [ref=e195] [cursor=pointer]
              - region "Recorded chronic conditions" [ref=e196]:
                - strong [ref=e197]: Chronic conditions
                - generic [ref=e201]: Chronic-condition status unknown; no assessment recorded.
            - generic "Complaint and measurements" [ref=e204]:
              - generic [ref=e205]:
                - strong [ref=e206]: "Chief complaint:"
                - paragraph [ref=e210]: سعال وحرارة منذ يومين
              - generic [ref=e211]:
                - strong [ref=e212]: "Measurements:"
                - generic [ref=e219]:
                  - generic [ref=e220]: "Weight: 18 kg"
                  - generic [ref=e226]: "Temperature: 38.2 °C"
                  - generic [ref=e230]: "Height: 108 cm"
            - generic [ref=e238]:
              - generic [ref=e239]:
                - generic [ref=e240]:
                  - heading "Previous tests" [level=3] [ref=e241]
                  - button "All tests" [ref=e244] [cursor=pointer]
                - generic [ref=e245]:
                  - strong [ref=e246]: CBC
                  - generic [ref=e247]: Captured; not reviewed
                  - button "View result CBC" [ref=e252] [cursor=pointer]: View result
                - generic [ref=e256]:
                  - strong [ref=e257]: CRP
                  - generic [ref=e258]: Awaiting result
                  - button "Enter result CRP" [ref=e263] [cursor=pointer]: Enter result
              - generic [ref=e267]:
                - generic [ref=e268]:
                  - heading "Vaccinations" [level=3] [ref=e269]
                  - button "Full history" [ref=e277] [cursor=pointer]
                - generic [ref=e278]:
                  - strong [ref=e279]: MMR
                  - generic [ref=e280]: 12/08/2026
                  - generic [ref=e284]: Documented
                - generic [ref=e288]:
                  - strong [ref=e289]: Influenza
                  - generic [ref=e290]: 24/10/2026
                  - generic [ref=e294]: In 7 days
                - generic [ref=e299]:
                  - strong [ref=e300]: Hepatitis A
                  - generic [ref=e301]: 10/10/2026
                  - generic [ref=e305]: Recommended 7 days ago
        - generic [ref=e310]:
          - navigation "Child care sections" [ref=e311]:
            - button "Complaint and measurements" [ref=e312] [cursor=pointer]
            - button "Medical history" [pressed] [ref=e318] [cursor=pointer]
            - button "Medical examination" [ref=e323] [cursor=pointer]
            - button "Diagnosis" [ref=e329] [cursor=pointer]
            - button "Treatment plan" [ref=e334] [cursor=pointer]
            - button "Growth" [ref=e339] [cursor=pointer]
            - button "Prescription" [ref=e343] [cursor=pointer]
            - button "Vaccination" [ref=e348] [cursor=pointer]
            - button "Follow-up" [ref=e357] [cursor=pointer]
            - button "Test" [ref=e361] [cursor=pointer]
          - generic [ref=e368]:
            - generic [ref=e369]:
              - group [ref=e370]:
                - generic [ref=e372]:
                  - region "Allergies" [ref=e373]:
                    - heading "Allergies" [level=3] [ref=e374]
                    - generic [ref=e377]:
                      - generic [aria-hidden] [ref=e378]:
                        - generic [ref=e379]: Name
                        - generic [ref=e380]: Reaction
                        - generic [ref=e381]: Severity
                      - generic [ref=e382]:
                        - generic [ref=e383]:
                          - generic [ref=e384]: Name
                          - combobox "Name" [ref=e385]
                        - generic [ref=e386]:
                          - generic [ref=e387]: Reaction
                          - textbox "Reaction" [ref=e388]
                        - generic [ref=e389]:
                          - generic [ref=e390]: Severity
                          - textbox "Severity" [ref=e391]
                        - 'button "Remove: 1" [active] [ref=e392] [cursor=pointer]'
                    - button "Add" [ref=e396] [cursor=pointer]
                  - region "Chronic conditions" [ref=e399]:
                    - heading "Chronic conditions" [level=3] [ref=e400]
                    - generic [ref=e404]:
                      - generic [aria-hidden] [ref=e405]:
                        - generic [ref=e406]: Name
                        - generic [ref=e407]: Status
                        - generic [ref=e408]: Onset date
                        - generic [ref=e409]: Notes
                      - generic [ref=e410]:
                        - generic [ref=e411]:
                          - generic [ref=e412]: Name
                          - combobox "Name" [ref=e413]
                        - generic [ref=e414]:
                          - generic [ref=e415]: Status
                          - combobox "Status" [ref=e416]:
                            - option "Unknown" [selected]
                            - option "Active"
                            - option "Resolved"
                            - option "Suspected"
                        - generic [ref=e417]:
                          - generic [ref=e418]: Onset date
                          - textbox "Onset date" [ref=e419]
                        - generic [ref=e420]:
                          - generic [ref=e421]: Notes
                          - textbox "Notes" [ref=e422]
                        - 'button "Remove: 1" [ref=e423] [cursor=pointer]'
                  - generic [ref=e428]:
                    - generic [ref=e429]: Birth history
                    - textbox "Birth history" [ref=e430]
                  - generic [ref=e432]:
                    - generic [ref=e433]: Medical history
                    - textbox "Medical history" [ref=e434]
                  - generic [ref=e436]:
                    - generic [ref=e437]: Surgical history
                    - textbox "Surgical history" [ref=e438]
                  - generic [ref=e440]:
                    - generic [ref=e441]: Family history
                    - textbox "Family history" [ref=e442]
              - button "Save" [ref=e444] [cursor=pointer]
            - generic [ref=e448]:
              - text: Draft saved. Physician signature is required for publication.
              - button "Sign record" [ref=e449] [cursor=pointer]
    - contentinfo [ref=e450]:
      - generic [ref=e451]:
        - generic [ref=e452]:
          - generic [ref=e453]: PraxisRX
          - paragraph [ref=e457]: Organized care, a secure record.
          - generic [ref=e458]:
            - generic [ref=e459]: Version 1.0.0
            - generic [ref=e460]: Cairo time · EGP
        - navigation "Clinic policies" [ref=e461]:
          - button "Terms of use" [ref=e462] [cursor=pointer]
          - button "Privacy" [ref=e463] [cursor=pointer]
          - button "Refund" [ref=e464] [cursor=pointer]
        - paragraph [ref=e465]:
          - text: PraxisRX is developed and owned by
          - link "MiskTech" [ref=e466] [cursor=pointer]:
            - /url: https://misktech.vercel.app/
          - text: . All rights to the system are reserved.
```

# Test source

```ts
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
  110 |   await fixture(page,{lang:"en",draftAssessment:"recorded",noSignedProfile:true});
  111 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  112 |   await page.getByRole("button",{name:"Medical history",exact:true}).click();
  113 |   const card=page.locator(".medical-history-card");
  114 |   await expect(card.getByRole("button",{name:"Sign record",exact:true})).toBeEnabled();
  115 |   await card.getByRole("button",{name:"Edit",exact:true}).click();
  116 |   await card.getByRole("button",{name:"Remove: Latex",exact:true}).click();
> 117 |   await expect(card.getByRole("button",{name:"Sign record",exact:true})).toHaveCount(0);
      |                                                                          ^ Error: expect(locator).toHaveCount(expected) failed
  118 |   await page.getByRole("button",{name:"Finish consultation: آدم أحمد",exact:true}).click();
  119 |   await expect(page.getByRole("dialog").getByRole("button",{name:"Finish consultation",exact:true})).toBeDisabled();
  120 |   await page.getByRole("dialog").getByRole("button",{name:"Cancel",exact:true}).click();
  121 |   await card.getByRole("button",{name:"Save",exact:true}).click();
  122 |   await expect(card.getByRole("button",{name:"Sign record",exact:true})).toBeEnabled();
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
  215 |       }),
  216 |     ).toHaveCount(0);
  217 |     await expect(
```