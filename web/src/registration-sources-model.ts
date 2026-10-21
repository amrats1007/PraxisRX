export type RegistrationSource = {
  id: string;
  nameAr: string;
  nameEn: string;
  enabled: boolean;
};
export type RegistrationSources = {
  sources: RegistrationSource[];
  defaultRegistration: string;
  defaultBooking: string;
};
export function defaultRegistrationSources(): RegistrationSources {
  return {
    sources: [
      {
        id: "walk-in",
        nameAr: "حضور بدون موعد",
        nameEn: "Walk-in",
        enabled: true,
      },
      { id: "phone", nameAr: "الهاتف", nameEn: "Phone", enabled: true },
      {
        id: "guardian",
        nameAr: "ولي الأمر",
        nameEn: "Guardian",
        enabled: true,
      },
      { id: "staff", nameAr: "الاستقبال", nameEn: "Reception", enabled: true },
      {
        id: "doctor-followup",
        nameAr: "إعادة الطبيب",
        nameEn: "Doctor follow-up",
        enabled: true,
      },
    ],
    defaultRegistration: "walk-in",
    defaultBooking: "staff",
  };
}
export function registrationSourceName(
  catalog: RegistrationSources,
  id: string,
  lang: string,
) {
  const source =
    catalog.sources.find((source) => source.id === id) ||
    defaultRegistrationSources().sources.find((source) => source.id === id);
  return (
    source?.[lang === "ar" ? "nameAr" : "nameEn"] ||
    source?.nameAr ||
    source?.nameEn ||
    id ||
    "—"
  );
}
export function registrationSourceOptions(
  catalog: RegistrationSources,
  current?: string,
) {
  const options = catalog.sources.filter(
    (source) => source.enabled || source.id === current,
  );
  if (current && !options.some((source) => source.id === current))
    options.push({
      id: current,
      nameAr: registrationSourceName(catalog, current, "ar"),
      nameEn: registrationSourceName(catalog, current, "en"),
      enabled: false,
    });
  return options;
}
