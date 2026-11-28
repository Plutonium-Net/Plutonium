let context: AudioContext | null = null
let analyser: AnalyserNode | null = null

type AudioContextCtor = typeof AudioContext

/*
 * Routes the detached radio element through Web Audio so the shell visualizer
 * can read real levels. RAPI sends permissive CORS headers, so the element is
 * created with crossOrigin="anonymous" and the data is readable.
 */
export function attachAnalyser(media: HTMLAudioElement) {
  if (analyser) {
    void context?.resume().catch(() => {})
    return analyser
  }

  const ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext
  if (!ctor) return null

  try {
    const next = new ctor()
    const source = next.createMediaElementSource(media)
    const node = next.createAnalyser()
    node.fftSize = 512
    node.smoothingTimeConstant = 0.82
    node.minDecibels = -80
    node.maxDecibels = -10
    source.connect(node)
    node.connect(next.destination)
    context = next
    analyser = node
  } catch (error) {
    console.warn('[radio] Audio analyser unavailable:', error)
    context = null
    analyser = null
    return null
  }

  void context.resume().catch(() => {})
  return analyser
}

export function getAnalyser() {
  return analyser
}
