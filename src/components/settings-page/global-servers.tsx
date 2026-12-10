import { useState } from 'react'
import { useNet } from '@/hooks/use-net'
import { CG_REGIONS } from '@/lib/cgapi'
import { COMPAXY_SERVERS, WISP_REGIONS } from '@/lib/net/regions'
import { DEFAULT_SERVER_ID, RAPI_SERVERS } from '@/lib/radio/api'
import { getPref, setPref } from '@/lib/prefs'
import SettingsSelect, { type SelectOption } from '@/components/settings-page/select'

const RADIO_KEY = 'pluto:radio:server'
const CG_KEY = 'cgRegion'

/* The flags ship with the relay list. The other lists only carry an id, so the
   flag comes from the region part of that id. */
function flagFor(id: string) {
  if (id.startsWith('us-')) return '/img/flags/us.png'
  if (id === 'europe') return '/img/flags/eu.png'
  if (id === 'asia') return '/img/flags/sg.png'
  return '/img/flags/cf.png'
}

/* Same place names the relay lists use, so the rows read the same way. */
const PLACES: Record<string, string> = {
  europe: 'Frankfurt, Germany',
  asia: 'Singapore',
  'us-east-1': 'Virginia, USA',
  'us-east-2': 'Ohio, USA',
  'us-west': 'Oregon, USA',
}

function readRadioServer() {
  try {
    const saved = localStorage.getItem(RADIO_KEY)
    return RAPI_SERVERS.some((server) => server.id === saved) ? (saved as string) : DEFAULT_SERVER_ID
  } catch {
    return DEFAULT_SERVER_ID
  }
}

/* The server picks that the pages read: relays, cloud gaming and radio. */
export default function GlobalServers() {
  const { regions, setRegion } = useNet()
  const [radio, setRadio] = useState(readRadioServer)
  const [cg, setCg] = useState(() => {
    const saved = getPref<string>(CG_KEY)
    return CG_REGIONS.some((region) => region.id === saved) ? (saved as string) : CG_REGIONS[0].id
  })

  function pickRadio(id: string) {
    setRadio(id)
    try {
      localStorage.setItem(RADIO_KEY, id)
    } catch {
    }
  }

  function pickCg(id: string) {
    setCg(id)
    setPref(CG_KEY, id)
  }

  const wispOptions: SelectOption[] = WISP_REGIONS.map((server) => ({
    id: server.id,
    label: server.label,
    note: server.location,
    icon: server.flag,
  }))

  const compaxyOptions: SelectOption[] = COMPAXY_SERVERS.map((server) => ({
    id: server.id,
    label: server.label,
    note: server.location,
    icon: server.flag,
  }))

  const cgOptions: SelectOption[] = CG_REGIONS.map((region) => ({
    id: region.id,
    label: region.short,
    note: PLACES[region.id] ?? region.name,
    icon: flagFor(region.id),
  }))

  const radioOptions: SelectOption[] = RAPI_SERVERS.map((server) => ({
    id: server.id,
    label: server.label,
    note: PLACES[server.id] ?? server.base.replace('https://', ''),
    icon: flagFor(server.id),
  }))

  return (
    <div className="settings-page__account">
      <div className="settings-page__grid">
        <section className="settings-page__row">
          <h2 className="settings-page__row-title">wisp server</h2>
          <p className="settings-page__row-desc">the relay used by the wisp engines.</p>
          <SettingsSelect
            label="Wisp server"
            value={regions.wisp}
            options={wispOptions}
            onChange={(id) => void setRegion('wisp', id)}
          />
        </section>

        <section className="settings-page__row">
          <h2 className="settings-page__row-title">compaxy server</h2>
          <p className="settings-page__row-desc">the relay used by the compaxy engine.</p>
          <SettingsSelect
            label="Compaxy server"
            value={regions.compaxy}
            options={compaxyOptions}
            onChange={(id) => void setRegion('compaxy', id)}
          />
        </section>

        <section className="settings-page__row">
          <h2 className="settings-page__row-title">cloud gaming server</h2>
          <p className="settings-page__row-desc">the CGAPI region the cloud gaming page opens with.</p>
          <SettingsSelect label="Cloud gaming server" value={cg} options={cgOptions} onChange={pickCg} />
        </section>

        <section className="settings-page__row">
          <h2 className="settings-page__row-title">radio server</h2>
          <p className="settings-page__row-desc">the catalogue server the radio page opens with.</p>
          <SettingsSelect label="Radio server" value={radio} options={radioOptions} onChange={pickRadio} />
        </section>
      </div>
    </div>
  )
}
