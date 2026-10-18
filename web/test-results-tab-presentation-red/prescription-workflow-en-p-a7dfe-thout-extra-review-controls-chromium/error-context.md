# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: prescription-workflow.spec.ts >> en prescription selects configured doses, preserves visit drafts and requires saved signed output without extra review controls
- Location: tests\prescription-workflow.spec.ts:242:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('button', { name: 'Test medicine A', exact: true })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('button', { name: 'Test medicine A', exact: true }) with timeout 5000ms
  - waiting for getByRole('button', { name: 'Test medicine A', exact: true })

```

```yaml
- main:
  - status
  - navigation:
    - button "Patient one"
    - button "Patient two"
  - group:
    - heading "Medicines" [level=3]
    - button "Test medicine A دواء اختبار أ":
      - strong: Test medicine A
      - text: دواء اختبار أ
    - button "Test medicine B دواء اختبار ب":
      - strong: Test medicine B
      - text: دواء اختبار ب
    - heading "Doses" [level=3]
    - paragraph: Select a medicine to see its doses
    - text: Additional prescription instructions
    - textbox "Additional prescription instructions"
    - button "Save":
      - img
      - text: Save
  - complementary:
    - heading "Prescription preview" [level=3]
    - text: Published preprinted prescription layout
    - combobox "Published preprinted prescription layout":
      - option "Choose layout" [selected]
      - option "ورق روشتة الاختبار"
    - paragraph: Choose a published prescription layout to preview.
    - paragraph: The paper image is a preview reference. Only medicine content is printed on the preprinted paper.
    - button "Print" [disabled]:
      - img
      - text: Print
```

# Test source

```ts
  157 |           (r) =>
  158 |             r.patientId === url.searchParams.get("patientId") &&
  159 |             r.status !== "superseded",
  160 |         );
  161 |       else if (path.endsWith("/clinical-profiles") && req.method() === "GET")
  162 |         data = null;
  163 |       else if (
  164 |         path.endsWith("/print-paper-assets") &&
  165 |         req.method() === "POST"
  166 |       ) {
  167 |         writes.push({ path, body: req.postData() });
  168 |         data = { id: "paper", mediaType: "image/png", width: 100, height: 150 };
  169 |       } else if (req.method() !== "GET") {
  170 |         const body = req.postDataJSON();
  171 |         writes.push({ path, method: req.method(), body });
  172 |         if (path.endsWith("/print-templates"))
  173 |           data = {
  174 |             id: "new-template",
  175 |             name: body.name,
  176 |             body: body.body,
  177 |             status: "draft",
  178 |             version: 1,
  179 |           };
  180 |         else if (path.endsWith("/print"))
  181 |           data = { id: "artifact", hash: "test" };
  182 |         else if (path.endsWith("/settings/clinicalMasterData"))
  183 |           data = { value: body.value, version: 4 };
  184 |         else if (path.endsWith("/sign")) {
  185 |           const record = records.find((r) => path.includes("/" + r.id + "/"));
  186 |           record.status = "signed";
  187 |           record.version++;
  188 |           data = { ...record };
  189 |         } else if (path.endsWith("/clinical-profiles"))
  190 |           data = {
  191 |             id: "profile",
  192 |             patientId: "p1",
  193 |             status: "draft",
  194 |             version: 1,
  195 |             body: { profile: body.profile },
  196 |           };
  197 |         else {
  198 |           let record = records.find((r) => path.endsWith("/" + r.id));
  199 |           if (record) {
  200 |             record.body = body.body;
  201 |             record.version++;
  202 |           } else {
  203 |             record = {
  204 |               id: "rx" + (records.length + 1),
  205 |               ...body,
  206 |               version: 1,
  207 |               status: "draft",
  208 |               createdAt: "2026-10-18T10:00:00Z",
  209 |             };
  210 |             records.unshift(record);
  211 |           }
  212 |           data = { ...record };
  213 |         }
  214 |       } else if (path.includes("/print-artifacts/"))
  215 |         return route.fulfill({
  216 |           contentType: "application/pdf",
  217 |           body: "%PDF-1.4\n%%EOF",
  218 |         });
  219 |       return route.fulfill({ json: { data } });
  220 |     },
  221 |   );
  222 |   await page.goto("https://prescription.praxisrx.invalid/");
  223 |   await page.addScriptTag({ content: code });
  224 |   return {
  225 |     writes,
  226 |     previews,
  227 |     records,
  228 |     settings,
  229 |     fail() {
  230 |       failPreview = true;
  231 |     },
  232 |     delay() {
  233 |       delayPreview = true;
  234 |     },
  235 |     release() {
  236 |       delayPreview = false;
  237 |       release();
  238 |     },
  239 |   };
  240 | }
  241 | for (const lang of ["ar", "en"]) {
  242 |   test(`${lang} prescription selects configured doses, preserves visit drafts and requires saved signed output without extra review controls`, async ({
  243 |     page,
  244 |   }) => {
  245 |     const ar = lang === "ar",
  246 |       f = await fixture(page, { lang });
  247 |     await expect(
  248 |       page.getByRole("heading", {
  249 |         name: ar ? "الروشتة" : "Prescription",
  250 |         exact: true,
  251 |       }),
  252 |     ).toHaveCount(0);
  253 |     const medicine = (name: string) =>
  254 |       page.getByRole("button", { name, exact: false });
  255 |     await expect(
  256 |       page.getByRole("button",{name:ar ? "دواء اختبار أ" : "Test medicine A",exact:true}),
> 257 |     ).toBeVisible();
      |       ^ Error: expect(locator).toBeVisible() failed
  258 |     await expect(page.locator(".prescription-list").getByText(ar ? "Test medicine A" : "دواء اختبار أ",{exact:true})).toHaveCount(0);
  259 |     await expect(
  260 |       medicine(ar ? "دواء اختبار ب" : "Test medicine B"),
  261 |     ).toBeVisible();
  262 |     await expect(page.getByRole("searchbox")).toHaveCount(0);
  263 |     await expect(
  264 |       page.getByRole("button", { name: "جرعة أ", exact: false }),
  265 |     ).toHaveCount(0);
  266 |     await medicine(ar ? "دواء اختبار أ" : "Test medicine A").click();
  267 |     await expect(medicine(ar ? "جرعة أ" : "Dose A")).toBeVisible();
  268 |     await expect(page.locator(".prescription-list").getByText(ar ? "Dose A" : "جرعة أ",{exact:true})).toHaveCount(0);
  269 |     await expect(medicine(ar ? "جرعة ج" : "Dose C")).toHaveCount(0);
  270 |     await medicine(ar ? "جرعة أ" : "Dose A").click();
  271 |     await expect(page.locator(".prescription-selected-row")).toHaveCount(1);
  272 |     await medicine(ar ? "دواء اختبار ب" : "Test medicine B").click();
  273 |     await expect(medicine(ar ? "جرعة أ" : "Dose A")).toHaveCount(0);
  274 |     await medicine(ar ? "جرعة ج" : "Dose C").click();
  275 |     await page
  276 |       .getByRole("button", { name: "Patient two", exact: true })
  277 |       .click();
  278 |     await expect(page.locator(".prescription-selected-row")).toHaveCount(0);
  279 |     await page
  280 |       .getByRole("button", { name: "Patient one", exact: true })
  281 |       .click();
  282 |     await expect(page.locator(".prescription-selected-row")).toHaveCount(2);
  283 |     await page
  284 |       .getByLabel(
  285 |         ar
  286 |           ? "قالب ورق الروشتة الجاهز"
  287 |           : "Published preprinted prescription layout",
  288 |       )
  289 |       .selectOption("template");
  290 |     await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
  291 |       "data-ready",
  292 |       "true",
  293 |     );
  294 |     await expect(page.getByRole("checkbox")).toHaveCount(0);
  295 |     await expect(
  296 |       page.getByText(ar ? "طلب مهمة من المساعد" : "Request assistant task", {
  297 |         exact: true,
  298 |       }),
  299 |     ).toHaveCount(0);
  300 |     const print = page.getByRole("button", {
  301 |       name: ar ? "طباعة" : "Print",
  302 |       exact: true,
  303 |     });
  304 |     await expect(print).toBeDisabled();
  305 |     await page
  306 |       .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
  307 |       .click();
  308 |     await expect(
  309 |       page.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
  310 |     ).toBeEnabled();
  311 |     expect(f.writes[0].body).toMatchObject({
  312 |       patientId: "p1",
  313 |       visitId: "v1",
  314 |       kind: "prescription",
  315 |       body: {
  316 |         medicines: [
  317 |           { medicineId: "m1", doseId: "d1" },
  318 |           { medicineId: "m2", doseId: "d3" },
  319 |         ],
  320 |       },
  321 |     });
  322 |     await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
  323 |       "data-ready",
  324 |       "true",
  325 |     );
  326 |     await page
  327 |       .getByRole("button", {
  328 |         name: ar ? "توقيع الروشتة" : "Sign prescription",
  329 |       })
  330 |       .click();
  331 |     await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
  332 |       "data-ready",
  333 |       "true",
  334 |     );
  335 |     await expect(print).toBeEnabled();
  336 |     // Avoid a native print dialog in the isolated browser test.
  337 |     await page.evaluate(() => {
  338 |       Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
  339 |         get: () => ({ print: () => {} }),
  340 |         configurable: true,
  341 |       });
  342 |     });
  343 |     await print.click();
  344 |     await expect
  345 |       .poll(() => f.writes.filter((w) => w.path.endsWith("/print")).length)
  346 |       .toBe(1);
  347 |     expect(f.writes.find((w) => w.path.endsWith("/print")).body).toEqual({
  348 |       templateId: "template",
  349 |     });
  350 |     expect(f.previews.at(-1).values.medicines).toContain(
  351 |       "Entered dose instruction",
  352 |     );
  353 |     const output = page.getByRole("link", {
  354 |       name: ar ? "فتح ملف الطباعة" : "Open print output",
  355 |       exact: true,
  356 |     });
  357 |     await expect(output).toBeVisible();
```