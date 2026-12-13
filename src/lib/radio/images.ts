// Station artwork for the radio page. Photos from Pexels (free to use, no attribution required),
// chosen per shelf so the picture matches the kind of music the station plays.
const GENRE_IMAGES: Record<string, string[]> = {
  rock: [
    'https://images.pexels.com/photos/10423281/pexels-photo-10423281.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/10680436/pexels-photo-10680436.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/1179581/pexels-photo-1179581.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/10767547/pexels-photo-10767547.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/13038203/pexels-photo-13038203.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11995853/pexels-photo-11995853.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
  ],
  country: [
    'https://images.pexels.com/photos/10637456/pexels-photo-10637456.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/12445117/pexels-photo-12445117.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11259782/pexels-photo-11259782.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11865671/pexels-photo-11865671.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11515563/pexels-photo-11515563.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
  ],
  lofi: [
    'https://images.pexels.com/photos/11118464/pexels-photo-11118464.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11565826/pexels-photo-11565826.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/1181569/pexels-photo-1181569.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/10502213/pexels-photo-10502213.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/10110708/pexels-photo-10110708.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/10885667/pexels-photo-10885667.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/12319942/pexels-photo-12319942.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/13523793/pexels-photo-13523793.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/14011467/pexels-photo-14011467.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/13812189/pexels-photo-13812189.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11135967/pexels-photo-11135967.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11398246/pexels-photo-11398246.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/12576576/pexels-photo-12576576.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/13977666/pexels-photo-13977666.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/14711537/pexels-photo-14711537.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/14544509/pexels-photo-14544509.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11340975/pexels-photo-11340975.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
  ],
  chill: [
    'https://images.pexels.com/photos/11795852/pexels-photo-11795852.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/10876041/pexels-photo-10876041.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11530561/pexels-photo-11530561.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/1037881/pexels-photo-1037881.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
  ],
  eclectic: [
    'https://images.pexels.com/photos/11256822/pexels-photo-11256822.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11388583/pexels-photo-11388583.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/11808109/pexels-photo-11808109.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/1181789/pexels-photo-1181789.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
    'https://images.pexels.com/photos/10561141/pexels-photo-10561141.jpeg?auto=compress&cs=tinysrgb&w=1000&h=320&fit=crop',
  ],
}

export function stationImage(genre: string, index: number): string | undefined {
  const pool = GENRE_IMAGES[genre]
  if (!pool || !pool.length) return undefined
  return pool[index % pool.length]
}
