import type { Page, TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";

export type LayoutFrame = {
  y: number;
  height: number;
  anchors: Record<
    string,
    { top: number; height: number; scrollTop: number } | null
  >;
  loading: { height: number; display: string; position: string }[];
};

export async function startLayoutSampling(
  page: Page,
  selectors: Record<string, string>,
) {
  await page.evaluate((selectors) => {
    const probe = { running: true, frames: [] as LayoutFrame[] };
    (window as any).layoutProbe = probe;
    const sample = () => {
      if (!probe.running) return;
      probe.frames.push({
        y: document.scrollingElement?.scrollTop || 0,
        height: document.documentElement.scrollHeight,
        anchors: Object.fromEntries(
          Object.entries(selectors).map(([name, selector]) => {
            const element = document.querySelector<HTMLElement>(selector);
            const box = element?.getBoundingClientRect();
            return [
              name,
              element && box
                ? {
                    top: box.top,
                    height: box.height,
                    scrollTop: element.scrollTop,
                  }
                : null,
            ];
          }),
        ),
        loading: [
          ...document.querySelectorAll<HTMLElement>('.state[aria-busy="true"]'),
        ].map((element) => ({
          height: element.getBoundingClientRect().height,
          display: getComputedStyle(element).display,
          position: getComputedStyle(element).position,
        })),
      });
      requestAnimationFrame(sample);
    };
    sample();
  }, selectors);
}

export async function finishLayoutSampling(page: Page): Promise<LayoutFrame[]> {
  return page.evaluate(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const probe = (window as any).layoutProbe;
    probe.running = false;
    return probe.frames;
  });
}

export async function attachLayoutFrames(
  info: TestInfo,
  name: string,
  frames: LayoutFrame[],
) {
  const path = info.outputPath(`${name}.json`);
  await writeFile(path, JSON.stringify(frames));
  await info.attach(name, { path, contentType: "application/json" });
}
