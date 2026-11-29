import { expect, test, type Page } from "@playwright/test";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";

type Upload = {
  name: string;
  type: string;
  size: number;
  width: number;
  height: number;
  sha256: string;
};

async function sha256(bytes: Buffer) {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(bytes).digest("hex");
}

// Records the file each message upload carries, inside the page. WebKit does
// not expose multipart file bytes to request interception, so the request body
// cannot be inspected there.
async function recordUploads(page: Page) {
  await page.addInitScript(() => {
    const uploads: unknown[] = [];
    (window as unknown as { __uploads: unknown[] }).__uploads = uploads;
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const body = init?.body;
      if (body instanceof FormData && body.get("file") instanceof File) {
        const file = body.get("file") as File;
        const bitmap = await createImageBitmap(file);
        const digest = await crypto.subtle.digest(
          "SHA-256",
          await file.arrayBuffer(),
        );
        uploads.push({
          name: file.name,
          type: file.type,
          size: file.size,
          width: bitmap.width,
          height: bitmap.height,
          sha256: [...new Uint8Array(digest)]
            .map((value) => value.toString(16).padStart(2, "0"))
            .join(""),
        });
        bitmap.close();
      }
      return original(input, init);
    };
  });
  return () =>
    page.evaluate(
      () => (window as unknown as { __uploads: Upload[] }).__uploads,
    );
}

async function syntheticImage(
  page: Page,
  type: string,
  width: number,
  height: number,
) {
  const base64 = await page.evaluate(
    async ({ type, width, height }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d")!;
      const pixels = context.createImageData(width, height);
      // Noise keeps the photo large, like detailed camera images.
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = (i * 7) % 251;
        pixels.data[i + 1] = Math.random() * 255;
        pixels.data[i + 2] = (i >> 9) % 255;
        pixels.data[i + 3] = 255;
      }
      context.putImageData(pixels, 0, 0);
      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((value) => resolve(value!), type, 0.98),
      );
      const data = new Uint8Array(await blob.arrayBuffer());
      let text = "";
      for (const value of data) text += String.fromCharCode(value);
      return btoa(text);
    },
    { type, width, height },
  );
  return Buffer.from(base64, "base64");
}

test("large camera photos are resized before upload and PNG files are sent as is", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 900, height: 800 });
  await guardianWorkspaceFixture(page, { lang: "en" });
  const uploads = await recordUploads(page);
  await page.route(/\/api\/v1\/guardian\/messages(?:\?|$)/, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { data: { id: "sent" } } })
      : route.fulfill({
          json: {
            data: {
              conversation: { id: "photo-thread", lastSeq: 0 },
              children: [],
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
  const input = page.locator('.message-composer-row input[type="file"]');
  const send = page.getByRole("button", { name: "Send" });

  const photo = await syntheticImage(page, "image/jpeg", 4000, 3000);
  await input.setInputFiles({
    name: "rash.jpeg",
    mimeType: "image/jpeg",
    buffer: photo,
  });
  await expect(send).toBeEnabled();
  await send.click();
  await expect.poll(async () => (await uploads()).length).toBe(1);
  const [resized] = await uploads();
  expect(resized).toMatchObject({
    name: "rash.jpg",
    type: "image/jpeg",
    width: 2560,
    height: 1920,
  });
  expect(resized.size).toBeGreaterThan(0);
  expect(resized.size).toBeLessThan(photo.length * 0.8);

  const screenshot = await syntheticImage(page, "image/png", 1800, 1200);
  await input.setInputFiles({
    name: "lab-result.png",
    mimeType: "image/png",
    buffer: screenshot,
  });
  await expect(send).toBeEnabled();
  await send.click();
  await expect.poll(async () => (await uploads()).length).toBe(2);
  expect((await uploads())[1]).toEqual({
    name: "lab-result.png",
    type: "image/png",
    size: screenshot.length,
    width: 1800,
    height: 1200,
    sha256: await sha256(screenshot),
  });
});
