import {
  growthMetrics,
  growthPercentiles,
  growthTables,
  percentileValue,
  type GrowthMetric,
  type GrowthReference,
  type GrowthTable,
} from "./growth-model";

export type GrowthCustomRow = {
  id: string;
  age: number;
  p3: number;
  p10: number;
  p50: number;
  p90: number;
  p97: number;
};

export type GrowthCustomTable = {
  id: string;
  metric: GrowthMetric;
  sex: "male" | "female";
  posture: "" | "standing" | "recumbent";
  rows: GrowthCustomRow[];
};

export type GrowthCustomReference = {
  id: string;
  nameAr: string;
  nameEn: string;
  source: string;
  edition: string;
  enabled: boolean;
  tables: GrowthCustomTable[];
};

export type GrowthStandards = {
  defaultReference: GrowthReference;
  defaultMetric: GrowthMetric;
  references: GrowthCustomReference[];
};

export function defaultGrowthStandards(): GrowthStandards {
  return { defaultReference: "who", defaultMetric: "weight", references: [] };
}

export function availableGrowthReferences(settings: GrowthStandards) {
  return [
    {
      id: "who",
      nameAr: "منظمة الصحة العالمية (WHO)",
      nameEn: "World Health Organization (WHO)",
      official: true,
    },
    {
      id: "cdc",
      nameAr: "مراكز مكافحة الأمراض والوقاية منها (CDC)",
      nameEn: "Centers for Disease Control and Prevention (CDC)",
      official: true,
    },
    ...settings.references
      .filter((reference) => reference.enabled)
      .map((reference) => ({
        id: reference.id,
        nameAr: reference.nameAr,
        nameEn: reference.nameEn,
        official: false,
      })),
  ];
}

export function customGrowthTables(
  reference: GrowthCustomReference,
  metric: GrowthMetric,
  sex: string,
): GrowthTable[] {
  return reference.tables
    .filter((table) => table.metric === metric && table.sex === sex)
    .map((table) => ({
      reference: reference.id,
      edition: reference.edition,
      metric,
      sex,
      min: table.rows[0]?.age ?? 0,
      max: table.rows.at(-1)?.age ?? 0,
      posture: table.posture,
      url: reference.source,
      sha256: "",
      format: "percentiles",
      data: table.rows.map((row) => [
        row.age,
        row.p3,
        row.p10,
        row.p50,
        row.p90,
        row.p97,
      ]),
    }));
}

export function cloneGrowthReference(
  reference: "who" | "cdc",
  nameAr?: string,
  nameEn?: string,
): GrowthCustomReference {
  const tables = (Object.keys(growthMetrics) as GrowthMetric[]).flatMap(
    (metric) =>
      ["male", "female"].flatMap((sex) => growthTables(reference, metric, sex)),
  );
  const centile = (row: number[], percentile: number) =>
    Number(percentileValue(row, percentile).toFixed(6));
  return {
    id: `custom-${crypto.randomUUID()}`,
    nameAr: nameAr ?? `نسخة من ${reference.toUpperCase()}`,
    nameEn: nameEn ?? `${reference.toUpperCase()} copy`,
    source:
      reference === "who"
        ? "https://www.who.int/tools/child-growth-standards\nhttps://www.who.int/tools/growth-reference-data-for-5to19-years"
        : "https://www.cdc.gov/growthcharts/",
    edition: [
      ...new Set(tables.flatMap((table) => table.edition.split(" / "))),
    ].join(" / "),
    enabled: true,
    tables: tables.map((table) => ({
      id: crypto.randomUUID(),
      metric: table.metric,
      sex: table.sex as "male" | "female",
      posture: table.posture as GrowthCustomTable["posture"],
      rows: table.data.map((row) => ({
        id: crypto.randomUUID(),
        age: row[0],
        p3: centile(row, 3),
        p10: centile(row, 10),
        p50: centile(row, 50),
        p90: centile(row, 90),
        p97: centile(row, 97),
      })),
    })),
  };
}

export function growthStandardsError(
  value: GrowthStandards,
  lang = "ar",
): string {
  const error = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const metricValid = (metric: unknown): metric is GrowthMetric =>
    typeof metric === "string" && Object.hasOwn(growthMetrics, metric);
  const textValid = (text: unknown, max: number): text is string =>
    typeof text === "string" && text.length <= max;
  const ids = new Set<string>();
  const idValid = (id: unknown): id is string => {
    if (!textValid(id, 80) || !id.trim() || ids.has(id)) return false;
    ids.add(id);
    return true;
  };
  if (!value || !metricValid(value.defaultMetric))
    return error(
      "اختر قياس النمو الافتراضي الصحيح.",
      "Choose a valid default growth metric.",
    );
  if (!Array.isArray(value.references) || value.references.length > 20)
    return error(
      "يمكن حفظ 20 مرجع نمو مخصصًا بحد أقصى.",
      "Save no more than 20 custom growth references.",
    );
  let totalRows = 0;
  for (const reference of value.references) {
    if (
      !reference ||
      !idValid(reference.id) ||
      !reference.id.startsWith("custom-") ||
      reference.id.length === 7
    )
      return error(
        "يجب أن يبدأ معرّف المرجع بـ custom- وأن يكون فريدًا ولا يتجاوز 80 حرفًا.",
        "Custom reference IDs must start with custom-, be unique and be at most 80 characters.",
      );
    if (
      !textValid(reference.nameAr, 120) ||
      !textValid(reference.nameEn, 120) ||
      !(reference.nameAr.trim() || reference.nameEn.trim())
    )
      return error(
        "أدخل اسمًا واحدًا على الأقل لكل مرجع، لا يتجاوز 120 حرفًا.",
        "Enter at least one name for each reference, with no name over 120 characters.",
      );
    if (
      !textValid(reference.source, 1000) ||
      !textValid(reference.edition, 120)
    )
      return error(
        "يجب ألا يتجاوز المصدر 1000 حرف والإصدار 120 حرفًا.",
        "Source must be at most 1000 characters and edition at most 120 characters.",
      );
    if (typeof reference.enabled !== "boolean")
      return error(
        "حدد حالة تفعيل مرجع النمو.",
        "Set whether the growth reference is enabled.",
      );
    if (
      !Array.isArray(reference.tables) ||
      reference.tables.length < 1 ||
      reference.tables.length > 32
    )
      return error(
        "يجب أن يحتوي كل مرجع على جدول واحد إلى 32 جدولًا.",
        "Each reference needs between 1 and 32 tables.",
      );
    const intervals = new Map<string, { min: number; max: number }[]>();
    for (const table of reference.tables) {
      if (!table || !idValid(table.id))
        return error(
          "يجب أن يكون معرّف كل جدول فريدًا وغير فارغ ولا يتجاوز 80 حرفًا.",
          "Table IDs must be unique, non-empty and at most 80 characters.",
        );
      if (!metricValid(table.metric) || !["male", "female"].includes(table.sex))
        return error(
          "اختر قياسًا وجنسًا صحيحين لكل جدول نمو.",
          "Choose a valid metric and sex for each growth table.",
        );
      if (
        table.metric === "height"
          ? !["standing", "recumbent"].includes(table.posture)
          : table.posture !== ""
      )
        return error(
          "حدد وضعية الوقوف أو الاستلقاء للطول فقط، واتركها فارغة للقياسات الأخرى.",
          "Height tables need standing or recumbent posture; other metrics must have blank posture.",
        );
      if (
        !Array.isArray(table.rows) ||
        table.rows.length < 2 ||
        table.rows.length > 1000
      )
        return error(
          "يجب أن يحتوي كل جدول على صفّين إلى 1000 صف.",
          "Each table needs between 2 and 1000 rows.",
        );
      totalRows += table.rows.length;
      if (totalRows > 10000)
        return error(
          "يجب ألا يتجاوز مجموع صفوف المراجع 10000 صف.",
          "All references together must have no more than 10000 rows.",
        );
      let previousAge = -Infinity;
      for (const row of table.rows) {
        if (!row || !idValid(row.id))
          return error(
            "يجب أن يكون معرّف كل صف فريدًا وغير فارغ ولا يتجاوز 80 حرفًا.",
            "Row IDs must be unique, non-empty and at most 80 characters.",
          );
        if (
          typeof row.age !== "number" ||
          !Number.isFinite(row.age) ||
          row.age < 0 ||
          row.age > 240 ||
          row.age <= previousAge
        )
          return error(
            "أدخل أعمارًا صريحة من صفر إلى 240 شهرًا بترتيب تصاعدي دون تكرار.",
            "Row ages must be explicit finite numbers from 0 to 240 months, strictly increasing without duplicates.",
          );
        previousAge = row.age;
        let previousCentile = 0;
        for (const percentile of growthPercentiles) {
          const centile = row[`p${percentile}` as keyof GrowthCustomRow];
          if (
            typeof centile !== "number" ||
            !Number.isFinite(centile) ||
            centile <= 0 ||
            centile < previousCentile
          )
            return error(
              "أدخل قيمًا مئينية موجبة ومحددة بترتيب P3 ≤ P10 ≤ P50 ≤ P90 ≤ P97.",
              "Row centiles must be finite positive numbers in the order P3 ≤ P10 ≤ P50 ≤ P90 ≤ P97.",
            );
          previousCentile = centile;
        }
      }
      const key = `${table.metric}/${table.sex}/${table.posture}`;
      const interval = { min: table.rows[0].age, max: table.rows.at(-1)!.age };
      const prior = intervals.get(key) ?? [];
      if (
        prior.some(
          (other) => interval.min < other.max && other.min < interval.max,
        )
      )
        return error(
          "لا يجوز تداخل أعمار جدولين لنفس القياس والجنس والوضعية، ويُسمح بنقطة نهاية مشتركة فقط.",
          "Tables for the same metric, sex and posture must not overlap; only a shared endpoint is allowed.",
        );
      prior.push(interval);
      intervals.set(key, prior);
    }
  }
  if (
    value.defaultReference !== "who" &&
    value.defaultReference !== "cdc" &&
    !value.references.some(
      (reference) =>
        reference.id === value.defaultReference && reference.enabled,
    )
  )
    return error(
      "اختر مرجعًا افتراضيًا رسميًا أو مرجعًا مخصصًا موجودًا وفعّالًا.",
      "The default reference must be official or an existing enabled custom reference.",
    );
  return "";
}
