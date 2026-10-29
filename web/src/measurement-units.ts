// Unit codes remain stored with observations; translation is presentation only.
export const measurementUnits = [
  ["kg", "كيلوجرام", "Kilogram"],
  ["g", "جرام", "Gram"],
  ["mg", "مليجرام", "Milligram"],
  ["mcg", "ميكروجرام", "Microgram"],
  ["lb", "رطل", "Pound"],
  ["oz", "أوقية", "Ounce"],
  ["m", "متر", "Meter"],
  ["cm", "سنتيمتر", "Centimeter"],
  ["mm", "ملليمتر", "Millimeter"],
  ["µm", "ميكرومتر", "Micrometer"],
  ["in", "بوصة", "Inch"],
  ["ft", "قدم", "Foot"],
  ["m²", "متر مربع", "Square meter"],
  ["kg/m²", "كيلوجرام/متر مربع", "Kilogram per square meter"],
  ["°C", "درجة مئوية", "Degree Celsius"],
  ["°F", "درجة فهرنهايت", "Degree Fahrenheit"],
  ["K", "كلفن", "Kelvin"],
  ["mmHg", "ملليمتر زئبق", "Millimeter of mercury"],
  ["kPa", "كيلوباسكال", "Kilopascal"],
  ["cmH₂O", "سنتيمتر ماء", "Centimeter of water"],
  ["bpm", "نبضة/دقيقة", "Beats per minute"],
  ["/min", "مرة/دقيقة", "Per minute"],
  ["Hz", "هرتز", "Hertz"],
  ["%", "بالمائة", "Percent"],
  ["L", "لتر", "Liter"],
  ["mL", "ملليلتر", "Milliliter"],
  ["µL", "ميكرولتر", "Microliter"],
  ["L/min", "لتر/دقيقة", "Liters per minute"],
  ["mL/min", "ملليلتر/دقيقة", "Milliliters per minute"],
  ["mg/dL", "مليجرام/ديسيلتر", "Milligrams per deciliter"],
  ["g/dL", "جرام/ديسيلتر", "Grams per deciliter"],
  ["mg/L", "مليجرام/لتر", "Milligrams per liter"],
  ["mmol/L", "ملليمول/لتر", "Millimoles per liter"],
  ["µmol/L", "ميكرومول/لتر", "Micromoles per liter"],
  ["IU", "وحدة دولية", "International unit"],
  ["U/L", "وحدة/لتر", "Units per liter"],
  ["s", "ثانية", "Second"],
  ["min", "دقيقة", "Minute"],
  ["h", "ساعة", "Hour"],
  ["d", "يوم", "Day"],
  ["cm/year", "سنتيمتر/سنة", "Centimeters per year"],
  ["g/day", "جرام/يوم", "Grams per day"],
  ["points", "نقطة", "Points"],
  ["count", "عدد", "Count"],
  ["unit", "وحدة", "Unit"],
] as const;

const aliases: Record<string, string> = {
  "kg/m2": "kg/m²",
  "kg/m^2": "kg/m²",
  m2: "m²",
  µg: "mcg",
  μg: "mcg",
  ug: "mcg",
  ml: "mL",
  ul: "µL",
  μL: "µL",
  l: "L",
  "ml/min": "mL/min",
  cmH2O: "cmH₂O",
  mmhg: "mmHg",
  "beats/min": "bpm",
  "breaths/min": "/min",
  "٪": "%",
  degC: "°C",
  degF: "°F",
  كجم: "kg",
  جم: "g",
  سم: "cm",
  مم: "mm",
};

function definition(unit: string | null | undefined) {
  const value = (unit || "").trim();
  return measurementUnits.find(
    ([code, arabic, english]) =>
      code === (aliases[value] || value) ||
      arabic === value ||
      english === value,
  );
}

export function measurementUnitLabel(
  unit: string | null | undefined,
  lang: string,
): string {
  const entry = definition(unit);
  return entry ? entry[lang === "ar" ? 1 : 0] : (unit || "").trim();
}

export function measurementUnitOptionLabel(unit: string, lang: string): string {
  const entry = definition(unit);
  return entry ? `${entry[lang === "ar" ? 1 : 2]} (${unit})` : unit;
}

export function measurementUnitOptions(current = "") {
  const values: string[] = measurementUnits.map(([code]) => code);
  return current && !values.includes(current) ? [current, ...values] : values;
}
