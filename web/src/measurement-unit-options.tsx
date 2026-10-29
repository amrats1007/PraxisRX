import {
  measurementUnitOptionLabel,
  measurementUnitOptions,
} from "./measurement-units";

export function MeasurementUnitOptions({
  current = "",
  lang,
}: {
  current?: string;
  lang: string;
}) {
  return (
    <>
      <option value="">{lang === "ar" ? "بدون وحدة" : "No unit"}</option>
      {measurementUnitOptions(current).map((unit) => (
        <option key={unit} value={unit}>
          {measurementUnitOptionLabel(unit, lang)}
        </option>
      ))}
    </>
  );
}
