import LineSidebar from '@/components/line-sidebar/LineSidebar'
import { useCloak } from '@/hooks/use-cloak'
import { useNet } from '@/hooks/use-net'
import { engineLabel, familyFor } from '@/lib/net/engines'
import { serversFor } from '@/lib/net/regions'
import './home-status.css'

/**
 * Glanceable connection panel for the left of the home screen: a read-only
 * LineSidebar with the region, ping, engine and cloak state. It only reads the
 * net and cloak stores, so nothing here can change a setting.
 */
export default function HomeStatus() {
  const net = useNet()
  const cloak = useCloak()
  const family = familyFor(net.engine)
  const region = family
    ? net.useCustom && family === 'wisp'
      ? 'Custom'
      : serversFor(family).find((server) => server.id === net.regions[family])?.label ?? 'Auto'
    : 'Remote'
  const ping = net.latency !== null ? `${Math.round(net.latency)}ms` : net.status === 'connecting' ? '…' : '--'
  const cloakLabel = cloak.global ? 'Global' : cloak.tab ? 'Tab' : 'Off'

  return (
    <div className="home-status" aria-label="Connection status">
      <LineSidebar
        items={[`Region · ${region}`, `Ping · ${ping}`, `Engine · ${engineLabel(net.engine)}`, `Cloak · ${cloakLabel}`]}
        accentColor="var(--plu-highlight)"
        textColor="var(--plu-muted)"
        markerColor="var(--plu-height-2)"
        showIndex={false}
        showMarker
        scaleTick
        proximityRadius={90}
        maxShift={12}
        markerLength={22}
        markerGap={8}
        tickScale={0.5}
        itemGap={23}
        fontSize={0.76}
        smoothing={90}
      />
    </div>
  )
}
