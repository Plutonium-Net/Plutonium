export type SpecialtyGame = {
  id: string
  name: string
  cover: string
  /* The client runs through McPage, which also syncs the account name and skin. */
  client?: boolean
  /* The game build. Empty until its link is added. */
  url?: string
}

export const SPECIALTY_GAMES: SpecialtyGame[] = [
  {
    id: 'mc',
    name: 'Plutonium Client',
    cover: '/specialty/mc.png',
    client: true,
  },
  {
    id: 'rounds',
    name: 'ROUNDS',
    cover: '/specialty/rounds.jpg',
    url: 'https://rounds.plutoniumnet.work',
  },
  {
    id: 'subnautica',
    name: 'Subnautica',
    cover: '/specialty/subnautica.jpg',
    url: 'https://subnautica.plutoniumnet.work',
  },
  {
    id: 'gd',
    name: 'Geometry Dash',
    cover: '/specialty/gd.webp',
    url: 'https://gd.plutoniumnet.work',
  },
  {
    id: 'msc2',
    name: 'Madalin Stunt Cars 2',
    cover: '/specialty/msc2.webp',
    url: 'https://msc2.plutoniumnet.work',
  },
  {
    id: 'sm3',
    name: 'Scrap Metal 3',
    cover: '/specialty/sm3.webp',
    url: 'https://sm3.plutoniumnet.work',
  },
  {
    id: 'blocks',
    name: 'Block Torture',
    cover: '/specialty/blocks.webp',
    url: 'https://blocks.plutoniumnet.work',
  },
]

// A link can still name a game that has left the list. That link shows the
// list, so the shell keeps its top bar. Only a game that is really here takes
// the whole viewport.
export function isSpecialtyGame(id: string) {
  return SPECIALTY_GAMES.some((game) => game.id === id)
}
