import { expect, test } from "@playwright/test";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";

for (const lang of ["ar", "en"] as const) {
  test(`${lang} message subject opens an accessible list above the composer`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const general = ar ? "استفسار عام" : "General Question";
    const child = "Synthetic Child";
    await page.setViewportSize({ width: 360, height: 800 });
    await guardianWorkspaceFixture(page, { lang });
    await page.route(/\/api\/v1\/guardian\/messages(?:\?|$)/, (route) =>
      route.fulfill({
        json: {
          data: {
            conversation: null,
            children: [{ id: "patient-1", name: child }],
            messages: [],
            hasMore: false,
            readSeq: 0,
            counterpartReadSeq: 0,
            unread: 0,
          },
        },
      }),
    );
    await page.goto("/guardian/messages");

    const subject = page.getByRole("combobox", {
      name: ar ? "بخصوص" : "About",
    });
    const list = page.getByRole("listbox");
    await subject.click();
    await expect(list).toBeVisible();
    await expect(
      list.getByRole("option", { name: general, selected: true }),
    ).toBeVisible();
    const triggerBox = (await subject.boundingBox())!;
    const listBox = (await list.boundingBox())!;
    expect(listBox.y + listBox.height).toBeLessThan(triggerBox.y);
    expect(listBox.x).toBeGreaterThanOrEqual(0);
    expect(listBox.x + listBox.width).toBeLessThanOrEqual(360);

    await subject.press("ArrowDown");
    await subject.press("Enter");
    await expect(subject).toContainText(child);
    await expect(list).toBeHidden();
    await subject.press("ArrowUp");
    await expect(
      list.getByRole("option", { name: child, selected: true }),
    ).toBeVisible();
    await subject.press("Escape");
    await expect(subject).toBeFocused();
    await expect(list).toBeHidden();

    await subject.click();
    await list.getByRole("option", { name: general }).click();
    await expect(subject).toContainText(general);
    await expect(list).toBeHidden();

    await subject.click();
    await page
      .getByRole("textbox", {
        name: ar ? "نص الرسالة" : "Message",
        exact: true,
      })
      .click();
    await expect(list).toBeHidden();
  });
}
