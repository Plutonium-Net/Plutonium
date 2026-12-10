import SoftAurora from './SoftAurora'
import './soft-aurora-background.css'

export default function SoftAuroraBackground() {
  return (
    <div className="soft-aurora-background">
      <SoftAurora
        speed={0.6}
        scale={1.5}
        brightness={0.7}
        saturation={1.6}
        color1="#fafafa"
        color2="#fafafa"
        bandHeight={0.5}
        bandSpread={0.75}
        enableMouseInteraction={false}
        mouseInfluence={0.25}
      />
    </div>
  )
}
