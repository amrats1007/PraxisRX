import type { Lang } from "./i18n";

export function SystemBrand({ lang, dark }: { lang: Lang; dark: boolean }) {
  return (
    <>
      <img
        className="brand-symbol"
        src={
          dark
            ? "/brand/praxisrx-symbol-dark.png"
            : "/brand/praxisrx-symbol-light.png"
        }
        alt=""
        aria-hidden="true"
        width={40}
        height={40}
        draggable={false}
      />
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
