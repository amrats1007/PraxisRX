# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: clinical-overview.spec.ts >> ar doctor complaint tab edits reception measurements without losing other vital signs
- Location: tests\clinical-overview.spec.ts:1533:3

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  locator('.clinical-intake-card').locator('input[type="datetime-local"], [name="reason"]')
Expected: 0
Received: 8
Timeout:  5000ms

Call log:
  - Expect "toHaveCount" locator('.clinical-intake-card').locator('input[type="datetime-local"], [name="reason"]') with timeout 5000ms
  - waiting for locator('.clinical-intake-card').locator('input[type="datetime-local"], [name="reason"]')
    14 × locator resolved to 8 elements
       - unexpected value "8"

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
      - generic [ref=e19]:
        - generic "التحديث المباشر متصل" [ref=e24]
        - generic [ref=e25]: متصل بالخادم
      - generic [ref=e26]:
        - button "تثبيت التطبيق" [ref=e27] [cursor=pointer]
        - button "اللغة" [ref=e31] [cursor=pointer]
        - button "المظهر" [ref=e35] [cursor=pointer]
      - button "تغيير كلمة المرور" [ref=e38] [cursor=pointer]:
        - generic [ref=e42]: Synthetic doctor
      - button "تسجيل الخروج" [ref=e43] [cursor=pointer]
      - button "الإشعارات" [ref=e48] [cursor=pointer]
  - generic [ref=e53]:
    - main [ref=e54]:
      - generic [ref=e55]:
        - generic [ref=e56]:
          - region "المرضى بالغرفة" [ref=e57]:
            - generic [ref=e58]:
              - heading "المرضى بالغرفة" [level=2] [ref=e59]
              - generic [ref=e65]: "3"
            - generic [ref=e66]:
              - generic [ref=e67]:
                - button "آدم أحمد · ملف 2046" [pressed] [ref=e68] [cursor=pointer]:
                  - strong [ref=e74]: آدم أحمد
                  - generic [ref=e77]:
                    - generic [ref=e78]: عاجل
                    - generic [ref=e82]: ملف 2046
                    - generic [ref=e86]: 5 سنوات و5 أشهر
                    - generic [ref=e91]: بالغرفة
                    - time [ref=e101]: 10:15 ص
                - 'button "إنهاء الكشف: آدم أحمد" [ref=e102] [cursor=pointer]'
              - generic [ref=e107]:
                - button "ليلى عمر · ملف 2047" [ref=e108] [cursor=pointer]:
                  - strong [ref=e114]: ليلى عمر
                  - generic [ref=e115]:
                    - generic [ref=e116]: ملف 2047
                    - generic [ref=e120]: 5 سنوات و5 أشهر
                    - generic [ref=e125]: بالغرفة
                    - time [ref=e135]: 10:20 ص
                - 'button "إنهاء الكشف: ليلى عمر" [ref=e136] [cursor=pointer]'
              - generic [ref=e141]:
                - button "سليم يوسف · ملف 2048" [ref=e142] [cursor=pointer]:
                  - strong [ref=e148]: سليم يوسف
                  - generic [ref=e149]:
                    - generic [ref=e150]: ملف 2048
                    - generic [ref=e154]: 5 سنوات و5 أشهر
                    - generic [ref=e159]: بالغرفة
                    - time [ref=e169]: 10:25 ص
                - 'button "إنهاء الكشف: سليم يوسف" [ref=e170] [cursor=pointer]'
          - region "ملخص المريض والزيارة" [ref=e175]:
            - generic [ref=e176]:
              - region "الحساسية المسجلة" [ref=e177]:
                - strong [ref=e178]: الحساسية
                - generic [ref=e182]:
                  - generic [ref=e184]:
                    - generic [ref=e185]:
                      - term [ref=e186]: المسبب
                      - definition [ref=e187]:
                        - strong [ref=e188]: Penicillin
                    - generic [ref=e189]:
                      - term [ref=e190]: التفاعل
                      - definition [ref=e191]: Rash
                    - generic [ref=e192]:
                      - term [ref=e193]: الشدة
                      - definition [ref=e194]: غير معلوم
                  - button "التفاصيل" [ref=e195] [cursor=pointer]
              - region "الأمراض المزمنة المسجلة" [ref=e196]:
                - strong [ref=e197]: الأمراض المزمنة
                - generic [ref=e201]: الأمراض المزمنة غير معلومة؛ لم يُسجل تقييم.
            - generic "الشكوى والقياسات" [ref=e204]:
              - generic [ref=e205]:
                - strong [ref=e206]: "الشكوى الرئيسية:"
                - paragraph [ref=e210]: سعال وحرارة منذ يومين
              - generic [ref=e211]:
                - strong [ref=e212]: "القياسات:"
                - generic [ref=e219]:
                  - generic [ref=e220]: "الوزن: 18 kg"
                  - generic [ref=e226]: "الحرارة: 38.2 °C"
                  - generic [ref=e230]: "الطول: 108 cm"
                  - generic [ref=e238]: "pulse: 90 bpm"
                  - button "كل القياسات (7)" [ref=e244] [cursor=pointer]
            - generic [ref=e245]:
              - generic [ref=e246]:
                - generic [ref=e247]:
                  - heading "الفحوصات السابقة" [level=3] [ref=e248]
                  - button "كل الفحوصات" [ref=e251] [cursor=pointer]
                - generic [ref=e252]:
                  - strong [ref=e253]: CBC
                  - generic [ref=e254]: نتيجة مسجلة؛ لم تُراجع
                  - button "عرض النتيجة CBC" [ref=e259] [cursor=pointer]: عرض النتيجة
                - generic [ref=e263]:
                  - strong [ref=e264]: CRP
                  - generic [ref=e265]: بانتظار النتيجة
                  - button "إدخال النتيجة CRP" [ref=e270] [cursor=pointer]: إدخال النتيجة
              - generic [ref=e274]:
                - generic [ref=e275]:
                  - heading "التطعيمات" [level=3] [ref=e276]
                  - button "السجل الكامل" [ref=e284] [cursor=pointer]
                - generic [ref=e285]:
                  - strong [ref=e286]: MMR
                  - generic [ref=e287]: 12‏/8‏/2026
                  - generic [ref=e291]: موثقة
                - generic [ref=e295]:
                  - strong [ref=e296]: Influenza
                  - generic [ref=e297]: 24‏/10‏/2026
                  - generic [ref=e301]: خلال 7 أيام
                - generic [ref=e306]:
                  - strong [ref=e307]: Hepatitis A
                  - generic [ref=e308]: 10‏/10‏/2026
                  - generic [ref=e312]: موعد سابق منذ 7 أيام
        - generic [ref=e317]:
          - navigation "أقسام رعاية الطفل" [ref=e318]:
            - button "الشكوى والقياسات" [active] [pressed] [ref=e319] [cursor=pointer]
            - button "التاريخ المرضى" [ref=e325] [cursor=pointer]
            - button "الفحص الطبى" [ref=e330] [cursor=pointer]
            - button "التشخيص" [ref=e336] [cursor=pointer]
            - button "خطة العلاج" [ref=e341] [cursor=pointer]
            - button "النمو" [ref=e346] [cursor=pointer]
            - button "الوصفة الطبية" [ref=e350] [cursor=pointer]
            - button "تطعيم" [ref=e355] [cursor=pointer]
            - button "متابعة" [ref=e364] [cursor=pointer]
            - button "فحص" [ref=e368] [cursor=pointer]
          - generic [ref=e378]:
            - group [ref=e379]:
              - generic [ref=e380]:
                - generic [ref=e381]: الشكوى الرئيسية
                - textbox "الشكوى الرئيسية" [disabled] [ref=e382]: سعال وحرارة منذ يومين
                - generic [ref=e383]: مطلوب للدخول
              - generic [ref=e384]:
                - generic [ref=e385]:
                  - generic [ref=e386]: الوزن · kg
                  - spinbutton "الوزن · kg" [disabled] [ref=e387]: "18"
                  - generic [ref=e388]: مطلوب للدخول
                - generic [ref=e389]:
                  - generic [ref=e390]: وقت القياس الوزن
                  - textbox "وقت القياس الوزن" [disabled] [ref=e391]: 2026-10-17T10:15
              - generic [ref=e392]:
                - generic [ref=e393]:
                  - generic [ref=e394]: درجة الحرارة · °C
                  - spinbutton "درجة الحرارة · °C" [disabled] [ref=e395]: "38.2"
                  - generic [ref=e396]: اختياري
                - generic [ref=e397]:
                  - generic [ref=e398]: وقت القياس درجة الحرارة
                  - textbox "وقت القياس درجة الحرارة" [disabled] [ref=e399]: 2026-10-17T10:15
              - generic [ref=e400]:
                - generic [ref=e401]:
                  - generic [ref=e402]: الطول · cm
                  - spinbutton "الطول · cm" [disabled] [ref=e403]: "108"
                  - generic [ref=e404]: اختياري
                - generic [ref=e405]:
                  - generic [ref=e406]: وقت القياس الطول
                  - textbox "وقت القياس الطول" [disabled] [ref=e407]: 2026-10-17T10:15
              - generic [ref=e408]:
                - generic [ref=e409]:
                  - generic [ref=e410]: النبض · bpm
                  - spinbutton "النبض · bpm" [disabled] [ref=e411]: "90"
                  - generic [ref=e412]: اختياري
                - generic [ref=e413]:
                  - generic [ref=e414]: وقت القياس النبض
                  - textbox "وقت القياس النبض" [disabled] [ref=e415]: 2026-10-17T10:15
              - generic [ref=e416]:
                - generic [ref=e417]:
                  - generic [ref=e418]: تشبع الأكسجين · %
                  - spinbutton "تشبع الأكسجين · %" [disabled] [ref=e419]: "98"
                  - generic [ref=e420]: اختياري
                - generic [ref=e421]:
                  - generic [ref=e422]: وقت القياس تشبع الأكسجين
                  - textbox "وقت القياس تشبع الأكسجين" [disabled] [ref=e423]: 2026-10-17T10:15
              - generic [ref=e424]:
                - generic [ref=e425]:
                  - generic [ref=e426]: درجة مخصصة · points
                  - spinbutton "درجة مخصصة · points" [disabled] [ref=e427]: "0"
                  - generic [ref=e428]: اختياري
                - generic [ref=e429]:
                  - generic [ref=e430]: وقت القياس درجة مخصصة
                  - textbox "وقت القياس درجة مخصصة" [disabled] [ref=e431]: 2026-10-17T10:15
              - generic [ref=e432]:
                - generic [ref=e433]:
                  - generic [ref=e434]: retiredMetric · mm
                  - spinbutton "retiredMetric · mm" [disabled] [ref=e435]: "7"
                  - generic [ref=e436]: اختياري
                - generic [ref=e437]:
                  - generic [ref=e438]: وقت القياس retiredMetric
                  - textbox "وقت القياس retiredMetric" [disabled] [ref=e439]: 2026-10-17T10:15
              - generic [ref=e440]:
                - generic [ref=e441]: وضع قياس الطول
                - combobox "وضع قياس الطول" [disabled] [ref=e442]:
                  - option "—" [disabled]
                  - option "واقف" [disabled] [selected]
                  - option "مستلقي" [disabled]
              - generic [ref=e443]:
                - generic [ref=e444]:
                  - text: سبب التعديل
                  - generic [aria-hidden] [ref=e445]: "*"
                - textbox "سبب التعديل" [disabled] [ref=e446]
            - button "تعديل" [ref=e447] [cursor=pointer]
    - contentinfo [ref=e451]:
      - generic [ref=e452]:
        - generic [ref=e453]:
          - generic [ref=e454]: PraxisRX
          - paragraph [ref=e458]: رعاية منظّمة، وسجل آمن.
          - generic [ref=e459]:
            - generic [ref=e460]: إصدار 1.0.0
            - generic [ref=e461]: توقيت القاهرة · الجنيه المصري
        - navigation "سياسات العيادة" [ref=e462]:
          - button "شروط الاستخدام" [ref=e463] [cursor=pointer]
          - button "الخصوصية" [ref=e464] [cursor=pointer]
          - button "الاسترداد" [ref=e465] [cursor=pointer]
        - paragraph [ref=e466]:
          - text: تم تطوير نظام PraxisRX بواسطة
          - link "مسك التقنية" [ref=e467] [cursor=pointer]:
            - /url: https://misktech.vercel.app/
          - text: ، وهي المالكة لحقوقه. جميع حقوق النظام محفوظة.
```

# Test source

```ts
  1448 |     await expect(overview).toContainText("108");
  1449 |     await expect(overview).toContainText("MMR");
  1450 |     await expect(overview).toContainText("Influenza");
  1451 |     await expect(overview).toContainText("7");
  1452 |     const box = await page.locator(".clinical-overview").boundingBox();
  1453 |     expect(box?.height).toBeLessThanOrEqual(540);
  1454 |     await page.locator(".clinical-overview").screenshot({
  1455 |       path: test.info().outputPath(`clinical-overview-panel-${lang}.png`),
  1456 |     });
  1457 |     expect(
  1458 |       f.reads.some(
  1459 |         (path) => path.includes("/records?") && path.includes("kind="),
  1460 |       ),
  1461 |     ).toBe(true);
  1462 |     await overview
  1463 |       .getByRole("button", {
  1464 |         name: lang === "ar" ? "عرض النتيجة CBC" : "View result CBC",
  1465 |         exact: true,
  1466 |       })
  1467 |       .click();
  1468 |     await expect(page.getByRole("dialog")).toContainText(
  1469 |       "Synthetic secretary-entered CBC result",
  1470 |     );
  1471 |     await page.keyboard.press("Escape");
  1472 |     await overview
  1473 |       .getByRole("button", {
  1474 |         name: lang === "ar" ? "إدخال النتيجة CRP" : "Enter result CRP",
  1475 |         exact: true,
  1476 |       })
  1477 |       .click();
  1478 |     await page
  1479 |       .getByRole("dialog")
  1480 |       .getByLabel(lang === "ar" ? "النتيجة المستلمة" : "Received result", {
  1481 |         exact: true,
  1482 |       })
  1483 |       .fill("Physician-entered historical result");
  1484 |     await page
  1485 |       .getByRole("dialog")
  1486 |       .getByRole("button", {
  1487 |         name: lang === "ar" ? "حفظ النتيجة" : "Save result",
  1488 |         exact: true,
  1489 |       })
  1490 |       .click();
  1491 |     await expect(page.getByRole("dialog")).toHaveCount(0);
  1492 |     expect(
  1493 |       f.writes.find((w) => w.path === "/staff/test-orders/order-missing/result")
  1494 |         ?.body,
  1495 |     ).toEqual({
  1496 |       version: 4,
  1497 |       result: { text: "Physician-entered historical result" },
  1498 |     });
  1499 |     expect(f.runtimeErrors).toEqual([]);
  1500 |     await page.screenshot({
  1501 |       path: test.info().outputPath(`clinical-overview-${lang}.png`),
  1502 |       fullPage: true,
  1503 |     });
  1504 |   });
  1505 | 
  1506 | test("patient switching retains clinical drafts and separates unknown from negative allergy history", async ({
  1507 |   page,
  1508 | }) => {
  1509 |   await fixture(page);
  1510 |   const rooms = page.locator(".clinical-room-list");
  1511 |   await rooms.locator('[data-visit-id="v1"]').click();
  1512 |   await page.getByRole("button", { name: "خطة العلاج", exact: true }).click();
  1513 |   const history = page.locator(
  1514 |     '.clinical-treatment-plan [name="instructions"]',
  1515 |   );
  1516 |   await history.fill("First patient draft");
  1517 |   await rooms.locator('[data-visit-id="v2"]').click();
  1518 |   await expect(page.locator(".clinical-patient-summary")).not.toContainText(
  1519 |     "Penicillin",
  1520 |   );
  1521 |   await expect(page.locator(".clinical-allergies")).toContainText(
  1522 |     "لا توجد حساسية حسب التقييم المسجل",
  1523 |   );
  1524 |   await expect(history).toHaveValue("");
  1525 |   await history.fill("Second patient draft");
  1526 |   await rooms.locator('[data-visit-id="v3"]').click();
  1527 |   await expect(page.locator(".clinical-allergies")).toContainText("غير معلومة");
  1528 |   await rooms.locator('[data-visit-id="v1"]').click();
  1529 |   await expect(history).toHaveValue("First patient draft");
  1530 | });
  1531 | 
  1532 | for (const lang of ["ar", "en"] as const) {
  1533 |   test(`${lang} doctor complaint tab edits reception measurements without losing other vital signs`, async ({
  1534 |     page,
  1535 |   }) => {
  1536 |     const ar = lang === "ar";
  1537 |     const f = await fixture(page, { lang, fullIntake: true });
  1538 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  1539 |     const tabs = page.locator(".clinical-workflow-tabs button");
  1540 |     await expect(tabs.nth(0)).toHaveText(
  1541 |       ar ? "الشكوى والقياسات" : "Complaint and measurements",
  1542 |     );
  1543 |     await expect(tabs.nth(1)).toHaveText(
  1544 |       ar ? "التاريخ المرضى" : "Medical history",
  1545 |     );
  1546 |     await tabs.nth(0).click();
  1547 |     const panel = page.locator(".clinical-intake-card");
> 1548 |     await expect(panel.locator('input[type="datetime-local"], [name="reason"]')).toHaveCount(0);
       |                                                                                  ^ Error: expect(locator).toHaveCount(expected) failed
  1549 |     await expect(
  1550 |       panel.getByRole("heading", {
  1551 |         name: ar ? "الشكوى والقياسات" : "Complaint and measurements",
  1552 |         exact: true,
  1553 |       }),
  1554 |     ).toHaveCount(0);
  1555 |     await expect(panel.locator("details")).toHaveCount(0);
  1556 |     const weight = panel.locator('[name="weight"]');
  1557 |     await expect(weight).toHaveValue("18");
  1558 |     await expect(weight).toBeDisabled();
  1559 |     await expect(panel.locator('[name="pulse"]')).toHaveValue("90");
  1560 |     await expect(panel.locator('[name="oxygenSaturation"]')).toHaveValue("98");
  1561 |     await expect(panel.locator('[name="customScore"]')).toHaveValue("0");
  1562 |     await expect(panel.locator('[name="retiredMetric"]')).toHaveValue("7");
  1563 |     const originalPulse = structuredClone(
  1564 |       (f.visits[0].observations as any).pulse,
  1565 |     );
  1566 |     await panel
  1567 |       .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
  1568 |       .click();
  1569 |     await weight.fill("20");
  1570 |     await panel.locator('[name="chiefComplaint"]').fill("Reviewed complaint");
  1571 |     await panel
  1572 |       .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
  1573 |       .click();
  1574 |     await expect(weight).toBeDisabled();
  1575 |     await expect(weight).toHaveValue("20");
  1576 |     const write = f.writes.find(
  1577 |       (w) => w.path === "/staff/visits/v1/observations",
  1578 |     )!;
  1579 |     expect(write.body).toMatchObject({
  1580 |       version: 1,
  1581 |       chiefComplaint: "Reviewed complaint",
  1582 |       reason: ar ? "تحديث الشكوى والقياسات بواسطة الطبيب" : "Physician updated complaint and measurements",
  1583 |     });
  1584 |     expect(write.body.observations.weight.measuredAt).toBe("2026-10-17T07:30:00.000Z");
  1585 |     expect(write.body.observations.pulse).toEqual(originalPulse);
  1586 |     expect(write.body.observations.customScore.value).toBe(0);
  1587 |     expect(write.body.observations.retiredMetric).toMatchObject({
  1588 |       value: 7,
  1589 |       unit: "mm",
  1590 |     });
  1591 |     await expect(page.locator(".clinical-complaint")).toContainText(
  1592 |       "Reviewed complaint",
  1593 |     );
  1594 |     await expect(page.locator(".clinical-measurements")).toContainText("20");
  1595 |     await page.reload();
  1596 |     await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  1597 |     await expect(weight).toHaveValue("20");
  1598 |     await expect(panel.locator("details")).toHaveCount(0);
  1599 |     expect(f.runtimeErrors).toEqual([]);
  1600 |   });
  1601 | }
  1602 | 
  1603 | test("doctor saves intake changes before clinical finalization", async ({
  1604 |   page,
  1605 | }) => {
  1606 |   const f = await fixture(page, { lang: "en", fullIntake: true });
  1607 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  1608 |   const panel = page.locator(".clinical-intake-card");
  1609 |   await panel.getByRole("button", { name: "Edit", exact: true }).click();
  1610 |   await panel.locator('[name="weight"]').fill("22");
  1611 |   const finish = page.getByRole("button", {
  1612 |     name: "Finish consultation: " + f.patients[0].name,
  1613 |     exact: true,
  1614 |   });
  1615 |   await finish.click();
  1616 |   const dialog = page.getByRole("dialog");
  1617 |   await expect(dialog).toContainText(
  1618 |     "This visit has unsaved work. Save it before finishing the consultation.",
  1619 |   );
  1620 |   await expect(
  1621 |     dialog.getByRole("button", { name: "Finish consultation", exact: true }),
  1622 |   ).toBeDisabled();
  1623 |   await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  1624 |   expect(f.writes.some((w) => w.path.endsWith("/finalize"))).toBe(false);
  1625 |   await panel.getByRole("button", { name: "Save", exact: true }).click();
  1626 |   await expect(panel.locator('[name="weight"]')).toBeDisabled();
  1627 |   await finish.click();
  1628 |   await dialog
  1629 |     .getByRole("button", { name: "Finish consultation", exact: true })
  1630 |     .click();
  1631 |   await expect
  1632 |     .poll(() => f.writes.filter((w) => w.path.endsWith("/finalize")).length)
  1633 |     .toBe(1);
  1634 |   expect(f.writes.find((w) => w.path.endsWith("/finalize"))?.body.version).toBe(
  1635 |     2,
  1636 |   );
  1637 | });
  1638 | 
  1639 | test("read-only doctor sees all intake without an edit action", async ({
  1640 |   page,
  1641 | }) => {
  1642 |   const f = await fixture(page, {
  1643 |     lang: "en",
  1644 |     fullIntake: true,
  1645 |     permissions: ["patients.read", "clinical.read"],
  1646 |   });
  1647 |   await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  1648 |   const panel = page.locator(".clinical-intake-card");
```