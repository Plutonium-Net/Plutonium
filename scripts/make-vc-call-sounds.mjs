// Builds the Plutonium voice-call chimes: a bright joined sound and a calm
// descending call-ended sound. Run with:
//   node scripts/make-vc-call-sounds.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const SAMPLE_RATE = 44100
const TAU = Math.PI * 2

function createTrack(seconds) {
  const frames = Math.round(seconds * SAMPLE_RATE)
  return {
    seconds,
    frames,
    left: new Float32Array(frames),
    right: new Float32Array(frames),
  }
}

function writeSample(track, index, value, pan) {
  if (index < 0 || index >= track.frames || !Number.isFinite(value)) return
  const angle = ((pan + 1) * Math.PI) / 4
  track.left[index] += value * Math.cos(angle)
  track.right[index] += value * Math.sin(angle)
}

function addVoice(track, start, duration, sampleAt, pan) {
  const startFrame = Math.round(start * SAMPLE_RATE)
  const total = Math.round(duration * SAMPLE_RATE)
  for (let i = 0; i < total; i += 1) {
    writeSample(track, startFrame + i, sampleAt(i / SAMPLE_RATE, duration), pan)
  }
}

function attack(t, seconds) {
  return t < seconds ? t / seconds : 1
}

function release(t, duration, seconds) {
  return t > duration - seconds ? Math.max(0, (duration - t) / seconds) : 1
}

function bell(track, start, freq, gain, pan, duration = 0.85, brightness = 1, echo = true) {
  const partials = [
    [1, 1, 1.0],
    [2.002, 0.34 * brightness, 1.4],
    [3.005, 0.15 * brightness, 1.85],
    [4.009, 0.065 * brightness, 2.3],
  ]
  const render = (at, level, atPan, len) => {
    addVoice(track, at, len, (t) => {
      let sum = 0
      for (const [ratio, amp, decayMul] of partials) {
        sum += Math.sin(TAU * freq * ratio * t) * amp * Math.exp(-t * (4.8 * decayMul))
      }
      return sum * attack(t, 0.007) * release(t, len, 0.06) * level
    }, atPan)
    addVoice(track, at, len, (t) => {
      return (
        Math.sin(TAU * freq * 1.004 * t + 0.4) *
        attack(t, 0.01) *
        release(t, len, 0.06) *
        Math.exp(-t * 5.2) *
        level *
        0.2
      )
    }, -atPan * 0.9)
  }

  render(start, gain, pan, duration)
  // Quiet lower octave gives the chime body.
  render(start, gain * 0.28, pan * 0.35, duration * 1.05)
  if (echo) {
    render(start + 0.14, gain * 0.22, -pan * 0.8, duration * 0.68)
    render(start + 0.28, gain * 0.1, pan * 0.6, duration * 0.48)
  }
}

function pad(track, start, duration, freq, gain, pan, phaseOffset) {
  const harmonics = [
    [1, 1],
    [2, 0.48],
    [3, 0.27],
    [4, 0.15],
    [5, 0.09],
    [6, 0.05],
  ]
  const render = (detune, atPan) => {
    addVoice(track, start, duration, (t) => {
      const env =
        Math.sin(Math.min(1, t / 0.07) * (Math.PI / 2)) *
        Math.sin(Math.min(1, (duration - t) / 0.42) * (Math.PI / 2))
      let sum = 0
      for (const [n, amp] of harmonics) {
        sum += Math.sin(TAU * freq * detune * n * t + phaseOffset * n) * amp
      }
      return (sum / 2.1) * gain * env
    }, atPan)
  }
  render(0.9965, pan - 0.5)
  render(1.0035, pan + 0.5)
}

function subPulse(track, start, freq, gain, duration = 0.8) {
  addVoice(track, start, duration, (t) => {
    const env = attack(t, 0.012) * Math.exp(-t * 5.2) * release(t, duration, 0.08)
    return Math.sin(TAU * freq * t) * env * gain
  }, 0)
  addVoice(track, start, duration * 0.7, (t) => {
    const env = attack(t, 0.01) * Math.exp(-t * 8) * release(t, duration * 0.7, 0.06)
    return Math.sin(TAU * freq * 2 * t) * env * gain * 0.4
  }, 0)
}

function hallReverb(track) {
  const combL = [0.0297, 0.0371, 0.0411, 0.0437, 0.0673, 0.0791].map((s) => Math.round(s * SAMPLE_RATE))
  const combR = [0.0307, 0.0383, 0.0423, 0.0451, 0.0691, 0.0817].map((s) => Math.round(s * SAMPLE_RATE))
  const lengths = [...combL, ...combR]
  const buffers = lengths.map((len) => new Float32Array(len))
  const indices = lengths.map(() => 0)
  const dampState = new Float32Array(lengths.length)
  const feedback = 0.84
  const damp = 0.34
  const outL = new Float32Array(track.frames)
  const outR = new Float32Array(track.frames)

  for (let i = 0; i < track.frames; i += 1) {
    const xl = track.left[i]
    const xr = track.right[i]
    let sumL = 0
    let sumR = 0
    for (let k = 0; k < lengths.length; k += 1) {
      const buf = buffers[k]
      const idx = indices[k]
      const y = buf[idx]
      indices[k] = idx + 1 === buf.length ? 0 : idx + 1
      dampState[k] = y * (1 - damp) + dampState[k] * damp
      buf[idx] = (k < combL.length ? xl : xr) + dampState[k] * feedback
      if (k < combL.length) sumL += y
      else sumR += y
    }
    outL[i] = sumL / combL.length + (sumR / combR.length) * 0.28
    outR[i] = sumR / combR.length + (sumL / combL.length) * 0.28
  }
  return [outL, outR]
}

function finish(track, outPath) {
  const [wetL, wetR] = hallReverb(track)
  const dryGain = 0.84
  const wetGain = 0.46
  const fadeFrames = Math.round(0.22 * SAMPLE_RATE)
  for (let i = 0; i < track.frames; i += 1) {
    const fade = i > track.frames - fadeFrames ? Math.max(0, (track.frames - i) / fadeFrames) : 1
    track.left[i] = (track.left[i] * dryGain + wetL[i] * wetGain) * fade
    track.right[i] = (track.right[i] * dryGain + wetR[i] * wetGain) * fade
  }

  let peak = 0
  for (let i = 0; i < track.frames; i += 1) {
    peak = Math.max(peak, Math.abs(track.left[i]), Math.abs(track.right[i]))
  }
  const drive = peak > 0 ? 0.9 / peak : 1
  const smooth = (x) => Math.tanh(x * 1.06) / Math.tanh(1.06)

  const data = Buffer.alloc(track.frames * 4)
  for (let i = 0; i < track.frames; i += 1) {
    const l = Math.max(-1, Math.min(1, smooth(track.left[i] * drive)))
    const r = Math.max(-1, Math.min(1, smooth(track.right[i] * drive)))
    data.writeInt16LE(Math.round(l * 32767), i * 4)
    data.writeInt16LE(Math.round(r * 32767), i * 4 + 2)
  }

  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(2, 22)
  header.writeUInt32LE(SAMPLE_RATE, 24)
  header.writeUInt32LE(SAMPLE_RATE * 4, 28)
  header.writeUInt16LE(4, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, Buffer.concat([header, data]))

  let sumSq = 0
  for (let i = 0; i < track.frames; i += 1) {
    const l = data.readInt16LE(i * 4) / 32768
    const r = data.readInt16LE(i * 4 + 2) / 32768
    sumSq += l * l + r * r
  }
  const rms = Math.sqrt(sumSq / (track.frames * 2))
  console.log(
    `Wrote ${outPath} (${track.seconds.toFixed(2)}s, peak ${(Math.min(1, drive) * 0.9).toFixed(2)}, RMS ${(20 * Math.log10(rms)).toFixed(1)} dBFS)`,
  )
}

// Joined: rising open-fifth bells over a bright E major pad.
{
  const track = createTrack(1.8)
  bell(track, 0.0, 659.25, 0.3, 0.0, 0.85, 1.15)
  bell(track, 0.1, 987.77, 0.25, -0.25, 0.8, 1.1)
  bell(track, 0.2, 1318.51, 0.22, 0.25, 0.9, 1.0)
  bell(track, 0.32, 1975.53, 0.06, 0.0, 0.95, 0.8)

  for (const [freq, gain, pan, phase] of [
    [164.81, 0.085, 0.0, 0.2],
    [246.94, 0.07, -0.15, 1.2],
    [329.63, 0.06, 0.15, 2.0],
    [415.3, 0.05, -0.2, 2.7],
  ]) {
    pad(track, 0.0, 1.05, freq, gain, pan, phase)
  }
  subPulse(track, 0.0, 82.41, 0.14, 0.75)
  finish(track, resolve(process.cwd(), 'public/audio/voice-call/joined.wav'))
}

// Ended/hangup: calm descending E minor bells over a soft minor pad.
{
  const track = createTrack(1.7)
  bell(track, 0.0, 659.25, 0.26, 0.0, 0.8, 0.65)
  bell(track, 0.14, 493.88, 0.23, -0.2, 0.85, 0.6)
  bell(track, 0.3, 329.63, 0.24, 0.2, 1.0, 0.55)

  for (const [freq, gain, pan, phase] of [
    [164.81, 0.08, 0.0, 0.4],
    [196.0, 0.06, -0.15, 1.5],
    [246.94, 0.06, 0.15, 2.3],
    [329.63, 0.045, -0.2, 0.9],
  ]) {
    pad(track, 0.0, 0.95, freq, gain, pan, phase)
  }
  subPulse(track, 0.0, 82.41, 0.12, 0.65)
  finish(track, resolve(process.cwd(), 'public/audio/voice-call/ended.wav'))
}
