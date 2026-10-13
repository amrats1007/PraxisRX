export function SystemBrand({ dark }: { dark: boolean }) {
  return (
    <span className="system-brand" dir="ltr">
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
      <b className="brand-name" lang="en" dir="ltr">
        Praxis<span>RX</span>
      </b>
    </span>
  );
}
