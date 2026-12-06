import { useState } from "react";
import { Hospital } from "lucide-react";
import type { Row } from "../shared/api";
import type { Lang } from "../shared/i18n";

export function ClinicHeaderBrand({
  clinic,
  lang,
}: {
  clinic: Row;
  lang: Lang;
}) {
  const [failedLogo, setFailedLogo] = useState("");
  const name = String(
    clinic[lang === "ar" ? "nameAr" : "nameEn"] ||
      clinic[lang === "ar" ? "nameEn" : "nameAr"] ||
      (lang === "ar" ? "العيادة" : "Clinic"),
  );
  return (
    <span className="clinic-header-brand" dir={lang === "ar" ? "rtl" : "ltr"}>
      <span className="clinic-header-mark" aria-hidden="true">
        {clinic.logo && failedLogo !== clinic.logo ? (
          <img
            className="clinic-header-logo"
            src={clinic.logo}
            alt=""
            width={44}
            height={44}
            draggable={false}
            onError={() => setFailedLogo(clinic.logo)}
          />
        ) : (
          <Hospital size={26} />
        )}
      </span>
      <b className="clinic-header-name" lang={lang}>
        {name}
      </b>
    </span>
  );
}
