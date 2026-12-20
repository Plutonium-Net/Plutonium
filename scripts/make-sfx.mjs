// Builds the Plutonium game, chat and UI sound effects as WAV files. Every
// effect uses the same voice as the voice-call chimes: glassy bell plucks,
// warm pads and sub pulses from the E minor 9 palette over a stereo hall
// reverb. Run with:
//   node scripts/make-sfx.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const SAMPLE_RATE = 44100
const TAU = Math.PI * 2

// E minor 9 palette shared with the voice-call sounds.
const E2 = 82.41
const B2 = 123.47
const E3 = 164.81
const G3 = 196.0
const B3 = 246.94
const E4 = 329.63
const G4 = 392.0
const B4 = 493.88
const D5 = 587.33
const E5 = 659.25
const G5 = 783.99
const B5 = 987.77
const D6 = 1174.66
const E6 = 1318.51
const G6 = 1567.98
const B6 = 1975.53
const GS4 = 415.3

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

// Glassy bell-pluck. The octave below adds weight; echoes fill the room.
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

// Warm string/choir-like pad note, detuned wide across the stereo field.
function pad(track, start, duration, freq, gain, pan, phaseOffset) {
  const harmonics = [
    [1, 1],
    [2, 0.48],
    [3, 0.27],
    [4, 0.15],
    [5, 0.09],
    [6, 0.05],
  ]
  const swellIn = Math.min(0.07, duration * 0.25)
  const swellOut = Math.min(0.42, duration * 0.6)
  const render = (detune, atPan) => {
    addVoice(track, start, duration, (t) => {
      const env =
        Math.sin(Math.min(1, t / swellIn) * (Math.PI / 2)) *
        Math.sin(Math.min(1, (duration - t) / swellOut) * (Math.PI / 2))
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

// Low cinematic impact with a falling sub pitch and a warm body.
function impact(track, start, gain = 1, decay = 1) {
  addVoice(track, start, 1.3 * decay, (t) => {
    const freq = 41.2 * (1 + 0.55 * Math.exp((-t * 17) / decay))
    const env = attack(t, 0.014) * Math.exp((-t * 3.4) / decay)
    return Math.sin(TAU * freq * t) * env * 0.34 * gain
  }, 0)
  addVoice(track, start, 0.8 * decay, (t) => {
    const env = attack(t, 0.012) * Math.exp((-t * 6.2) / decay)
    return Math.sin(TAU * 82.41 * t) * env * 0.17 * gain
  }, 0)
  addVoice(track, start, 0.45 * decay, (t) => {
    const env = attack(t, 0.01) * Math.exp((-t * 12) / decay)
    return Math.sin(TAU * 164.81 * t) * env * 0.07 * gain
  }, 0)
}

// Short plastic clack: band-limited noise burst plus a damped body tone.
function clack(track, start, gain, pan, freq = 220, decay = 28, seed = 7) {
  const renderNoise = (seedOffset, atPan) => {
    const rnd = noise(seed + seedOffset)
    const hp = 1 - Math.exp((-TAU * 1600) / SAMPLE_RATE)
    const lp = 1 - Math.exp((-TAU * 5200) / SAMPLE_RATE)
    let low = 0
    let high = 0
    addVoice(track, start, 0.16, (t) => {
      const n = rnd()
      high += hp * (n - high)
      low += lp * (high - low)
      const env = attack(t, 0.002) * Math.exp(-t * decay)
      return (high - low) * env * gain * 1.7
    }, atPan)
  }
  renderNoise(1, pan - 0.25)
  renderNoise(7919, pan + 0.25)
  addVoice(track, start, 0.3, (t) => {
    const f = freq * (1 + 0.25 * Math.exp(-t * 45))
    const env = attack(t, 0.002) * Math.exp(-t * 22)
    return Math.sin(TAU * f * t) * env * gain * 0.85
  }, pan)
  addVoice(track, start, 0.14, (t) => {
    const env = attack(t, 0.002) * Math.exp(-t * 34)
    return Math.sin(TAU * freq * 2.02 * t) * env * gain * 0.26
  }, -pan * 0.4)
}

// Smooth pitch glide with a soft envelope, used for the falling disc.
function chirp(track, start, duration, fromFreq, toFreq, gain, pan) {
  addVoice(track, start, duration, (t) => {
    const phase = TAU * (fromFreq * t + ((toFreq - fromFreq) * t * t) / (2 * duration))
    const env = attack(t, 0.018) * release(t, duration, 0.08) * Math.exp(-t * 2.6)
    return Math.sin(phase) * env * gain
  }, pan)
}

// Deterministic noise so regenerating the sounds gives the same files.
function noise(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2147483648 - 1
  }
}

// Wide stereo noise blast: a bright crack that dies fast over a low rolling tail.
function blastNoise(track, start, duration, gain, cutoff, decay, seed) {
  const render = (seedOffset, pan) => {
    const rnd = noise(seed + seedOffset)
    const a = 1 - Math.exp((-TAU * cutoff) / SAMPLE_RATE)
    const b = 1 - Math.exp((-TAU * cutoff * 2.6) / SAMPLE_RATE)
    let low = 0
    let edge = 0
    addVoice(track, start, duration, (t) => {
      const n = rnd()
      low += a * (n - low)
      edge += b * (n - edge)
      const env = attack(t, 0.004) * Math.exp(-t * decay) * release(t, duration, 0.18)
      return (low * 5.4 + (edge - low) * 1.8) * env * gain
    }, pan)
  }
  render(1, -0.55)
  render(104729, 0.55)
}

// Stereo comb hall, same character as the voice-call sounds.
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

function finish(track, outPath, fadeSeconds, peakTarget = 0.85, overdrive = 1, wet = 0.46) {
  const [wetL, wetR] = hallReverb(track)
  const dryGain = 0.84
  const wetGain = wet
  const fadeFrames = Math.min(track.frames, Math.round(fadeSeconds * SAMPLE_RATE))
  for (let i = 0; i < track.frames; i += 1) {
    const fade = i > track.frames - fadeFrames ? Math.max(0, (track.frames - i) / fadeFrames) : 1
    track.left[i] = (track.left[i] * dryGain + wetL[i] * wetGain) * fade
    track.right[i] = (track.right[i] * dryGain + wetR[i] * wetGain) * fade
  }

  let peak = 0
  for (let i = 0; i < track.frames; i += 1) {
    peak = Math.max(peak, Math.abs(track.left[i]), Math.abs(track.right[i]))
  }
  const drive = peak > 0 ? (peakTarget / peak) * overdrive : 1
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
  console.log(`Wrote ${outPath} (${track.seconds.toFixed(2)}s, stereo)`)
}

const SOUNDS = {
  // ---- games ----
  select: {
    folder: 'games',
    seconds: 0.85,
    fade: 0.18,
    render(t) {
      bell(t, 0, E5, 0.22, 0.0, 0.42, 1.05, false)
      bell(t, 0.03, B5, 0.12, 0.22, 0.36, 1.0, false)
    },
  },
  move: {
    folder: 'games',
    seconds: 0.9,
    fade: 0.2,
    render(t) {
      bell(t, 0, E4, 0.24, -0.1, 0.5, 0.75, false)
      bell(t, 0.05, B4, 0.14, 0.18, 0.4, 0.8, false)
    },
  },
  capture: {
    folder: 'games',
    seconds: 1.25,
    fade: 0.24,
    render(t) {
      impact(t, 0, 0.55, 0.45)
      bell(t, 0, E4, 0.26, -0.15, 0.55, 0.95, true)
      bell(t, 0.06, B4, 0.22, 0.2, 0.5, 0.9, true)
      bell(t, 0.14, E5, 0.14, 0.0, 0.46, 0.85, false)
    },
  },
  castle: {
    folder: 'games',
    seconds: 1.25,
    fade: 0.24,
    render(t) {
      pad(t, 0, 0.55, E3, 0.07, 0.0, 0.4)
      bell(t, 0, B4, 0.24, -0.2, 0.55, 0.9, false)
      bell(t, 0.14, E5, 0.26, 0.2, 0.58, 0.95, true)
    },
  },
  check: {
    folder: 'games',
    seconds: 1.0,
    fade: 0.2,
    render(t) {
      bell(t, 0, B5, 0.24, -0.2, 0.42, 1.15, false)
      bell(t, 0.11, E6, 0.24, 0.2, 0.46, 1.05, true)
    },
  },
  promote: {
    folder: 'games',
    seconds: 1.7,
    fade: 0.3,
    render(t) {
      pad(t, 0, 1.05, E3, 0.075, 0.0, 0.3)
      pad(t, 0, 1.05, B3, 0.06, -0.15, 1.1)
      bell(t, 0, E5, 0.26, -0.1, 0.55, 1.0, true)
      bell(t, 0.09, G5, 0.24, 0.2, 0.55, 1.0, true)
      bell(t, 0.18, B5, 0.25, -0.2, 0.6, 1.05, true)
      bell(t, 0.28, E6, 0.26, 0.1, 0.7, 1.0, true)
      subPulse(t, 0, E2, 0.11, 0.7)
    },
  },
  win: {
    folder: 'games',
    seconds: 2.3,
    fade: 0.35,
    render(t) {
      for (const [freq, gain, pan, phase] of [
        [E3, 0.085, 0.0, 0.2],
        [B3, 0.07, -0.15, 1.2],
        [E4, 0.06, 0.15, 2.0],
        [GS4, 0.05, -0.2, 2.7],
      ]) {
        pad(t, 0, 1.25, freq, gain, pan, phase)
      }
      bell(t, 0.0, E5, 0.3, 0.0, 0.9, 1.15, true)
      bell(t, 0.1, B5, 0.25, -0.25, 0.85, 1.1, true)
      bell(t, 0.2, E6, 0.22, 0.25, 0.9, 1.0, true)
      bell(t, 0.34, B6, 0.06, 0.0, 0.95, 0.8, true)
      subPulse(t, 0, E2, 0.14, 0.8)
    },
  },
  draw: {
    folder: 'games',
    seconds: 1.6,
    fade: 0.32,
    render(t) {
      pad(t, 0, 1.0, E3, 0.07, 0.0, 0.4)
      pad(t, 0, 1.0, G3, 0.055, -0.15, 1.5)
      bell(t, 0.0, E5, 0.26, 0.0, 0.7, 0.7, true)
      bell(t, 0.16, B4, 0.23, -0.18, 0.7, 0.65, true)
      bell(t, 0.34, E4, 0.24, 0.18, 0.8, 0.6, true)
      subPulse(t, 0, E2, 0.1, 0.7)
    },
  },
  drop: {
    folder: 'games',
    seconds: 0.85,
    fade: 0.18,
    render(t) {
      bell(t, 0, E4, 0.22, 0.0, 0.38, 0.8, false)
      subPulse(t, 0.02, E2, 0.14, 0.45)
    },
  },
  hit: {
    folder: 'games',
    seconds: 1.25,
    fade: 0.25,
    render(t) {
      impact(t, 0, 0.7, 0.5)
      bell(t, 0, E4, 0.24, -0.15, 0.5, 0.95, false)
      bell(t, 0.05, B4, 0.2, 0.18, 0.5, 0.9, true)
      bell(t, 0.12, G5, 0.12, 0.0, 0.42, 0.85, false)
    },
  },
  miss: {
    folder: 'games',
    seconds: 0.95,
    fade: 0.2,
    render(t) {
      bell(t, 0, B4, 0.2, -0.15, 0.42, 0.7, false)
      bell(t, 0.09, G4, 0.18, 0.15, 0.46, 0.65, false)
    },
  },
  sink: {
    folder: 'games',
    seconds: 2.1,
    fade: 0.4,
    render(t) {
      impact(t, 0, 0.45, 0.65)
      for (const [freq, gain, pan, phase] of [
        [E3, 0.075, 0.0, 0.4],
        [G3, 0.06, -0.15, 1.5],
        [B3, 0.05, 0.15, 2.3],
      ]) {
        pad(t, 0, 1.25, freq, gain, pan, phase)
      }
      bell(t, 0.0, E4, 0.26, -0.15, 0.8, 0.65, true)
      bell(t, 0.16, B3, 0.24, 0.18, 0.9, 0.6, true)
      bell(t, 0.34, E3, 0.24, 0.0, 1.0, 0.55, true)
      subPulse(t, 0, E2, 0.12, 0.8)
    },
  },
  reveal: {
    folder: 'games',
    seconds: 0.85,
    fade: 0.18,
    render(t) {
      bell(t, 0, E5, 0.22, -0.1, 0.36, 0.95, false)
      bell(t, 0.03, B5, 0.12, 0.2, 0.34, 0.9, false)
    },
  },
  flag: {
    folder: 'games',
    seconds: 0.9,
    fade: 0.2,
    render(t) {
      bell(t, 0, B5, 0.22, -0.2, 0.32, 1.0, false)
      bell(t, 0.06, E6, 0.22, 0.2, 0.36, 1.0, false)
    },
  },
  boom: {
    folder: 'games',
    seconds: 2.3,
    fade: 0.45,
    render(t) {
      impact(t, 0, 1.1, 1.15)
      pad(t, 0, 1.2, E2, 0.09, 0.0, 0.2)
      pad(t, 0, 1.2, B2, 0.07, -0.15, 1.4)
      bell(t, 0, E3, 0.24, -0.1, 1.0, 0.5, true)
      bell(t, 0.05, B2, 0.2, 0.15, 1.1, 0.45, true)
      subPulse(t, 0, E2, 0.16, 0.9)
    },
  },
  enpassant: {
    folder: 'games',
    seconds: 3.2,
    fade: 0.55,
    peak: 0.99,
    overdrive: 2.6,
    render(t) {
      // Double cinematic impact and long sub drops: the loudest cue in the set.
      impact(t, 0, 1.6, 2.4)
      impact(t, 0.07, 1.1, 1.9)
      subPulse(t, 0, E2, 0.55, 1.7)
      subPulse(t, 0.12, E2, 0.4, 1.4)
      // Noise blast: bright crack over a long low rolling tail.
      blastNoise(t, 0, 0.6, 0.7, 3200, 15, 11)
      blastNoise(t, 0, 3.0, 2.1, 230, 0.95, 37)
      // Warm E minor 9 chord swells under the blast and decays with it.
      pad(t, 0, 2.3, E2, 0.42, 0.0, 0.2)
      pad(t, 0, 2.0, B2, 0.34, -0.22, 1.3)
      pad(t, 0, 1.7, E3, 0.3, 0.22, 2.1)
      pad(t, 0, 1.4, G3, 0.22, -0.12, 2.9)
      // Glassy bell crash: heavy low bells, then a bright cascade that rings out.
      bell(t, 0, E3, 0.5, -0.2, 1.6, 0.55, true)
      bell(t, 0.015, B3, 0.42, 0.22, 1.5, 0.55, true)
      bell(t, 0.04, E4, 0.38, 0.0, 1.4, 0.7, true)
      bell(t, 0.1, B4, 0.34, 0.25, 1.1, 0.95, true)
      bell(t, 0.17, E5, 0.3, -0.25, 1.0, 1.1, true)
      bell(t, 0.26, G5, 0.25, 0.18, 0.95, 1.1, true)
      bell(t, 0.38, B5, 0.22, -0.15, 0.95, 1.15, true)
      bell(t, 0.52, D6, 0.2, 0.2, 0.9, 1.1, true)
      bell(t, 0.68, E6, 0.18, 0.0, 0.95, 1.0, true)
    },
  },
  key: {
    folder: 'games',
    seconds: 0.5,
    fade: 0.12,
    render(t) {
      bell(t, 0, E5, 0.16, 0.0, 0.2, 0.85, false)
    },
  },

  // ---- chat ----
  send: {
    folder: 'chat',
    seconds: 0.95,
    fade: 0.2,
    render(t) {
      bell(t, 0, B4, 0.2, -0.18, 0.42, 0.9, false)
      bell(t, 0.09, E5, 0.24, 0.18, 0.48, 0.95, true)
    },
  },
  receive: {
    folder: 'chat',
    seconds: 1.15,
    fade: 0.24,
    render(t) {
      bell(t, 0, E5, 0.24, -0.15, 0.5, 0.95, true)
      bell(t, 0.11, B5, 0.24, 0.15, 0.54, 1.0, true)
      bell(t, 0.2, E6, 0.07, 0.0, 0.5, 0.8, false)
    },
  },
  notify: {
    folder: 'chat',
    seconds: 1.7,
    fade: 0.32,
    render(t) {
      pad(t, 0, 1.05, E3, 0.06, 0.0, 0.2)
      pad(t, 0, 1.05, B3, 0.05, 0.15, 1.2)
      bell(t, 0, E5, 0.24, 0.0, 0.55, 0.95, true)
      bell(t, 0.12, B5, 0.24, -0.2, 0.58, 1.0, true)
      bell(t, 0.24, E6, 0.24, 0.2, 0.65, 1.0, true)
      bell(t, 0.34, B6, 0.05, 0.0, 0.7, 0.8, true)
      subPulse(t, 0, E2, 0.08, 0.6)
    },
  },

  // ---- ui ----
  error: {
    folder: 'ui',
    seconds: 1.0,
    fade: 0.22,
    render(t) {
      bell(t, 0, D5, 0.24, -0.15, 0.46, 0.6, false)
      bell(t, 0.11, B4, 0.24, 0.15, 0.52, 0.55, true)
    },
  },
  chime: {
    folder: 'ui',
    seconds: 1.4,
    fade: 0.3,
    render(t) {
      bell(t, 0, B5, 0.24, -0.15, 0.65, 1.05, true)
      bell(t, 0.09, E6, 0.23, 0.15, 0.72, 1.0, true)
      bell(t, 0.18, B6, 0.05, 0.0, 0.75, 0.8, false)
    },
  },

  // ---- connect 4 ----
  c4select: {
    folder: 'connect4',
    seconds: 0.65,
    fade: 0.14,
    wet: 0.32,
    render(t) {
      bell(t, 0, E5, 0.2, -0.1, 0.34, 1.0, false)
      bell(t, 0.028, B5, 0.11, 0.2, 0.3, 0.95, false)
    },
  },
  c4drop: {
    folder: 'connect4',
    seconds: 1.05,
    fade: 0.18,
    wet: 0.3,
    render(t) {
      clack(t, 0, 0.28, 0.0, B4, 36, 13)
      chirp(t, 0.02, 0.42, G4, E3, 0.075, -0.08)
      bell(t, 0, E4, 0.18, 0.0, 0.36, 0.8, false)
      subPulse(t, 0.02, E2, 0.11, 0.45)
    },
  },
  c4land: {
    folder: 'connect4',
    seconds: 0.58,
    fade: 0.1,
    wet: 0.18,
    render(t) {
      clack(t, 0, 0.58, 0.0, B3, 25, 17)
      subPulse(t, 0, E2, 0.11, 0.34)
      bell(t, 0.01, E4, 0.07, 0.12, 0.22, 0.5, false)
    },
  },
  c4win: {
    folder: 'connect4',
    seconds: 2.8,
    fade: 0.4,
    render(t) {
      for (const [freq, gain, pan, phase] of [
        [E3, 0.085, 0.0, 0.2],
        [B3, 0.07, -0.15, 1.2],
        [E4, 0.06, 0.15, 2.0],
        [GS4, 0.05, -0.2, 2.7],
      ]) {
        pad(t, 0, 1.5, freq, gain, pan, phase)
      }
      // Four rising bells, one for each disc in the line.
      bell(t, 0.0, E5, 0.28, -0.1, 0.9, 1.1, true)
      bell(t, 0.11, G5, 0.25, 0.2, 0.88, 1.1, true)
      bell(t, 0.22, B5, 0.25, -0.22, 0.9, 1.1, true)
      bell(t, 0.35, E6, 0.24, 0.2, 0.98, 1.05, true)
      bell(t, 0.5, B6, 0.06, 0.0, 1.0, 0.85, true)
      subPulse(t, 0, E2, 0.13, 0.85)
    },
  },
  c4draw: {
    folder: 'connect4',
    seconds: 1.7,
    fade: 0.32,
    wet: 0.44,
    render(t) {
      pad(t, 0, 1.0, E3, 0.07, 0.0, 0.4)
      pad(t, 0, 1.0, G3, 0.055, -0.15, 1.5)
      pad(t, 0, 1.0, B3, 0.05, 0.15, 2.3)
      bell(t, 0.0, E5, 0.25, 0.0, 0.7, 0.7, true)
      bell(t, 0.16, B4, 0.23, -0.18, 0.72, 0.65, true)
      bell(t, 0.34, E4, 0.24, 0.18, 0.82, 0.6, true)
      bell(t, 0.52, B3, 0.2, 0.0, 0.9, 0.55, true)
      subPulse(t, 0, E2, 0.1, 0.7)
    },
  },
  c4spill: {
    folder: 'connect4',
    seconds: 2.1,
    fade: 0.32,
    wet: 0.36,
    render(t) {
      // Tokens drop inside the board and pour out at the bottom.
      const drops = 26
      for (let i = 0; i < drops; i += 1) {
        const k = i / (drops - 1)
        const at = 0.04 + k * 1.15 + (i % 3) * 0.012
        const gain = 0.2 - k * 0.11
        const pan = Math.sin(i * 2.3) * 0.55
        const freq = 190 + (i % 5) * 26
        clack(t, at, gain, pan, freq, 26 + (i % 4) * 4, 17 + i * 13)
      }
      // Low tumble of pieces rolling on the floor.
      blastNoise(t, 0.75, 0.9, 0.16, 520, 6, 91)
      subPulse(t, 0.08, E2, 0.1, 0.7)
      subPulse(t, 0.62, E2, 0.08, 0.55)
      bell(t, 0.3, E4, 0.1, -0.1, 0.6, 0.5, false)
    },
  },
  c4undo: {
    folder: 'connect4',
    seconds: 0.95,
    fade: 0.2,
    wet: 0.34,
    render(t) {
      bell(t, 0, B5, 0.22, 0.15, 0.36, 0.95, false)
      bell(t, 0.09, E5, 0.24, -0.15, 0.48, 0.9, true)
      subPulse(t, 0.06, E2, 0.06, 0.35)
    },
  },
  c4new: {
    folder: 'connect4',
    seconds: 1.5,
    fade: 0.3,
    wet: 0.42,
    render(t) {
      pad(t, 0, 0.9, E3, 0.07, 0.0, 0.3)
      pad(t, 0, 0.9, B3, 0.055, 0.15, 1.2)
      bell(t, 0.0, E5, 0.24, -0.12, 0.55, 1.0, true)
      bell(t, 0.1, B5, 0.23, 0.18, 0.56, 1.0, true)
      bell(t, 0.2, E6, 0.18, -0.1, 0.62, 0.9, true)
      subPulse(t, 0, E2, 0.1, 0.6)
    },
  },
  c4error: {
    folder: 'connect4',
    seconds: 0.95,
    fade: 0.2,
    wet: 0.3,
    render(t) {
      clack(t, 0, 0.2, 0.0, G3, 30, 31)
      bell(t, 0, D5, 0.22, -0.15, 0.46, 0.58, false)
      bell(t, 0.11, B4, 0.22, 0.15, 0.52, 0.52, true)
    },
  },
}

for (const [name, sound] of Object.entries(SOUNDS)) {
  const track = createTrack(sound.seconds)
  sound.render(track)
  const outPath = resolve(process.cwd(), 'public/audio', sound.folder, `${name}.wav`)
  finish(track, outPath, sound.fade, sound.peak, sound.overdrive, sound.wet)
}
