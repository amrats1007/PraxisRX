export type PaymentSubmethod = {
  id: string;
  nameAr: string;
  nameEn: string;
  enabled: boolean;
};
export type PaymentMethod = PaymentSubmethod & { children: PaymentSubmethod[] };
export type PaymentMethods = { methods: PaymentMethod[] };
export type VisitPaymentValue = {
  paymentMode?: string;
  transferType?: string;
  paymentLabelAr?: string;
  paymentLabelEn?: string;
};

export function defaultPaymentMethods(): PaymentMethods {
  return {
    methods: [
      {
        id: "cash",
        nameAr: "كاش",
        nameEn: "Cash",
        enabled: true,
        children: [],
      },
      {
        id: "transfer",
        nameAr: "تحويل",
        nameEn: "Transfer",
        enabled: true,
        children: [
          {
            id: "instapay",
            nameAr: "انستاباى",
            nameEn: "InstaPay",
            enabled: true,
          },
          {
            id: "wallet",
            nameAr: "محفظة الكترونية",
            nameEn: "Electronic wallet",
            enabled: true,
          },
        ],
      },
    ],
  };
}

export function paymentMethodName(value: PaymentSubmethod, lang: string) {
  return (
    value[lang === "ar" ? "nameAr" : "nameEn"] ||
    value.nameAr ||
    value.nameEn ||
    readablePaymentId(value.id)
  );
}

function readablePaymentId(value: string) {
  return value.replace(/[_-]+/g, " ").trim();
}

export function visitPaymentLabel(value: VisitPaymentValue, lang: string) {
  const ar = lang === "ar";
  const snapshot = value[ar ? "paymentLabelAr" : "paymentLabelEn"]?.trim();
  if (snapshot) return snapshot;
  if (!value.paymentMode || value.paymentMode === "later")
    return ar ? "غير مدفوع" : "Unpaid";
  if (value.paymentMode === "cash") return ar ? "كاش" : "Cash";
  if (value.paymentMode === "transfer") {
    if (value.transferType === "wallet")
      return ar ? "محفظة الكترونية" : "Electronic wallet";
    if (value.transferType === "instapay") return ar ? "انستاباى" : "InstaPay";
    if (!value.transferType) return ar ? "تحويل" : "Transfer";
  }
  return [
    readablePaymentId(value.paymentMode),
    value.transferType && readablePaymentId(value.transferType),
  ]
    .filter(Boolean)
    .join(" — ");
}

export function isPaidVisitChoice(value: VisitPaymentValue | string) {
  const mode = (
    typeof value === "string" ? value : value.paymentMode || ""
  ).trim();
  return !!mode && mode !== "later";
}

export function paymentMethodOptions(
  catalog: PaymentMethods,
  recorded?: VisitPaymentValue,
) {
  const choices = catalog.methods.filter(
    (method) => method.enabled && method.id !== "later",
  );
  const mode = recorded?.paymentMode;
  if (
    mode &&
    mode !== "later" &&
    !choices.some((method) => method.id === mode)
  ) {
    const saved = catalog.methods.find((method) => method.id === mode);
    choices.push({
      id: mode,
      children: saved?.children || [],
      nameAr:
        recorded.paymentLabelAr?.trim() ||
        saved?.nameAr ||
        visitPaymentLabel(recorded, "ar"),
      nameEn:
        recorded.paymentLabelEn?.trim() ||
        saved?.nameEn ||
        visitPaymentLabel(recorded, "en"),
      enabled: false,
    });
  }
  return choices;
}

export function paymentSubmethodOptions(
  catalog: PaymentMethods,
  mode: string,
  recorded?: VisitPaymentValue,
) {
  const method = catalog.methods.find((item) => item.id === mode);
  const choices = method?.enabled
    ? method.children.filter((child) => child.enabled)
    : [];
  const sub = recorded?.paymentMode === mode ? recorded.transferType : "";
  if (sub && !choices.some((child) => child.id === sub)) {
    const saved = method?.children.find((child) => child.id === sub);
    choices.push(
      saved
        ? { ...saved, enabled: !!method?.enabled && saved.enabled }
        : {
            id: sub,
            nameAr: visitPaymentLabel(recorded!, "ar"),
            nameEn: visitPaymentLabel(recorded!, "en"),
            enabled: false,
          },
    );
  }
  return choices;
}
