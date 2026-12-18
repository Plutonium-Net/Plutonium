export type PlayableMeta = {
  id: string
  name: string
  description: string
  category: string
  players: string
}

export const PLAYABLES_META: PlayableMeta[] = [
  {
    id: 'chess',
    name: 'Chess',
    description: 'The full game: castling, en passant, promotion and checkmate.',
    category: 'Board',
    players: '2 players',
  },
  {
    id: 'connect4',
    name: 'Connect 4',
    description: 'Drop discs and line up four before the other colour does.',
    category: 'Classic',
    players: '2 players',
  },
  {
    id: 'battleship',
    name: 'Battleship',
    description: 'Hide your fleet, then call shots until one navy is gone.',
    category: 'Classic',
    players: '2 players',
  },
  {
    id: 'checkers',
    name: 'Checkers',
    description: 'Forced captures, chain jumps and kings on the far rank.',
    category: 'Board',
    players: '2 players',
  },
  {
    id: 'minesweeper',
    name: 'Minesweeper',
    description: 'Ten mines, flood reveals and flags. The first click is safe.',
    category: 'Puzzle',
    players: 'Solo',
  },
  {
    id: 'wordle',
    name: 'Wordle',
    description: 'Six tries at a five-letter word, with colour-coded clues.',
    category: 'Word',
    players: 'Solo',
  },
]
