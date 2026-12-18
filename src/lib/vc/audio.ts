/**
 * WebSocket call audio. The microphone is captured with Web Audio, downsampled
 * to 16 kHz mono PCM, and sent as 20 ms frames. Incoming frames are played with
 * scheduled AudioBufferSourceNodes. No WebRTC connection is used.
 */

export const VOICE_SAMPLE_RATE = 16000
export const VOICE_FRAME_SAMPLES = 320
export const VOICE_FRAME_BYTES = VOICE_FRAME_SAMPLES * 2

export type VoiceAudioEngine = {
  play: (frame: ArrayBuffer) => void
  stop: () => void
}

const CAPTURE_WORKLET = `
class PluVoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.pending = new Float32Array(0);
    this.pos = 0;
    this.out = new Int16Array(320);
    this.outLen = 0;
  }

  process(inputs) {
    const input = inputs[0];
    const channel = input && input[0];
    if (!channel || !channel.length) return true;

    const merged = new Float32Array(this.pending.length + channel.length);
    merged.set(this.pending);
    merged.set(channel, this.pending.length);
    this.pending = merged;

    while (this.pos + 1 < this.pending.length) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      const sample = this.pending[i] * (1 - frac) + this.pending[i + 1] * frac;
      const clamped = sample > 1 ? 1 : sample < -1 ? -1 : sample;
      this.out[this.outLen++] = clamped < 0 ? clamped * 32768 : clamped * 32767;
      if (this.outLen === this.out.length) {
        const frame = this.out.buffer;
        this.port.postMessage(frame, [frame]);
        this.out = new Int16Array(320);
        this.outLen = 0;
      }
      this.pos += this.ratio;
    }

    const drop = Math.floor(this.pos);
    if (drop > 0) {
      this.pending = this.pending.slice(drop);
      this.pos -= drop;
    }
    return true;
  }
}

registerProcessor('plu-voice-capture', PluVoiceCapture);
`

function stopNode(node: AudioNode | null) {
  if (!node) return
  try {
    node.disconnect()
  } catch {
    // Already disconnected.
  }
}

export async function createVoiceAudio(
  stream: MediaStream,
  onFrame: (frame: ArrayBuffer) => void,
): Promise<VoiceAudioEngine> {
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtor) throw new Error('This browser cannot play call audio.')

  const ctx = new AudioCtor()
  let stopped = false
  let source: MediaStreamAudioSourceNode | null = null
  let capture: AudioWorkletNode | null = null
  let silentGain: GainNode | null = null
  let outputGain: GainNode | null = null
  let nextPlayAt = 0

  try {
    if (!ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') {
      throw new Error('This browser cannot send call audio.')
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }

    const blob = new Blob([CAPTURE_WORKLET], { type: 'application/javascript' })
    const url = URL.createObjectURL(blob)
    try {
      await ctx.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    if (stopped) throw new Error('Call ended.')

    source = ctx.createMediaStreamSource(stream)
    capture = new AudioWorkletNode(ctx, 'plu-voice-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
    })
    capture.port.onmessage = (event: MessageEvent) => {
      if (stopped) return
      const frame = event.data
      if (frame instanceof ArrayBuffer && frame.byteLength > 0) onFrame(frame)
    }

    silentGain = ctx.createGain()
    silentGain.gain.value = 0
    source.connect(capture)
    capture.connect(silentGain)
    silentGain.connect(ctx.destination)

    outputGain = ctx.createGain()
    outputGain.gain.value = 1
    outputGain.connect(ctx.destination)
  } catch (error) {
    stopped = true
    if (capture) capture.port.onmessage = null
    stopNode(capture)
    stopNode(source)
    stopNode(silentGain)
    stopNode(outputGain)
    void ctx.close().catch(() => {})
    if (error instanceof Error && error.message === 'Call ended.') throw error
    throw new Error('Could not start call audio.')
  }

  return {
    play(frame: ArrayBuffer) {
      if (stopped || ctx.state === 'closed') return
      if (!(frame instanceof ArrayBuffer) || frame.byteLength < 2) return
      const count = Math.min(Math.floor(frame.byteLength / 2), VOICE_FRAME_SAMPLES * 4)
      if (!count) return

      const pcm = new Int16Array(frame, 0, count)
      const buffer = ctx.createBuffer(1, count, VOICE_SAMPLE_RATE)
      const channel = buffer.getChannelData(0)
      for (let i = 0; i < count; i += 1) {
        channel[i] = pcm[i] / 32768
      }

      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.connect(outputGain!)
      const now = ctx.currentTime
      if (nextPlayAt < now + 0.06 || nextPlayAt > now + 0.6) nextPlayAt = now + 0.06
      try {
        node.start(nextPlayAt)
      } catch {
        return
      }
      nextPlayAt += buffer.duration
      node.onended = () => stopNode(node)
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    },

    stop() {
      if (stopped) return
      stopped = true
      if (capture) capture.port.onmessage = null
      stopNode(capture)
      stopNode(source)
      stopNode(silentGain)
      stopNode(outputGain)
      void ctx.close().catch(() => {})
    },
  }
}
