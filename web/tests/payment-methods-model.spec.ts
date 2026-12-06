import { expect, test } from "@playwright/test";
import {
  defaultPaymentMethods,
  paymentMethodOptions,
  paymentSubmethodOptions,
  visitPaymentLabel,
  isPaidVisitChoice,
} from "../src/finance/payment-methods-model";

test("method choices allow parent-only payment and retain only an exact recorded inactive choice", () => {
  const catalog = defaultPaymentMethods();
  expect(
    paymentSubmethodOptions(catalog, "transfer").map((item) => item.id),
  ).toEqual(["instapay", "wallet"]);
  catalog.methods[1].enabled = false;
  const recorded = {
    paymentMode: "transfer",
    transferType: "wallet",
    paymentLabelEn: "Transfer — Wallet",
  };
  expect(paymentMethodOptions(catalog).map((item) => item.id)).toEqual([
    "cash",
  ]);
  expect(
    paymentMethodOptions(catalog, recorded).map((item) => item.id),
  ).toEqual(["cash", "transfer"]);
  expect(paymentMethodOptions(catalog, recorded)[1].nameEn).toBe(
    "Transfer — Wallet",
  );
  expect(
    paymentSubmethodOptions(catalog, "transfer", recorded).map(
      (item) => item.id,
    ),
  ).toEqual(["wallet"]);
  expect(paymentSubmethodOptions(catalog, "cash", recorded)).toEqual([]);
});

test("historical labels prefer bilingual snapshots and retain legacy or readable unknown values", () => {
  expect(
    visitPaymentLabel(
      {
        paymentMode: "custom",
        paymentLabelAr: "بطاقة",
        paymentLabelEn: "Card",
      },
      "ar",
    ),
  ).toBe("بطاقة");
  expect(
    visitPaymentLabel(
      {
        paymentMode: "custom",
        paymentLabelAr: "بطاقة",
        paymentLabelEn: "Card",
      },
      "en",
    ),
  ).toBe("Card");
  expect(visitPaymentLabel({ paymentMode: "transfer" }, "en")).toBe("Transfer");
  expect(
    visitPaymentLabel(
      { paymentMode: "transfer", transferType: "instapay" },
      "en",
    ),
  ).toBe("InstaPay");
  expect(
    visitPaymentLabel(
      { paymentMode: "transfer", transferType: "wallet" },
      "en",
    ),
  ).toBe("Electronic Wallet");
  expect(
    visitPaymentLabel({ paymentMode: "bank_card", transferType: "visa" }, "en"),
  ).toBe("bank card — visa");
  expect(visitPaymentLabel({}, "en")).toBe("Unpaid");
  expect(visitPaymentLabel({ paymentMode: "later" }, "ar")).toBe("غير مدفوع");
});

test("all nonempty roots other than unpaid are paid registration metadata", () => {
  expect(isPaidVisitChoice({ paymentMode: "custom" })).toBe(true);
  expect(isPaidVisitChoice({ paymentMode: "transfer" })).toBe(true);
  expect(isPaidVisitChoice({ paymentMode: "later" })).toBe(false);
  expect(isPaidVisitChoice({ paymentMode: "  " })).toBe(false);
});
