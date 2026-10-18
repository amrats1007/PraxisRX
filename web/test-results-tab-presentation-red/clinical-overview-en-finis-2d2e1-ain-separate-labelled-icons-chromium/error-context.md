# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: clinical-overview.spec.ts >> en finish lives on room cards and summary cards retain separate labelled icons
- Location: tests\clinical-overview.spec.ts:888:43

# Error details

```
Error: expect(locator).toHaveText(expected) failed

Locator: locator('.clinical-workflow-tabs button')
Timeout: 5000ms
- Expected  - 1
+ Received  + 1

@@ -4,9 +4,9 @@
    "Medical examination",
    "Diagnosis",
    "Treatment plan",
    "Growth",
    "Prescription",
-   "Requested tests",
    "Vaccination",
    "Follow-up",
+   "Test",
  ]

Call log:
  - Expect "toHaveText" locator('.clinical-workflow-tabs button') with timeout 5000ms
  - waiting for locator('.clinical-workflow-tabs button')
    14 × locator resolved to 10 elements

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
                - button "آدم أحمد · Record 2046" [active] [pressed] [ref=e68] [cursor=pointer]:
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
                        - strong [ref=e188]: Penicillin
                    - generic [ref=e189]:
                      - term [ref=e190]: Reaction
                      - definition [ref=e191]: Rash
                    - generic [ref=e192]:
                      - term [ref=e193]: Severity
                      - definition [ref=e194]: Unknown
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
            - button "Complaint and measurements" [pressed] [ref=e312] [cursor=pointer]
            - button "Medical history" [ref=e318] [cursor=pointer]
            - button "Medical examination" [ref=e323] [cursor=pointer]
            - button "Diagnosis" [ref=e329] [cursor=pointer]
            - button "Treatment plan" [ref=e334] [cursor=pointer]
            - button "Growth" [ref=e339] [cursor=pointer]
            - button "Prescription" [ref=e343] [cursor=pointer]
            - button "Vaccination" [ref=e348] [cursor=pointer]
            - button "Follow-up" [ref=e357] [cursor=pointer]
            - button "Test" [ref=e361] [cursor=pointer]
          - generic [ref=e371]:
            - group [ref=e372]:
              - generic [ref=e373]:
                - generic [ref=e374]: Chief complaint
                - textbox "Chief complaint" [disabled] [ref=e375]: سعال وحرارة منذ يومين
                - generic [ref=e376]: Required for entry
              - generic [ref=e378]:
                - generic [ref=e379]: Weight · kg
                - spinbutton "Weight · kg" [disabled] [ref=e380]: "18"
                - generic [ref=e381]: Required for entry
              - generic [ref=e383]:
                - generic [ref=e384]: Temperature · °C
                - spinbutton "Temperature · °C" [disabled] [ref=e385]: "38.2"
                - generic [ref=e386]: Optional
              - generic [ref=e388]:
                - generic [ref=e389]: Height · cm
                - spinbutton "Height · cm" [disabled] [ref=e390]: "108"
                - generic [ref=e391]: Optional
              - generic [ref=e392]:
                - generic [ref=e393]: Height posture
                - combobox "Height posture" [disabled] [ref=e394]:
                  - option "—" [disabled]
                  - option "Standing" [disabled] [selected]
                  - option "Recumbent" [disabled]
            - button "Edit" [ref=e395] [cursor=pointer]
    - contentinfo [ref=e399]:
      - generic [ref=e400]:
        - generic [ref=e401]:
          - generic [ref=e402]: PraxisRX
          - paragraph [ref=e406]: Organized care, a secure record.
          - generic [ref=e407]:
            - generic [ref=e408]: Version 1.0.0
            - generic [ref=e409]: Cairo time · EGP
        - navigation "Clinic policies" [ref=e410]:
          - button "Terms of use" [ref=e411] [cursor=pointer]
          - button "Privacy" [ref=e412] [cursor=pointer]
          - button "Refund" [ref=e413] [cursor=pointer]
        - paragraph [ref=e414]:
          - text: PraxisRX is developed and owned by
          - link "MiskTech" [ref=e415] [cursor=pointer]:
            - /url: https://misktech.vercel.app/
          - text: . All rights to the system are reserved.
```

# Test source

```ts
  798 |       .getByRole("button", {
  799 |         name: ar ? "الفحص الطبى" : "Medical examination",
  800 |         exact: true,
  801 |       })
  802 |       .click();
  803 |     await expect(
  804 |       panel.getByLabel(ar ? "نتيجة الفحص" : "Examination finding", {
  805 |         exact: true,
  806 |       }),
  807 |     ).toHaveValue("Doctor-entered examination");
  808 |     await panel
  809 |       .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
  810 |       .click();
  811 |     await expect(
  812 |       panel.getByLabel(ar ? "نتيجة الفحص" : "Examination finding", {
  813 |         exact: true,
  814 |       }),
  815 |     ).toBeDisabled();
  816 |     expect(
  817 |       f.writes.find((w) => w.body.kind === "medical_examination")?.body,
  818 |     ).toMatchObject({
  819 |       patientId: "p1",
  820 |       visitId: "v1",
  821 |       body: {
  822 |         answers: { examination: "Doctor-entered examination" },
  823 |       },
  824 |     });
  825 |     await tabs
  826 |       .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
  827 |       .click();
  828 |     await panel
  829 |       .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
  830 |       .click();
  831 |     await expect(
  832 |       panel.getByLabel(ar ? "نوع التشخيص" : "Diagnosis type", { exact: true }),
  833 |     ).toBeDisabled();
  834 |     expect(
  835 |       f.writes.find((w) => w.body.kind === "diagnosis")?.body,
  836 |     ).toMatchObject({
  837 |       patientId: "p1",
  838 |       visitId: "v1",
  839 |       body: {
  840 |         diagnosisType: "provisional",
  841 |         diagnosisId: "d1",
  842 |         description: "Doctor-entered diagnostic details",
  843 |       },
  844 |     });
  845 |     await f.updateDiagnosisCatalog();
  846 |     await panel
  847 |       .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
  848 |       .click();
  849 |     await expect(
  850 |       panel.getByLabel(ar ? "التشخيص المسجل" : "Configured diagnosis", {
  851 |         exact: true,
  852 |       }),
  853 |     ).toHaveValue("d1");
  854 |     await expect(
  855 |       panel.getByRole("option", { name: /Second diagnosis|تشخيص ثان/ }),
  856 |     ).toHaveCount(1);
  857 |     await panel
  858 |       .getByLabel(ar ? "نوع التشخيص" : "Diagnosis type", { exact: true })
  859 |       .selectOption("final");
  860 |     await panel
  861 |       .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
  862 |       .click();
  863 |     // Disabled inputs also occur while saving; Edit proves the saved form settled.
  864 |     await expect(
  865 |       panel.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
  866 |     ).toBeEnabled();
  867 |     await expect(
  868 |       panel.getByLabel(ar ? "نوع التشخيص" : "Diagnosis type", { exact: true }),
  869 |     ).toBeDisabled();
  870 |     await page.reload();
  871 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  872 |     await page
  873 |       .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
  874 |       .click();
  875 |     await expect(
  876 |       panel.getByLabel(ar ? "نوع التشخيص" : "Diagnosis type", { exact: true }),
  877 |     ).toHaveValue("final");
  878 |     await expect(
  879 |       panel.getByRole("heading", {
  880 |         name: ar ? "مراجعة وإنهاء الزيارة" : "Review & finalize visit",
  881 |         exact: true,
  882 |       }),
  883 |     ).toHaveCount(0);
  884 |     expect(f.runtimeErrors).toEqual([]);
  885 |   });
  886 | }
  887 | 
  888 | for (const lang of ["ar", "en"] as const) test(`${lang} finish lives on room cards and summary cards retain separate labelled icons`, async ({
  889 |   page,
  890 | }) => {
  891 |   await fixture(page, {lang});
  892 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  893 |   await expect(
  894 |     page.locator(".clinical-intake-summary-row .clinical-complaint-label svg"),
  895 |   ).toHaveCount(2);
  896 |   await expect(page.locator(".clinical-intake-summary-card")).toHaveCount(2);
  897 |   const tabs = page.locator(".clinical-workflow-tabs button");
> 898 |   await expect(tabs).toHaveText(lang === "ar" ? ["الشكوى والقياسات", "التاريخ المرضى", "الفحص الطبى", "التشخيص", "خطة العلاج", "النمو", "الروشتة", "الفحوصات المطلوبة", "تطعيم", "متابعة"] : ["Complaint and measurements", "Medical history", "Medical examination", "Diagnosis", "Treatment plan", "Growth", "Prescription", "Requested tests", "Vaccination", "Follow-up"]);
      |                      ^ Error: expect(locator).toHaveText(expected) failed
  899 |   for (let i = 0; i < (await tabs.count()); i++) {
  900 |     const label = (await tabs.nth(i).innerText()).trim();
  901 |     await tabs.nth(i).click();
  902 |     if (["الفحص الطبى", "التشخيص", "خطة العلاج", "متابعة", "Medical examination", "Diagnosis", "Treatment plan", "Follow-up"].includes(label)) await expect(page.locator("#clinical-tab-panel").getByRole("heading",{name:label,exact:true})).toHaveCount(0);
  903 |     await expect(page.locator("#clinical-tab-panel").getByRole("heading",{name:lang === "ar" ? "توثيق تطعيم سابق أو توصية" : "Historical vaccination or recommendation",exact:true})).toHaveCount(0);
  904 |     await expect(
  905 |       page
  906 |         .locator("#clinical-tab-panel")
  907 |         .getByRole("heading", { name: "مراجعة وإنهاء الزيارة", exact: true }),
  908 |     ).toHaveCount(0);
  909 |   }
  910 |   await expect(
  911 |     page.locator(".clinical-room-list .clinical-finish-action"),
  912 |   ).toHaveCount(3);
  913 |   await expect(page.locator("button button")).toHaveCount(0);
  914 | });
  915 | 
  916 | test("encounter conflict retains physician findings", async ({ page }) => {
  917 |   await fixture(page, { savedEncounters: true, encounterConflict: true });
  918 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  919 |   await page.getByRole("button", { name: "الفحص الطبى", exact: true }).click();
  920 |   const panel = page.locator("#clinical-tab-panel");
  921 |   await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  922 |   await panel
  923 |     .getByLabel("نتيجة الفحص", { exact: true })
  924 |     .fill("Unsaved findings after conflict");
  925 |   await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  926 |   await expect(panel.getByRole("alert")).toContainText(
  927 |     "Synthetic encounter changed",
  928 |   );
  929 |   await expect(panel.getByLabel("نتيجة الفحص", { exact: true })).toHaveValue(
  930 |     "Unsaved findings after conflict",
  931 |   );
  932 |   await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
  933 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  934 |   await expect(panel.getByLabel("نتيجة الفحص", { exact: true })).toHaveValue(
  935 |     "Unsaved findings after conflict",
  936 |   );
  937 | });
  938 | 
  939 | test("read-only encounter tabs show recorded findings and diagnosis without mutation controls", async ({
  940 |   page,
  941 | }) => {
  942 |   const f = await fixture(page, {
  943 |     savedEncounters: true,
  944 |     permissions: ["patients.read", "clinical.read"],
  945 |   });
  946 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  947 |   for (const name of ["الفحص الطبى", "التشخيص"]) {
  948 |     await page.getByRole("button", { name, exact: true }).click();
  949 |     const panel = page.locator("#clinical-tab-panel");
  950 |     await expect(panel.locator("form")).toHaveCount(0);
  951 |     await expect(panel).toContainText(
  952 |       name === "التشخيص"
  953 |         ? "Saved diagnosis details"
  954 |         : "Saved examination finding",
  955 |     );
  956 |   }
  957 |   expect(f.writes).toEqual([]);
  958 | });
  959 | 
  960 | for (const width of [390, 768, 1440])
  961 |   test(`structured encounter tabs fit ${width}px`, async ({ page }) => {
  962 |     await page.setViewportSize({ width, height: 1100 });
  963 |     await fixture(page, { savedEncounters: true });
  964 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  965 |     for (const name of ["الفحص الطبى", "التشخيص"]) {
  966 |       await page.getByRole("button", { name, exact: true }).click();
  967 |       await expect(
  968 |         page
  969 |           .locator(".encounter-form")
  970 |           .getByRole("button", { name: "تعديل", exact: true }),
  971 |       ).toBeVisible();
  972 |       expect(
  973 |         await page.evaluate(() => document.documentElement.scrollWidth),
  974 |       ).toBeLessThanOrEqual(width);
  975 |       await page.locator(".clinical-tabbed-surface").screenshot({
  976 |         path: test
  977 |           .info()
  978 |           .outputPath(
  979 |             `${name === "التشخيص" ? "diagnosis" : "examination"}-${width}.png`,
  980 |           ),
  981 |       });
  982 |     }
  983 |   });
  984 | 
  985 | for (const lang of ["ar", "en"] as const) {
  986 |   test(`${lang} medical history is one locked form after intake without a review tab`, async ({
  987 |     page,
  988 |   }) => {
  989 |     const ar = lang === "ar";
  990 |     const f = await fixture(page, { lang, signedConditions: true });
  991 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  992 |     const tabs = page.locator(".clinical-workflow-tabs");
  993 |     await expect(tabs.locator("button").nth(0)).toHaveText(
  994 |       ar ? "الشكوى والقياسات" : "Complaint and measurements",
  995 |     );
  996 |     await expect(tabs.locator("button").nth(1)).toHaveText(
  997 |       ar ? "التاريخ المرضى" : "Medical history",
  998 |     );
```