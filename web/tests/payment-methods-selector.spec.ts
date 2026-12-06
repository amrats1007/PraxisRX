import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { resolve } from "node:path";
import {
  defaultPaymentMethods,
  type PaymentMethods,
  type VisitPaymentValue,
} from "../src/finance/payment-methods-model";

const bundle = buildSync({
  absWorkingDir: resolve(import.meta.dirname, ".."),
  bundle: true,
  alias: sourceAliases,
  write: false,
  platform: "browser",
  format: "iife",
  outfile: "selector.js",
  loader: { ".css": "empty" },
  stdin: {
    resolveDir: resolve(import.meta.dirname, ".."),
    loader: "tsx",
    contents: `
    import React, {useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {AppContext} from './src/shared/ui';
    import {PaymentMethodsProvider, usePaymentMethods} from './src/finance/payment-methods';
    import {VisitPaymentChoice} from './src/finance/visit-payment-choice';
    function Choice() {
      const [value,setValue] = useState(window.initial || {paymentMode:'later',transferType:''});
      const source = usePaymentMethods();
      return <><VisitPaymentChoice mode={value.paymentMode} transferType={value.transferType} recorded={window.recorded} onModeChange={(paymentMode,transferType)=>setValue({paymentMode,transferType:transferType||''})}/><output>{JSON.stringify(value)}</output><button onClick={source.reload}>Reload catalog</button></>;
    }
    createRoot(document.getElementById('root')).render(<AppContext.Provider value={{lang:'en',actor:{id:'test',portal:'staff',permissions:['*']},epochs:{},refresh:0,accessRevision:0,applicationScope:null,receptionAccessPending:false}}><PaymentMethodsProvider><Choice/></PaymentMethodsProvider></AppContext.Provider>);
  `,
  },
}).outputFiles[0].text;

async function selector(
  page: Page,
  catalog: PaymentMethods,
  initial?: VisitPaymentValue,
  recorded?: VisitPaymentValue,
) {
  await page.addInitScript(
    ({ initial, recorded }) => {
      Object.assign(window, { initial, recorded });
    },
    { initial, recorded },
  );
  await page.route("**/api/v1/staff/payment-methods", (route) =>
    route.fulfill({ json: { data: { value: catalog, version: 1 } } }),
  );
  await page.route("**/selector.js", (route) =>
    route.fulfill({ body: bundle, contentType: "application/javascript" }),
  );
  await page.route("**/payment-selector", (route) =>
    route.fulfill({
      body: '<div id="root"></div><script src="/selector.js"></script>',
      contentType: "text/html",
    }),
  );
  await page.goto("/payment-selector");
  await expect(
    page.getByLabel("Payment Method", { exact: true }),
  ).toBeEnabled();
}

test("root-only payment is valid and root changes clear optional children atomically", async ({
  page,
}) => {
  await selector(page, defaultPaymentMethods());
  const root = page.getByLabel("Payment Method", { exact: true });
  await root.selectOption("transfer");
  await expect(page.locator("output")).toHaveText(
    '{"paymentMode":"transfer","transferType":""}',
  );
  const child = page.getByLabel("Payment Option", { exact: true });
  await expect(child).toHaveValue("");
  await child.selectOption("instapay");
  await root.selectOption("cash");
  await expect(page.locator("output")).toHaveText(
    '{"paymentMode":"cash","transferType":""}',
  );
});

test("only an unchanged recorded disabled method is retained, with its snapshot", async ({
  page,
}) => {
  const recorded = {
    paymentMode: "removed",
    transferType: "old-child",
    paymentLabelEn: "Card — Visa",
    paymentLabelAr: "بطاقة — فيزا",
  };
  await selector(page, defaultPaymentMethods(), recorded, recorded);
  const root = page.getByLabel("Payment Method", { exact: true });
  await expect(root).toHaveValue("removed");
  await expect(root.locator('option[value="removed"]')).toHaveText(
    "Card — Visa",
  );
  await expect(root.locator('option[value="removed"]')).toHaveAttribute(
    "disabled",
    "",
  );
  await root.selectOption("later");
  await expect(root.locator('option[value="removed"]')).toHaveCount(0);
});

test("disabled saved child is retained until the payment method changes", async ({
  page,
}) => {
  const catalog = defaultPaymentMethods();
  catalog.methods[1].children[1].enabled = false;
  const recorded = { paymentMode: "transfer", transferType: "wallet" };
  await selector(page, catalog, recorded, recorded);
  const child = page.getByLabel("Payment Option", { exact: true });
  await expect(child).toHaveValue("wallet");
  await expect(child.locator('option[value="wallet"]')).toHaveAttribute(
    "disabled",
    "",
  );
  const root = page.getByLabel("Payment Method", { exact: true });
  await root.selectOption("cash");
  await root.selectOption("transfer");
  await expect(child).toHaveValue("");
  await expect(child.locator('option[value="wallet"]')).toHaveCount(0);
});

test("a fresh disabled default resets to unpaid", async ({ page }) => {
  const catalog = defaultPaymentMethods();
  catalog.methods[0].enabled = false;
  await selector(page, catalog, { paymentMode: "cash" });
  await expect(page.getByLabel("Payment Method", { exact: true })).toHaveValue(
    "later",
  );
});

test("catalog reload removes an inactive new selection and retains an exact recorded choice", async ({
  page,
}) => {
  const catalog = defaultPaymentMethods();
  await selector(page, catalog);
  const root = page.getByLabel("Payment Method", { exact: true });
  await root.selectOption("cash");
  catalog.methods[0].enabled = false;
  await page
    .getByRole("button", { name: "Reload catalog", exact: true })
    .click();
  await expect(root).toHaveValue("later");
});
