import type { Lang } from "./i18n";

export function SystemBrand({ lang, dark }: { lang: Lang; dark: boolean }) {
  return (
    <>
      <span className="brand-symbol-frame" aria-hidden="true">
        <img
          className="brand-symbol"
          src={
            dark
              ? "/brand/praxisrx-symbol-dark.png"
              : "/brand/praxisrx-symbol-light.png"
          }
          alt=""
          width={40}
          height={40}
          draggable={false}
        />
      </span>
      <b className="brand-name">
        {lang === "ar" ? (
          <>
            براكسيس <span>أر إكس</span>
          </>
        ) : (
          <>
            Praxis<span>RX</span>
          </>
        )}
      </b>
    </>
  );
}
