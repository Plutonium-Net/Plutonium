import SoftAurora from "./backgrounds/soft-aurora/SoftAurora";
import { THEME } from "../data/theme";

export function Backdrop() {
  return (
    <div className="bg-aurora" aria-hidden="true">
      <SoftAurora
        speed={0.6}
        scale={1.5}
        brightness={0.7}
        saturation={1.6}
        color1={THEME.hex}
        color2={THEME.hex}
        bandHeight={0.5}
        bandSpread={0.75}
        enableMouseInteraction={false}
        mouseInfluence={0.25}
      />
    </div>
  );
}
