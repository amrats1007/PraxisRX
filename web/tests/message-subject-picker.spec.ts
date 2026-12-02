import { expect, test } from "@playwright/test";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test("staff chat makes more room for the conversation and keeps the composer visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 640 });
  await serveRegistrationBuild(page);
  const fixture = await receptionFixture(page, {
    lang: "ar",
    permissions: ["patients.read"],
  });
  const guardian = {
    id: "guardian-chat",
    name: "ولي أمر تجريبي",
    nameEn: "Synthetic Guardian",
    phone: "01021012001",
    active: true,
    hasAvatar: true,
    children: [
      { id: "patient-1", name: "المريض الأول التجريبي" },
      { id: "patient-2", name: "المريض الثاني التجريبي" },
    ],
  };
  let avatar =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPgyc8FAAFzAOmDvYVzAAAAAElFTkSuQmCC";
  await page.route("**/api/v1/staff/messages/guardian-chat/avatar", (route) =>
    route.fulfill({ json: { data: { avatar } } }),
  );
  await page.route(/\/api\/v1\/staff\/messages(?:\?|$)/, (route) =>
    route.fulfill({ json: { data: [{ id: "thread", guardian, unread: 0 }] } }),
  );
  await page.route(
    /\/api\/v1\/staff\/messages\/guardian-chat(?:\?|$)/,
    (route) =>
      route.fulfill({
        json: {
          data: {
            conversation: null,
            guardian,
            children: guardian.children,
            messages: [],
            unread: 0,
          },
        },
      }),
  );
  await page.goto("/staff/messages");
  const inboxItem = page.locator(".message-inbox-item");
  await expect(inboxItem.getByText(guardian.name, { exact: true })).toBeVisible();
  await expect(inboxItem.getByText(guardian.children[0].name)).toHaveCount(0);
  await inboxItem.click();
  const header = page.locator(".message-thread-header");
  const avatars = page.locator(
    ".message-inbox-item img, .message-thread-header img",
  );
  await expect(avatars).toHaveCount(2);
  await expect
    .poll(() =>
      avatars.evaluateAll((images: HTMLImageElement[]) =>
        images.map((image) => image.naturalWidth),
      ),
    )
    .toEqual([1, 1]);
  await expect.poll(fixture.connectionCount).toBeGreaterThan(0);
  avatar =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPI58kFAAHWAOnqC38dAAAAAElFTkSuQmCC";
  fixture.pushEvent("conversation.avatar.changed");
  await expect
    .poll(async () => {
      const urls = await avatars.evaluateAll((images: HTMLImageElement[]) =>
        images
          .filter((image) => image.naturalWidth > 0)
          .map((image) => image.src),
      );
      return urls.length === 2 && urls.every((url) => url === avatar);
    })
    .toBe(true);
  guardian.hasAvatar = false;
  fixture.pushEvent("conversation.avatar.changed");
  await expect(avatars).toHaveCount(0);
  await expect(header.locator(".message-avatar")).not.toBeEmpty();
  const guardianName = header.getByText(guardian.name, { exact: true });
  const patients = header.getByRole("group", { name: "المرضى المرتبطون" });
  await expect(patients.locator(".message-child")).toHaveText(
    guardian.children.map(({ name }) => name),
  );
  const phoneBadge = header.getByText(guardian.phone, { exact: true });
  await expect(phoneBadge).toBeVisible();
  await expect(phoneBadge).toHaveCSS("direction", "ltr");
  const headerBox = (await header.boundingBox())!;
  const nameBox = (await guardianName.boundingBox())!;
  const phoneBox = (await phoneBadge.boundingBox())!;
  const patientsBox = (await patients.boundingBox())!;
  expect(phoneBox.x + phoneBox.width).toBeLessThan(nameBox.x);
  expect(phoneBox.y + phoneBox.height / 2).toBeCloseTo(
    nameBox.y + nameBox.height / 2,
    0,
  );
  expect(patientsBox.y + patientsBox.height / 2).toBeCloseTo(
    nameBox.y + nameBox.height / 2,
    0,
  );
  expect(patientsBox.x - headerBox.x).toBeLessThan(24);
  expect(patientsBox.x + patientsBox.width).toBeLessThan(nameBox.x);
  const composer = page.locator(".message-composer");
  const subject = composer.getByRole("combobox", { name: "بخصوص" });
  const input = composer.getByRole("textbox", { name: "نص الرسالة" });
  const conversation = page.locator(".message-scroll");
  const app = page.locator('.messages-app[data-portal="staff"]');
  await expect(conversation).toBeVisible();
  await expect(app).toHaveCSS("height", "604px");
  expect((await conversation.boundingBox())!.height).toBeGreaterThan(379);
  await expect(subject).toBeVisible();
  await input.scrollIntoViewIfNeeded();
  await expect(input).toBeInViewport();
  const desktopInput = (await input.boundingBox())!;
  const desktopSubject = (await subject.boundingBox())!;
  expect(desktopSubject.y).toBeLessThan(desktopInput.y + desktopInput.height);
  expect(desktopSubject.y + desktopSubject.height).toBeGreaterThan(
    desktopInput.y,
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(conversation).toBeInViewport();
  await expect(app).toHaveCSS("height", "860px");
  expect((await conversation.boundingBox())!.height).toBeGreaterThan(634);
  await input.scrollIntoViewIfNeeded();
  await expect(input).toBeInViewport();

  await page.setViewportSize({ width: 390, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(guardianName).toBeInViewport();
  await expect(phoneBadge).toBeInViewport();
  expect(await patients.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
    true,
  );
  await expect(subject).toBeInViewport();
  await expect(input).toBeInViewport();
  const phoneSubject = (await subject.boundingBox())!;
  expect(phoneSubject.y + phoneSubject.height).toBeLessThan(
    (await input.boundingBox())!.y,
  );
});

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

    await page.setViewportSize({ width: 1440, height: 900 });
    const app = page.locator('.messages-app[data-portal="guardian"]');
    await expect(app).toHaveCSS("height", "860px");
    expect(
      (await page.locator(".message-scroll").boundingBox())!.height,
    ).toBeGreaterThan(634);
    const gap = await app.evaluate((app) => {
      const footer = document.querySelector(".workspace > .attribution")!;
      return (
        footer.getBoundingClientRect().top - app.getBoundingClientRect().bottom
      );
    });
    expect(gap).toBeCloseTo(20);
    const header = page.locator(".message-thread-title");
    const team = (await header.locator("strong").boundingBox())!;
    const replyHours = (await header.locator("small").boundingBox())!;
    expect(replyHours.y + replyHours.height / 2).toBeCloseTo(
      team.y + team.height / 2,
      0,
    );
    if (ar) expect(replyHours.x + replyHours.width).toBeLessThan(team.x);
    else expect(replyHours.x).toBeGreaterThan(team.x + team.width);

    const field = page.locator(".message-field");
    await field.scrollIntoViewIfNeeded();
    await expect(field).toBeInViewport();
    const desktopSubject = (await subject.boundingBox())!;
    const desktopField = (await field.boundingBox())!;
    expect(desktopSubject.y + desktopSubject.height / 2).toBeCloseTo(
      desktopField.y + desktopField.height / 2,
      0,
    );
    if (ar)
      expect(desktopSubject.x).toBeGreaterThan(
        desktopField.x + desktopField.width,
      );
    else
      expect(desktopSubject.x + desktopSubject.width).toBeLessThan(
        desktopField.x,
      );
  });
}
