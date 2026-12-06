import lightSymbol from "../assets/praxisrx-symbol-light.png?inline";
import darkSymbol from "../assets/praxisrx-symbol-dark.png?inline";

export function SystemBrand({ dark }: { dark: boolean }) {
  return (
    <span className="system-brand" dir="ltr">
      <span className="brand-symbol-frame" aria-hidden="true">
        <img
          className="brand-symbol"
          src={dark ? darkSymbol : lightSymbol}
          alt=""
          width={40}
          height={40}
          decoding="sync"
          draggable={false}
        />
      </span>
      <b className="brand-name" lang="en" dir="ltr">
        Praxis<span>RX</span>
      </b>
    </span>
  );
}
