import { expect, type Locator } from "@playwright/test";

/** Check real rendered forms, including collapsed details and disabled controls. */
export async function expectFieldHints(scope: Locator) {
  const result = await scope
    .locator("input,textarea,select")
    .evaluateAll((fields) => {
      const supported = new Set([
        "text",
        "search",
        "email",
        "url",
        "tel",
        "password",
        "number",
        "textarea",
      ]);
      const missing: string[] = [];
      let hinted = 0;
      for (const field of fields as (
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      )[]) {
        const label =
          field.getAttribute("aria-label") ||
          field.name ||
          field.id ||
          field.outerHTML.slice(0, 100);
        // Desktop WebKit resolves date/time .type to "text" even though the
        // declared native type remains date/time. Audit the intended control.
        const type = field.getAttribute("type") || field.type;
        if (field instanceof HTMLSelectElement) {
          for (const choice of field.options)
            if (
              choice.value === "" &&
              !choice.textContent?.replace(/[\s—–-]/g, "")
            )
              missing.push(`${label}: blank select prompt`);
        } else if (supported.has(type)) {
          hinted++;
          if (!field.placeholder.trim())
            missing.push(`${label}: missing placeholder`);
        }
      }
      return { missing, hinted };
    });
  expect(result.hinted).toBeGreaterThan(0);
  expect(result.missing).toEqual([]);
}
