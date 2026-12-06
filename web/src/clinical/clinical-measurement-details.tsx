import { Ruler, Scale, Stethoscope, Thermometer } from "lucide-react";
import type { Row } from "../shared/api";
import type { T } from "../shared/i18n";
import {
  formattedMeasurementResult,
  measurementLabel,
  measurementLinkedDetails,
} from "../measurements/intake-measurements";
import { MeasurementPostureIcon } from "../measurements/measurement-posture-icon";
import { useApp } from "../shared/ui";
import { emptyValueProps } from "../shared/empty-value";

export function clinicalMeasurement(
  key: string,
  value: Row,
  fields: Row[],
  lang: string,
  t: T,
) {
  const labels: Record<string, [string, string]> = {
    weight: ["الوزن", "Weight"],
    height: ["الطول", "Height"],
    temperature: ["الحرارة", "Temperature"],
  };
  const observation =
    typeof value === "object" && value !== null ? value : { value };
  const definition = {
    key,
    nameAr: labels[key]?.[0] || t(key),
    nameEn: labels[key]?.[1] || t(key),
    ...fields.find((field) => field.key === key),
    ...observation,
  };
  const linked = measurementLinkedDetails(definition, observation, lang);
  const valueText = formattedMeasurementResult(
    definition,
    observation.value,
    observation.unit,
    lang,
  );
  return {
    label: measurementLabel(definition, lang),
    detail: [valueText, ...linked].join(" · "),
    text: [
      valueText,
      ...measurementLinkedDetails(definition, observation, lang, false),
    ].join(" · "),
    title: `${measurementLabel(definition, lang)}: ${valueText}${linked.length ? ` · ${linked.join(" · ")}` : ""}`,
    posture: key === "height" ? observation.posture : undefined,
    Icon:
      key === "temperature"
        ? Thermometer
        : key === "height"
          ? Ruler
          : key === "weight"
            ? Scale
            : Stethoscope,
  };
}

export function ClinicalMeasurementDetails({
  entries,
  fields,
}: {
  entries: [string, Row][];
  fields: Row[];
}) {
  const { lang, t } = useApp();
  return (
    <dl className="clinical-measurement-details">
      {entries.map(([key, value]) => {
        const measurement = clinicalMeasurement(key, value, fields, lang, t);
        return (
          <div className="clinical-measurement-detail" key={key}>
            <dt>
              <measurement.Icon size={17} aria-hidden="true" />
              {measurement.label}
            </dt>
            <dd
              className="measurement-posture-value"
              {...emptyValueProps(measurement.detail, lang)}
            >
              <bdi dir="auto">{measurement.detail}</bdi>
              <MeasurementPostureIcon posture={measurement.posture} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
