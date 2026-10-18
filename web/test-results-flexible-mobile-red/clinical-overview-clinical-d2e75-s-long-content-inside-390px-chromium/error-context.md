# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: clinical-overview.spec.ts >> clinical overview keeps long content inside 390px
- Location: tests\clinical-overview.spec.ts:2061:3

# Error details

```
Error: expect(received).toBeGreaterThanOrEqual(expected)

Expected: >= 225
Received:    112.328125
```

# Page snapshot

```yaml
- generic [ref=e2]:
  - banner [ref=e3]:
    - generic [ref=e4]:
      - button "الصفحة الرئيسية لمساحة العمل" [ref=e5] [cursor=pointer]:
        - generic [ref=e6]: عيادة الاختبار
      - button "مساحة الطبيب" [ref=e13] [cursor=pointer]
    - generic [ref=e18]:
      - generic "التحديث المباشر متصل" [ref=e24]
      - generic [ref=e25]:
        - button "تثبيت التطبيق" [ref=e26] [cursor=pointer]
        - button "اللغة" [ref=e30] [cursor=pointer]
        - button "المظهر" [ref=e34] [cursor=pointer]
      - button "تغيير كلمة المرور" [ref=e37] [cursor=pointer]
      - button "تسجيل الخروج" [ref=e41] [cursor=pointer]
      - button "الإشعارات" [ref=e46] [cursor=pointer]
  - generic [ref=e51]:
    - main [ref=e52]:
      - generic [ref=e53]:
        - generic [ref=e54]:
          - region "المرضى بالغرفة" [ref=e55]:
            - generic [ref=e56]:
              - heading "المرضى بالغرفة" [level=2] [ref=e57]
              - generic [ref=e63]: "3"
            - generic [ref=e64]:
              - generic [ref=e65]:
                - button "آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار · ملف 2046" [active] [pressed] [ref=e66] [cursor=pointer]:
                  - generic [ref=e67]:
                    - strong: آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار
                  - generic [ref=e74]:
                    - generic [ref=e75]: عاجل
                    - generic [ref=e79]: ملف 2046
                    - generic [ref=e83]: 5 سنوات و5 أشهر
                    - generic [ref=e88]: بالغرفة
                    - time [ref=e98]: 10:15 ص
                - 'button "إنهاء الكشف: آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار" [ref=e99] [cursor=pointer]'
              - generic [ref=e104]:
                - button "ليلى عمر · ملف 2047" [ref=e105] [cursor=pointer]:
                  - generic [ref=e106]:
                    - strong: ليلى عمر
                  - generic [ref=e111]:
                    - generic [ref=e112]: ملف 2047
                    - generic [ref=e116]: 5 سنوات و5 أشهر
                    - generic [ref=e121]: بالغرفة
                    - time [ref=e131]: 10:20 ص
                - 'button "إنهاء الكشف: ليلى عمر" [ref=e132] [cursor=pointer]'
              - generic [ref=e137]:
                - button "سليم يوسف · ملف 2048" [ref=e138] [cursor=pointer]:
                  - generic [ref=e139]:
                    - strong: سليم يوسف
                  - generic [ref=e144]:
                    - generic [ref=e145]: ملف 2048
                    - generic [ref=e149]: 5 سنوات و5 أشهر
                    - generic [ref=e154]: بالغرفة
                    - time [ref=e164]: 10:25 ص
                - 'button "إنهاء الكشف: سليم يوسف" [ref=e165] [cursor=pointer]'
          - region "ملخص المريض والزيارة" [ref=e170]:
            - generic [ref=e171]:
              - region "الحساسية المسجلة" [ref=e172]:
                - strong [ref=e173]: الحساسية
                - generic [ref=e177]:
                  - generic [ref=e179]:
                    - generic [ref=e180]:
                      - term [ref=e181]: المسبب
                      - definition [ref=e182]:
                        - strong [ref=e183]: Penicillin
                    - generic [ref=e184]:
                      - term [ref=e185]: التفاعل
                      - definition [ref=e186]: Rash
                    - generic [ref=e187]:
                      - term [ref=e188]: الشدة
                      - definition [ref=e189]: غير معلوم
                  - button "التفاصيل" [ref=e190] [cursor=pointer]
              - region "الأمراض المزمنة المسجلة" [ref=e191]:
                - strong [ref=e192]: الأمراض المزمنة
                - generic [ref=e196]: الأمراض المزمنة غير معلومة؛ لم يُسجل تقييم.
            - generic "الشكوى والقياسات" [ref=e199]:
              - generic [ref=e200]:
                - strong [ref=e201]: "الشكوى الرئيسية:"
                - paragraph [ref=e205]: سعال وحرارة منذ يومين
              - generic [ref=e206]:
                - strong [ref=e207]: "القياسات:"
                - generic [ref=e214]:
                  - generic [ref=e215]: "الوزن: 18 kg"
                  - generic [ref=e221]: "الحرارة: 38.2 °C"
                  - generic [ref=e225]: "الطول: 108 cm"
                  - generic [ref=e233]: "pulse: 90 bpm"
                  - button "كل القياسات (5)" [ref=e239] [cursor=pointer]
            - generic [ref=e240]:
              - generic [ref=e241]:
                - generic [ref=e242]:
                  - heading "الفحوصات السابقة" [level=3] [ref=e243]
                  - button "كل الفحوصات" [ref=e246] [cursor=pointer]
                - generic [ref=e247]:
                  - strong [ref=e248]: CBC
                  - generic [ref=e249]: نتيجة مسجلة؛ لم تُراجع
                  - button "عرض النتيجة CBC" [ref=e254] [cursor=pointer]: عرض النتيجة
                - generic [ref=e258]:
                  - strong [ref=e259]: CRP
                  - generic [ref=e260]: بانتظار النتيجة
                  - button "إدخال النتيجة CRP" [ref=e265] [cursor=pointer]: إدخال النتيجة
              - generic [ref=e269]:
                - generic [ref=e270]:
                  - heading "التطعيمات" [level=3] [ref=e271]
                  - button "السجل الكامل" [ref=e279] [cursor=pointer]
                - generic [ref=e280]:
                  - strong [ref=e281]: MMR
                  - generic [ref=e282]: 12‏/8‏/2026
                  - generic [ref=e286]: موثقة
                - generic [ref=e290]:
                  - strong [ref=e291]: Influenza
                  - generic [ref=e292]: 24‏/10‏/2026
                  - generic [ref=e296]: خلال 7 أيام
                - generic [ref=e301]:
                  - strong [ref=e302]: Hepatitis A
                  - generic [ref=e303]: 10‏/10‏/2026
                  - generic [ref=e307]: موعد سابق منذ 7 أيام
        - generic [ref=e312]:
          - navigation "أقسام رعاية الطفل" [ref=e313]:
            - button "الشكوى والقياسات" [pressed] [ref=e314] [cursor=pointer]
            - button "التاريخ المرضى" [ref=e320] [cursor=pointer]
            - button "الفحص الطبى" [ref=e325] [cursor=pointer]
            - button "التشخيص" [ref=e331] [cursor=pointer]
            - button "خطة العلاج" [ref=e336] [cursor=pointer]
            - button "النمو" [ref=e341] [cursor=pointer]
            - button "الوصفة الطبية" [ref=e345] [cursor=pointer]
            - button "تطعيم" [ref=e350] [cursor=pointer]
            - button "متابعة" [ref=e359] [cursor=pointer]
            - button "فحص" [ref=e363] [cursor=pointer]
          - generic [ref=e373]:
            - group [ref=e374]:
              - generic [ref=e375]:
                - generic [ref=e376]: الشكوى الرئيسية
                - textbox "الشكوى الرئيسية" [disabled] [ref=e377]: سعال وحرارة منذ يومين
                - generic [ref=e378]: مطلوب للدخول
              - generic [ref=e379]:
                - generic [ref=e380]:
                  - generic [ref=e381]: الوزن · kg
                  - spinbutton "الوزن · kg" [disabled] [ref=e382]: "18"
                  - generic [ref=e383]: مطلوب للدخول
                - generic [ref=e384]:
                  - generic [ref=e385]: وقت القياس الوزن
                  - textbox "وقت القياس الوزن" [disabled] [ref=e386]
              - generic [ref=e387]:
                - generic [ref=e388]:
                  - generic [ref=e389]: درجة الحرارة · °C
                  - spinbutton "درجة الحرارة · °C" [disabled] [ref=e390]: "38.2"
                  - generic [ref=e391]: اختياري
                - generic [ref=e392]:
                  - generic [ref=e393]: وقت القياس درجة الحرارة
                  - textbox "وقت القياس درجة الحرارة" [disabled] [ref=e394]
              - generic [ref=e395]:
                - generic [ref=e396]:
                  - generic [ref=e397]: الطول · cm
                  - spinbutton "الطول · cm" [disabled] [ref=e398]: "108"
                  - generic [ref=e399]: اختياري
                - generic [ref=e400]:
                  - generic [ref=e401]: وقت القياس الطول
                  - textbox "وقت القياس الطول" [disabled] [ref=e402]
              - generic [ref=e403]:
                - generic [ref=e404]:
                  - generic [ref=e405]: pulse · bpm
                  - spinbutton "pulse · bpm" [disabled] [ref=e406]: "90"
                  - generic [ref=e407]: اختياري
                - generic [ref=e408]:
                  - generic [ref=e409]: وقت القياس pulse
                  - textbox "وقت القياس pulse" [disabled] [ref=e410]
              - generic [ref=e411]:
                - generic [ref=e412]:
                  - generic [ref=e413]: oxygen · %
                  - spinbutton "oxygen · %" [disabled] [ref=e414]: "98"
                  - generic [ref=e415]: اختياري
                - generic [ref=e416]:
                  - generic [ref=e417]: وقت القياس oxygen
                  - textbox "وقت القياس oxygen" [disabled] [ref=e418]
              - generic [ref=e419]:
                - generic [ref=e420]: وضع قياس الطول
                - combobox "وضع قياس الطول" [disabled] [ref=e421]:
                  - option "—" [disabled]
                  - option "واقف" [disabled] [selected]
                  - option "مستلقي" [disabled]
              - generic [ref=e422]:
                - generic [ref=e423]:
                  - text: سبب التعديل
                  - generic [aria-hidden] [ref=e424]: "*"
                - textbox "سبب التعديل" [disabled] [ref=e425]
            - button "تعديل" [ref=e426] [cursor=pointer]
    - contentinfo [ref=e430]:
      - generic [ref=e431]:
        - generic [ref=e432]:
          - generic [ref=e433]: PraxisRX
          - paragraph [ref=e437]: رعاية منظّمة، وسجل آمن.
          - generic [ref=e438]:
            - generic [ref=e439]: إصدار 1.0.0
            - generic [ref=e440]: توقيت القاهرة · الجنيه المصري
        - navigation "سياسات العيادة" [ref=e441]:
          - button "شروط الاستخدام" [ref=e442] [cursor=pointer]
          - button "الخصوصية" [ref=e443] [cursor=pointer]
          - button "الاسترداد" [ref=e444] [cursor=pointer]
        - paragraph [ref=e445]:
          - text: تم تطوير نظام PraxisRX بواسطة
          - link "مسك التقنية" [ref=e446] [cursor=pointer]:
            - /url: https://misktech.vercel.app/
          - text: ، وهي المالكة لحقوقه. جميع حقوق النظام محفوظة.
```

# Test source

```ts
  1973 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  1974 |   await expect(
  1975 |     page.getByRole("button", { name: "إدخال النتيجة CRP", exact: true }),
  1976 |   ).toHaveCount(0);
  1977 |   await page
  1978 |     .getByRole("button", { name: "عرض النتيجة CBC", exact: true })
  1979 |     .click();
  1980 |   await expect(page.getByRole("dialog").locator("form")).toHaveCount(0);
  1981 | });
  1982 | 
  1983 | test("read-only doctor can open an attachment-only result", async ({
  1984 |   page,
  1985 | }) => {
  1986 |   await fixture(page, {
  1987 |     permissions: ["patients.read", "clinical.read"],
  1988 |     attachmentOnly: true,
  1989 |   });
  1990 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  1991 |   await page
  1992 |     .getByRole("button", { name: "عرض النتيجة CBC", exact: true })
  1993 |     .click();
  1994 |   await page.getByRole("dialog").locator("summary").click();
  1995 |   await expect(page.getByRole("dialog")).toContainText("CBC-report.pdf");
  1996 |   await expect(page.getByRole("dialog").locator("form")).toHaveCount(0);
  1997 | });
  1998 | 
  1999 | for (const failLatestDetail of [false, true])
  2000 |   test(`document upload reconciles the original order without losing entered result text${failLatestDetail ? " when detail refresh fails" : ""}`, async ({
  2001 |     page,
  2002 |   }) => {
  2003 |     const f = await fixture(page, {
  2004 |       failLatestDetail,
  2005 |       permissions: [
  2006 |         "patients.read",
  2007 |         "clinical.read",
  2008 |         "clinical.write",
  2009 |         "attachments.upload",
  2010 |       ],
  2011 |     });
  2012 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  2013 |     await page
  2014 |       .getByRole("button", { name: "إدخال النتيجة CRP", exact: true })
  2015 |       .click();
  2016 |     const dialog = page.getByRole("dialog");
  2017 |     await dialog
  2018 |       .getByLabel("النتيجة المستلمة", { exact: true })
  2019 |       .fill("Typed before uploading report");
  2020 |     await dialog.locator("summary").click();
  2021 |     await dialog.locator('input[type="file"]').setInputFiles({
  2022 |       name: "CRP-report.txt",
  2023 |       mimeType: "text/plain",
  2024 |       buffer: Buffer.from("Synthetic CRP report"),
  2025 |     });
  2026 |     await dialog.locator("details form button[type=submit]").click();
  2027 |     await expect(
  2028 |       dialog.getByRole("button", { name: "حفظ النتيجة", exact: true }),
  2029 |     ).toBeDisabled();
  2030 |     if (failLatestDetail)
  2031 |       await expect(
  2032 |         dialog.getByRole("button", {
  2033 |           name: "إعادة تحميل بيانات الفحص",
  2034 |           exact: true,
  2035 |         }),
  2036 |       ).toBeVisible();
  2037 |     await dialog
  2038 |       .getByRole("button", { name: "تحميل أحدث بيانات الفحص", exact: true })
  2039 |       .click();
  2040 |     await expect(
  2041 |       dialog.getByLabel("النتيجة المستلمة", { exact: true }),
  2042 |     ).toHaveValue("Typed before uploading report");
  2043 |     await dialog
  2044 |       .getByLabel("سبب تصحيح النتيجة", { exact: true })
  2045 |       .fill("Add text to uploaded report");
  2046 |     await dialog
  2047 |       .getByRole("button", { name: "حفظ النتيجة", exact: true })
  2048 |       .click();
  2049 |     await expect(dialog).toHaveCount(0);
  2050 |     expect(
  2051 |       f.writes.find((w) => w.path === "/staff/test-orders/order-missing/result")
  2052 |         ?.body,
  2053 |     ).toEqual({
  2054 |       version: 5,
  2055 |       result: { text: "Typed before uploading report" },
  2056 |       reason: "Add text to uploaded report",
  2057 |     });
  2058 |   });
  2059 | 
  2060 | for (const width of [390, 768, 1440])
  2061 |   test(`clinical overview keeps long content inside ${width}px`, async ({
  2062 |     page,
  2063 |   }) => {
  2064 |     await page.setViewportSize({ width, height: 1100 });
  2065 |     await fixture(page, { longContent: true });
  2066 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  2067 |     if (width < 850) {
  2068 |       expect(
  2069 |         await page
  2070 |           .locator(".clinical-room-item")
  2071 |           .first()
  2072 |           .evaluate((el) => el.getBoundingClientRect().width),
> 2073 |       ).toBeGreaterThanOrEqual(225);
       |         ^ Error: expect(received).toBeGreaterThanOrEqual(expected)
  2074 |       expect(
  2075 |         await page
  2076 |           .locator(".clinical-room-name > strong")
  2077 |           .first()
  2078 |           .evaluate((el) => el.getBoundingClientRect().width),
  2079 |       ).toBeGreaterThanOrEqual(80);
  2080 |     }
  2081 |     await expect(page.locator(".clinical-patient-summary")).toContainText(
  2082 |       "Influenza",
  2083 |     );
  2084 |     expect(
  2085 |       await page.evaluate(() => document.documentElement.scrollWidth),
  2086 |     ).toBeLessThanOrEqual(width);
  2087 |     await page.screenshot({
  2088 |       path: test.info().outputPath(`clinical-overview-${width}.png`),
  2089 |       fullPage: true,
  2090 |     });
  2091 |   });
  2092 | 
  2093 | test("new room arrival does not steal the selected patient or clinical draft", async ({
  2094 |   page,
  2095 | }) => {
  2096 |   const f = await fixture(page);
  2097 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  2098 |   await page.getByRole("button", { name: "خطة العلاج", exact: true }).click();
  2099 |   const history = page.locator(
  2100 |     '.clinical-treatment-plan [name="instructions"]',
  2101 |   );
  2102 |   await history.fill("Preserve selected patient during live updates");
  2103 |   const dashboard = page.waitForResponse((r) =>
  2104 |     r.url().includes("/staff/dashboard"),
  2105 |   );
  2106 |   await f.arrival();
  2107 |   await dashboard;
  2108 |   await expect(
  2109 |     page.locator('.clinical-room-list [data-visit-id="v1"]'),
  2110 |   ).toHaveAttribute("aria-pressed", "true");
  2111 |   await expect(
  2112 |     page.locator(
  2113 |       '.clinical-room-list [data-visit-id="v1"] .clinical-room-name > strong',
  2114 |     ),
  2115 |   ).toHaveText("آدم أحمد");
  2116 |   await expect(history).toHaveValue(
  2117 |     "Preserve selected patient during live updates",
  2118 |   );
  2119 | });
  2120 | 
  2121 | test("empty room and history errors remain explicit and usable", async ({
  2122 |   page,
  2123 | }) => {
  2124 |   await fixture(page, { empty: true });
  2125 |   await expect(page.locator(".clinical-overview-placeholder")).toBeVisible();
  2126 |   await expect(page.locator(".clinical-room-option")).toHaveCount(0);
  2127 |   expect(
  2128 |     await page.evaluate(
  2129 |       () => document.documentElement.scrollWidth <= innerWidth,
  2130 |     ),
  2131 |   ).toBe(true);
  2132 | });
  2133 | 
  2134 | test("failed allergy history never becomes a negative assessment", async ({
  2135 |   page,
  2136 | }) => {
  2137 |   await fixture(page, { historyError: true });
  2138 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  2139 |   await expect(page.locator(".clinical-allergies")).toContainText(
  2140 |     "Synthetic history unavailable",
  2141 |   );
  2142 |   await expect(page.locator(".clinical-allergies")).not.toContainText(
  2143 |     "لا توجد حساسية",
  2144 |   );
  2145 | });
  2146 | 
  2147 | test("write-only doctor does not request protected longitudinal history", async ({
  2148 |   page,
  2149 | }) => {
  2150 |   const f = await fixture(page, {
  2151 |     permissions: ["patients.read", "clinical.write"],
  2152 |   });
  2153 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  2154 |   await expect(page.locator(".clinical-allergies")).toContainText("غير متاح");
  2155 |   expect(
  2156 |     f.reads.filter((path) =>
  2157 |       /clinical-profiles|\/records\?|\/growth/.test(path),
  2158 |     ),
  2159 |   ).toEqual([]);
  2160 |   await expect(
  2161 |     page.getByRole("button", { name: "إدخال النتيجة CRP", exact: true }),
  2162 |   ).toBeVisible();
  2163 | });
  2164 | 
  2165 | test("dark overview retains native theme and exposes all recorded measurements", async ({
  2166 |   page,
  2167 | }) => {
  2168 |   await page.addInitScript(() =>
  2169 |     localStorage.setItem("praxisrx-theme", "dark"),
  2170 |   );
  2171 |   await fixture(page, { longContent: true });
  2172 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  2173 |   await page
```