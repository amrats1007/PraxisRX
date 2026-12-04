import { expect, test, type Page } from "@playwright/test";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

type VoiceUpload = {
  type: string;
  size: number;
  header: string;
  dataBytes: number;
  audio: boolean;
  caption: FormDataEntryValue | null;
  key: string | null;
};

async function useTestMicrophone(page: Page) {
  // Supply a tone at the microphone boundary. The real audio graph, encoder,
  // preview and multipart composer run in the browser.
  await page.addInitScript(() => {
    const tracks: MediaStreamTrack[] = [];
    const uploads: VoiceUpload[] = [];
    Object.assign(window, { voiceTracks: tracks, voiceUploads: uploads });
    if (!navigator.mediaDevices || typeof AudioWorkletNode === "undefined")
      return;
    // This fixture serves the build through page routes. The worklet fetch can
    // bypass those routes, so fetch the emitted asset from the page first.
    const addModule = Worklet.prototype.addModule;
    Worklet.prototype.addModule = async function (url, options) {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Cannot load the recording processor");
      const objectURL = URL.createObjectURL(await response.blob());
      try {
        await addModule.call(this, objectURL, options);
      } finally {
        URL.revokeObjectURL(objectURL);
      }
    };
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const context = new AudioContext();
        const tone = context.createOscillator();
        const gain = context.createGain();
        gain.gain.value = 0.05;
        const destination = context.createMediaStreamDestination();
        tone.connect(gain).connect(destination);
        tone.start();
        const [track] = destination.stream.getAudioTracks();
        const stop = track.stop.bind(track);
        track.stop = () => {
          stop();
          void context.close();
        };
        tracks.push(track);
        await context.resume();
        return destination.stream;
      },
    });
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const body = init?.body;
      const file = body instanceof FormData ? body.get("file") : null;
      if (body instanceof FormData && file instanceof File) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        uploads.push({
          type: file.type,
          size: file.size,
          header: new TextDecoder().decode(bytes.subarray(8, 12)),
          dataBytes: new DataView(bytes.buffer).getUint32(40, true),
          audio: bytes.subarray(44).some((byte) => byte !== 0),
          caption: body.get("body"),
          key: new Headers(init?.headers).get("Idempotency-Key"),
        });
      }
      return fetch(input, init);
    };
  });
  return {
    uploads: () =>
      page.evaluate(
        () =>
          (window as unknown as { voiceUploads: VoiceUpload[] }).voiceUploads,
      ),
    tracks: () =>
      page.evaluate(() =>
        (
          window as unknown as { voiceTracks: MediaStreamTrack[] }
        ).voiceTracks.map((track) => track.readyState),
      ),
  };
}

const emptyThread = {
  conversation: null,
  children: [],
  messages: [],
  hasMore: false,
  readSeq: 0,
  counterpartReadSeq: 0,
  unread: 0,
};

test("a guardian previews a recorded voice message and can retry the same draft", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page, { lang: "en" });
  const microphone = await useTestMicrophone(page);
  let posts = 0;
  await page.route(/\/api\/v1\/guardian\/messages(?:\?|$)/, (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({ json: { data: emptyThread } });
    if (++posts === 1)
      return route.fulfill({
        status: 500,
        json: {
          error: { code: "internal", message: "Synthetic send failure" },
        },
      });
    return route.fulfill({ json: { data: { id: "sent-voice" } } });
  });
  await page.goto("/guardian/messages");
  const composer = page.locator(".message-composer");
  const record = composer.getByRole("button", { name: "Record Voice Message" });
  const send = composer.getByRole("button", { name: "Send", exact: true });
  const caption = composer.getByRole("textbox", { name: "Message" });
  const preview = composer.locator('audio[aria-label="Voice message preview"]');

  await caption.fill("For the clinic team");
  const supported = await page.evaluate(() =>
    Boolean(
      navigator.mediaDevices &&
      typeof AudioContext !== "undefined" &&
      typeof AudioWorkletNode !== "undefined",
    ),
  );
  if (!supported) {
    await record.click();
    await expect(
      page.getByText("Voice recording is unavailable in this browser."),
    ).toBeVisible();
    await expect(send).toBeEnabled();
    return;
  }
  await record.click();
  await expect(
    composer.getByRole("button", { name: "Stop Recording" }),
  ).toBeEnabled();
  await expect(send).toBeDisabled();
  await composer.getByRole("button", { name: "Cancel Recording" }).click();
  await expect.poll(microphone.tracks).toEqual(["ended"]);
  await expect(caption).toHaveValue("For the clinic team");
  expect(posts).toBe(0);

  await record.click();
  await expect(composer.getByRole("timer")).toHaveText(/^(?!0:00$)\d+:\d{2}$/);
  await composer.getByRole("button", { name: "Stop Recording" }).click();
  await expect(preview).toBeVisible();
  await expect
    .poll(() => preview.evaluate((audio: HTMLAudioElement) => audio.duration))
    .toBeGreaterThan(0);
  await expect.poll(microphone.tracks).toEqual(["ended", "ended"]);
  await send.click();
  await expect(page.getByText("Synthetic send failure")).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(caption).toHaveValue("For the clinic team");
  await send.click();
  await expect.poll(async () => (await microphone.uploads()).length).toBe(2);
  const [first, second] = await microphone.uploads();
  expect(first).toMatchObject({
    type: "audio/wav",
    header: "WAVE",
    audio: true,
    caption: "For the clinic team",
  });
  expect(first.size).toBeGreaterThan(44);
  expect(first.dataBytes).toBe(first.size - 44);
  expect(first.key).toBeTruthy();
  expect(second).toEqual(first);
  await expect(preview).toHaveCount(0);
  await expect(caption).toHaveValue("");
});

test("clinic staff can open a voice message in the Arabic conversation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    lang: "ar",
    permissions: ["messages.read", "messages.send"],
  });
  const guardian = {
    id: "voice-guardian",
    name: "ولي أمر تجريبي",
    nameEn: "Test Guardian",
    phone: "01021012001",
    active: true,
    children: [],
  };
  const createdAt = "2026-10-12T10:00:00Z";
  const recording = Buffer.alloc(44 + 32000);
  recording.write(
    "RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x80\x3e\0\0\0\x7d\0\0\x02\0\x10\0data",
    "latin1",
  );
  recording.writeUInt32LE(recording.length - 8, 4);
  recording.writeUInt32LE(recording.length - 44, 40);
  let downloads = 0;
  await page.route(/\/api\/v1\/staff\/messages(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "thread",
            guardian,
            lastSeq: 1,
            lastMessageAt: createdAt,
            lastMessage: {
              body: "",
              authorPortal: "guardian",
              fileMediaType: "audio/wav",
              fileName: "voice-message.wav",
            },
            unread: 1,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/staff/messages/voice-guardian", (route) =>
    route.fulfill({
      json: {
        data: {
          ...emptyThread,
          guardian,
          conversation: { id: "thread", lastSeq: 1, lastMessageAt: createdAt },
          messages: [
            {
              id: "voice",
              seq: 1,
              authorId: guardian.id,
              authorPortal: "guardian",
              authorName: guardian.name,
              body: "",
              createdAt,
              file: {
                id: "voice",
                mediaType: "audio/wav",
                size: recording.length,
                name: "voice-message.wav",
              },
            },
          ],
        },
      },
    }),
  );
  await page.route(
    "**/api/v1/staff/messages/voice-guardian/files/voice",
    (route) => {
      downloads++;
      return route.fulfill({ contentType: "audio/wav", body: recording });
    },
  );
  await page.goto("/staff/messages");
  const item = page
    .locator(".message-inbox-item")
    .filter({ hasText: guardian.name });
  await expect(item).toContainText("رسالة صوتية");
  await item.click();
  await expect(
    page.getByRole("button", { name: "تسجيل رسالة صوتية" }),
  ).toBeVisible();
  const play = page.getByRole("button", { name: "تشغيل الرسالة الصوتية" });
  await expect(play).toBeVisible();
  expect(downloads).toBe(0);
  await play.click();
  const player = page.locator(
    '.message-bubble audio[aria-label="رسالة صوتية"]',
  );
  const download = page.getByRole("link", { name: "تنزيل الرسالة الصوتية" });
  // Probe native decoding independently. Some WebKit test builds report WAV
  // support through canPlayType but cannot decode even a valid WAV.
  const playable = await page.evaluate((bytes) => {
    return new Promise<boolean>((resolve) => {
      const audio = document.createElement("audio");
      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0))], {
          type: "audio/wav",
        }),
      );
      const finish = (supported: boolean) => {
        URL.revokeObjectURL(url);
        resolve(supported);
      };
      audio.onloadedmetadata = () => finish(true);
      audio.onerror = () => finish(false);
      audio.src = url;
    });
  }, recording.toString("base64"));
  if (playable) {
    await expect(player).toBeVisible();
    await expect
      .poll(() => player.evaluate((audio: HTMLAudioElement) => audio.duration))
      .toBe(1);
  } else {
    await expect(download).toBeVisible();
    await expect(download).toHaveAttribute("download", "voice-message.wav");
  }
  expect(downloads).toBe(1);
  expect(
    await page.locator(".message-bubble").evaluate((bubble) => {
      const { left, right } = bubble.getBoundingClientRect();
      return left >= 0 && right <= innerWidth;
    }),
  ).toBe(true);
});
