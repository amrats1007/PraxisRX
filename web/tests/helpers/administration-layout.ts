import { expect, type Locator } from "@playwright/test";

export async function expectSelectionPromptCentered(prompt: Locator) {
  const spacing = await prompt.evaluate((element) => {
    const panel = element.parentElement!;
    const header = panel.querySelector(".card-title")!;
    const panelBounds = panel.getBoundingClientRect();
    const panelStyle = getComputedStyle(panel);
    const contentTop =
      header.getBoundingClientRect().bottom +
      parseFloat(getComputedStyle(header).marginBlockEnd);
    const contentBottom =
      panelBounds.bottom -
      parseFloat(panelStyle.borderBlockEndWidth) -
      parseFloat(panelStyle.paddingBlockEnd);
    const icon = element.querySelector("svg")!.getBoundingClientRect();
    const description = element.querySelector("p")!.getBoundingClientRect();

    return {
      horizontalOffset: Math.abs(
        (icon.left + icon.right - panelBounds.left - panelBounds.right) / 2,
      ),
      spaceAbove: icon.top - contentTop,
      spaceBelow: contentBottom - description.bottom,
    };
  });

  expect(spacing.horizontalOffset).toBeLessThan(1);
  expect(Math.abs(spacing.spaceAbove - spacing.spaceBelow)).toBeLessThan(1);
  expect(Math.min(spacing.spaceAbove, spacing.spaceBelow)).toBeGreaterThan(12);
}
