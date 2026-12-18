// Builds the outgoing call sound the caller hears while waiting for an answer.
// Uses the same E minor 9 palette as the ringtone: soft plucked bells over a
// warm pad and hall reverb, as a calm seamless 4 second loop. Run with:
//   node scripts/make-vc-ringback.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const SAMPLE_RATE = 44100
const SECONDS = 4
const FRAMES = SAMPLE_RATE * SECONDS
const TAU = Math.PI * 2

const left = new Float32Array(FRAMES)
const right = new Float32Array(FRAMES)

function panGains(pan) {
  const angle = ((pan + 1) * Math.PI) / 4
  return [Math.cos(angle), Math.sin(angle)]
}

function writeSample(idx, value, pan) {
  const [gl, gr] = panGains(pan)
  const wrapped = ((idx % FRAMES) + FRAMES) % FRAMES
  left[wrapped] += value * gl
  right[wrapped] += value * gr
}

function addVoice(start, duration, sampleAt, pan) {
  const startFrame = Math.round(start * SAMPLE_RATE)
  const total = Math.round(duration * SAMPLE_RATE)
  for (let i = 0; i < total; i += 1) {
    const value = sampleAt(i / SAMPLE_RATE, duration)
    if (Number.isFinite(value)) writeSample(startFrame + i, value, pan)
  }
}

function attack(t, seconds) {
  return t < seconds ? t / seconds : 1
}

function release(t, duration, seconds) {
  return t > duration - seconds ? Math.max(0, (duration - t) / seconds) : 1
}

// Same glassy bell-pluck and soft echo as the ringtone.
function pluck(start, freq, gain, pan, duration = 1.05, echo = true) {
  const partials = [
    [1, 1, 1.0],
    [2.002, 0.42, 1.35],
    [3.005, 0.22, 1.75],
    [4.009, 0.11, 2.15],
    [5.013, 0.055, 2.6],
  ]
  const render = (at, level, atPan, len, baseFreq) => {
    addVoice(at, len, (t) => {
      let sum = 0
      for (const [ratio, amp, decayMul] of partials) {
        const decay = Math.exp(-t * (4.1 * decayMul))
        sum += Math.sin(TAU * baseFreq * ratio * t) * amp * decay
      }
      const env = attack(t, 0.009) * release(t, len, 0.08)
      return sum * env * level
    }, atPan)
    addVoice(at, len, (t) => {
      const env = attack(t, 0.014) * release(t, len, 0.08) * Math.exp(-t * 4.7)
      return Math.sin(TAU * baseFreq * 1.004 * t + 0.4) * env * level * 0.24
    }, -atPan * 0.9)
  }

  render(start, gain, pan, duration, freq)
  render(start, gain * 0.46, pan * 0.35, duration * 1.12, freq / 2)

  if (echo) {
    render(start + 0.1875, gain * 0.3, -pan * 0.8, duration * 0.78, freq)
    render(start + 0.375, gain * 0.16, pan * 0.65, duration * 0.58, freq)
    render(start + 0.5625, gain * 0.08, -pan * 0.45, duration * 0.42, freq)
  }
}

// Warm string/choir-like pad note, wide across the stereo field.
function padVoice(freq, gain, pan, phaseOffset) {
  const harmonics = [
    [1, 1],
    [2, 0.52],
    [3, 0.32],
    [4, 0.2],
    [5, 0.13],
    [6, 0.08],
    [7, 0.05],
    [8, 0.03],
  ]
  const render = (detune, atPan) => {
    addVoice(0, SECONDS, (t) => {
      const swellIn = Math.sin(Math.min(1, t / 0.55) * (Math.PI / 2))
      const swellOut = Math.sin(Math.min(1, (SECONDS - t) / 0.65) * (Math.PI / 2))
      const vib = 1 + Math.sin(TAU * 0.17 * t + phaseOffset) * 0.0016
      let sum = 0
      for (const [n, amp] of harmonics) {
        sum += Math.sin(TAU * freq * detune * vib * n * t + phaseOffset * n) * amp
      }
      return (sum / 2.35) * gain * swellIn * swellOut
    }, atPan)
  }
  render(0.9962, pan - 0.55)
  render(1.0038, pan + 0.55)
}

// Gentle repeating "I am calling" motif in E minor 9 (E, G, B, D, F#).
// Kept sparser and softer than the ringtone so it is calm, not alarming.
const melody = [
  [0.0, 659.25, 0.21, -0.15],
  [0.5, 493.88, 0.13, 0.2],
  [1.0, 587.33, 0.17, -0.2],
  [2.0, 659.25, 0.19, 0.15],
  [2.5, 493.88, 0.12, -0.2],
  [3.0, 739.99, 0.16, 0.2],
]
for (const [at, freq, gain, pan] of melody) pluck(at, freq, gain, pan, 1.15, true)

// One quiet high sparkle on each phrase.
for (const [at, freq, gain, pan] of [
  [0.0, 1318.51, 0.022, -0.35],
  [2.0, 1318.51, 0.022, 0.35],
]) {
  pluck(at, freq, gain, pan, 1.5, true)
}

// Soft low pad bed.
for (const [freq, gain, pan, phase] of [
  [82.41, 0.06, 0.0, 0.2],
  [123.47, 0.05, -0.15, 1.3],
  [164.81, 0.044, 0.15, 2.1],
  [196.0, 0.036, -0.25, 0.9],
  [246.94, 0.03, 0.25, 2.8],
  [329.63, 0.022, -0.35, 1.7],
]) {
  padVoice(freq, gain, pan, phase)
}

// Circular stereo comb hall, same character as the ringtone, softer tail.
function hallReverb(inputL, inputR) {
  const combL = [0.0297, 0.0371, 0.0411, 0.0437, 0.0673, 0.0791].map((s) => Math.round(s * SAMPLE_RATE))
  const combR = [0.0307, 0.0383, 0.0423, 0.0451, 0.0691, 0.0817].map((s) => Math.round(s * SAMPLE_RATE))
  const lengths = [...combL, ...combR]
  const buffers = lengths.map((len) => new Float32Array(len))
  const indices = lengths.map(() => 0)
  const dampState = new Float32Array(lengths.length)
  const feedback = 0.86
  const damp = 0.32
  const outL = new Float32Array(FRAMES)
  const outR = new Float32Array(FRAMES)
  const total = FRAMES * 2

  for (let i = 0; i < total; i += 1) {
    const src = i % FRAMES
    const xl = inputL[src]
    const xr = inputR[src]
    let sumL = 0
    let sumR = 0
    for (let k = 0; k < lengths.length; k += 1) {
      const buf = buffers[k]
      const idx = indices[k]
      const y = buf[idx]
      indices[k] = idx + 1 === buf.length ? 0 : idx + 1
      dampState[k] = y * (1 - damp) + dampState[k] * damp
      const input = k < combL.length ? xl : xr
      buf[idx] = input + dampState[k] * feedback
      if (k < combL.length) sumL += y
      else sumR += y
    }
    if (i >= FRAMES) {
      const at = i - FRAMES
      outL[at] = sumL / combL.length + (sumR / combR.length) * 0.28
      outR[at] = sumR / combR.length + (sumL / combL.length) * 0.28
    }
  }
  return [outL, outR]
}

const [wetL, wetR] = hallReverb(left, right)
const dryGain = 0.84
const wetGain = 0.52
for (let i = 0; i < FRAMES; i += 1) {
  left[i] = left[i] * dryGain + wetL[i] * wetGain
  right[i] = right[i] * dryGain + wetR[i] * wetGain
}

let peak = 0
for (let i = 0; i < FRAMES; i += 1) {
  peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
}
const drive = peak > 0 ? 0.72 / peak : 1

const data = Buffer.alloc(FRAMES * 4)
const smooth = (x) => Math.tanh(x * 1.06) / Math.tanh(1.06)
for (let i = 0; i < FRAMES; i += 1) {
  const l = Math.max(-1, Math.min(1, smooth(left[i] * drive)))
  const r = Math.max(-1, Math.min(1, smooth(right[i] * drive)))
  data.writeInt16LE(Math.round(l * 32767), i * 4)
  data.writeInt16LE(Math.round(r * 32767), i * 4 + 2)
}

const outPath = resolve(process.cwd(), 'public/audio/voice-call/ringback.wav')
mkdirSync(dirname(outPath), { recursive: true })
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
writeFileSync(outPath, Buffer.concat([header, data]))

let sumSq = 0
for (let i = 0; i < FRAMES; i += 1) {
  const l = data.readInt16LE(i * 4) / 32768
  const r = data.readInt16LE(i * 4 + 2) / 32768
  sumSq += l * l + r * r
}
const rms = Math.sqrt(sumSq / (FRAMES * 2))
console.log(
  `Wrote ${outPath} (${SECONDS.toFixed(2)}s, peak ${(Math.min(1, drive) * 0.72).toFixed(2)}, RMS ${(20 * Math.log10(rms)).toFixed(1)} dBFS)`,
)
