/**
 * Stelena client tools.
 *
 * The AI writes a tool command on its own line (/time, /calc, /weather,
 * /random, /remember, /rename). The app runs the tool in the browser, sends
 * the result back to the AI and lets the AI finish its reply. Only the weather
 * lookup uses the network.
 */

import { describeCode, loadWeather } from '@/lib/weather'

export type AiTool = 'time' | 'calc' | 'weather' | 'random' | 'remember' | 'rename'

const COMMAND_LINE =
  /(^|\n)[ \t]*(?:>[ \t]*)?(?:[-*][ \t]+)?(?:\*\*|__|`)?[ \t]*\/(time|calc|weather|random|remember|rename)(?:[ \t]+([^\n]*?))?[ \t]*(?:\*\*|__|`)?[ \t]*(?=\r?\n|$)/i
const COMMAND_LINES =
  /(^|\n)[ \t]*(?:>[ \t]*)?(?:[-*][ \t]+)?(?:\*\*|__|`)?[ \t]*\/(?:time|calc|weather|random|remember|rename)(?:[ \t]+[^\n]*?)?[ \t]*(?:\*\*|__|`)?[ \t]*(?=\r?\n|$)/gi

/** Text with every tool command line removed. */
export function stripToolCommands(raw: string): string {
  return raw
    .replace(COMMAND_LINES, (_match, lead: string) => lead)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function parseToolCommand(raw: string): { tool: AiTool; arg: string; text: string } | null {
  const match = COMMAND_LINE.exec(raw)
  if (!match) return null
  return {
    tool: match[2].toLowerCase() as AiTool,
    arg: (match[3] || '').trim(),
    text: stripToolCommands(raw),
  }
}

export function timeToolResult(): string {
  const now = new Date()
  const date = now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  const time = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return `${time} on ${date}${zone ? ` (${zone})` : ''}`
}

/* --------------------------------------------------------------- calculator */

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'op'; value: string }
  | { kind: 'punc'; value: string }
  | { kind: 'name'; value: string }

const FUNCTIONS: Record<string, (value: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  log10: Math.log10,
  ln: Math.log,
  exp: Math.exp,
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const char = source[i]
    if (/\s/.test(char)) {
      i += 1
      continue
    }
    if (/[0-9.]/.test(char)) {
      let j = i
      while (j < source.length && /[0-9.]/.test(source[j])) j += 1
      const text = source.slice(i, j)
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) throw new Error('The expression has an invalid number.')
      tokens.push({ kind: 'num', value: Number(text) })
      i = j
      continue
    }
    if (/[a-z]/i.test(char)) {
      let j = i
      while (j < source.length && /[a-z0-9]/i.test(source[j])) j += 1
      tokens.push({ kind: 'name', value: source.slice(i, j).toLowerCase() })
      i = j
      continue
    }
    if ('+-*/^'.includes(char)) {
      tokens.push({ kind: 'op', value: char })
      i += 1
      continue
    }
    if (char === '×' || char === '·') {
      tokens.push({ kind: 'op', value: '*' })
      i += 1
      continue
    }
    if (char === '÷') {
      tokens.push({ kind: 'op', value: '/' })
      i += 1
      continue
    }
    if (char === '−') {
      tokens.push({ kind: 'op', value: '-' })
      i += 1
      continue
    }
    if (char === '(' || char === ')') {
      tokens.push({ kind: 'punc', value: char })
      i += 1
      continue
    }
    throw new Error(`The expression has an unsupported character "${char}".`)
  }
  if (tokens.length > 120) throw new Error('The expression is too long.')
  return tokens
}

export function calculate(input: string): string {
  const source = input.trim()
  if (!source) throw new Error('Add a math expression. Example: /calc 12 * 8')
  if (source.length > 240) throw new Error('The expression is too long.')
  const tokens = tokenize(source)
  if (!tokens.length) throw new Error('Add a math expression. Example: /calc 12 * 8')

  let pos = 0
  const peek = () => tokens[pos]
  const take = () => tokens[pos++]
  const isOp = (value: string) => peek()?.kind === 'op' && peek()?.value === value
  const isPunc = (value: string) => peek()?.kind === 'punc' && peek()?.value === value

  function parseExpression(depth: number): number {
    if (depth > 40) throw new Error('That expression is too complex.')
    let value = parseTerm(depth)
    while (isOp('+') || isOp('-')) {
      const op = take().value
      const right = parseTerm(depth)
      value = op === '+' ? value + right : value - right
    }
    return value
  }

  function parseTerm(depth: number): number {
    let value = parsePower(depth)
    while (isOp('*') || isOp('/')) {
      const op = take().value
      const right = parsePower(depth)
      if (op === '/' && right === 0) throw new Error('Division by zero.')
      value = op === '*' ? value * right : value / right
    }
    return value
  }

  function parsePower(depth: number): number {
    const base = parseUnary(depth)
    if (isOp('^')) {
      take()
      const exponent = parsePower(depth + 1)
      const out = Math.pow(base, exponent)
      if (!Number.isFinite(out)) throw new Error('That power is too large.')
      return out
    }
    return base
  }

  function parseUnary(depth: number): number {
    if (isOp('-')) {
      take()
      return -parseUnary(depth)
    }
    if (isOp('+')) {
      take()
      return parseUnary(depth)
    }
    return parsePrimary(depth)
  }

  function parsePrimary(depth: number): number {
    const token = peek()
    if (!token) throw new Error('The expression is not complete.')
    if (token.kind === 'num') {
      take()
      return token.value
    }
    if (token.kind === 'punc' && token.value === '(') {
      take()
      const value = parseExpression(depth + 1)
      if (!isPunc(')')) throw new Error('Missing a closing bracket.')
      take()
      return value
    }
    if (token.kind === 'name') {
      take()
      const name = token.value
      if (isPunc('(')) {
        take()
        const arg = parseExpression(depth + 1)
        if (!isPunc(')')) throw new Error('Missing a closing bracket.')
        take()
        const fn = FUNCTIONS[name]
        if (!fn) throw new Error(`Unknown function "${name}".`)
        const out = fn(arg)
        if (!Number.isFinite(out)) throw new Error(`"${name}" cannot use that value.`)
        return out
      }
      if (name === 'pi') return Math.PI
      if (name === 'e') return Math.E
      throw new Error(`Unknown name "${name}".`)
    }
    throw new Error('The expression is not valid.')
  }

  const result = parseExpression(0)
  if (pos < tokens.length) throw new Error('The expression is not valid.')
  if (!Number.isFinite(result)) throw new Error('The result is not a finite number.')
  return String(Number.parseFloat(result.toPrecision(12)))
}

/* ------------------------------------------------------------------- random */

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1))
}

export function randomFor(arg: string): string {
  const raw = arg.trim()
  const lower = raw.toLowerCase()
  if (!raw) return `Random number from 1 to 100: ${randInt(1, 100)}.`
  if (/^(coin|flip|coin ?flip)$/.test(lower)) {
    return `Coin flip: ${Math.random() < 0.5 ? 'Heads' : 'Tails'}.`
  }
  const dice = /^(\d{0,2})d(\d{1,4})$/.exec(lower)
  if (dice) {
    const count = Math.min(Math.max(Number(dice[1] || '1'), 1), 20)
    const sides = Math.min(Math.max(Number(dice[2]), 2), 1000)
    const rolls = Array.from({ length: count }, () => randInt(1, sides))
    const total = rolls.reduce((sum, value) => sum + value, 0)
    if (count === 1) return `Rolled 1d${sides}: ${total}.`
    return `Rolled ${count}d${sides}: ${rolls.join(' + ')} = ${total}.`
  }
  if (lower === 'dice' || lower === 'roll') return `Rolled 1d6: ${randInt(1, 6)}.`
  const range = /^(-?\d+)\s*(?:-|to|\.\.)\s*(-?\d+)$/.exec(raw)
  if (range) {
    const first = Number(range[1])
    const second = Number(range[2])
    const low = Math.min(first, second)
    const high = Math.max(first, second)
    if (high - low > 1_000_000_000) throw new Error('That range is too wide.')
    return `Random number from ${low} to ${high}: ${randInt(low, high)}.`
  }
  if (/^\d+$/.test(raw)) {
    const high = Number(raw)
    if (high < 1) throw new Error('Use a number of 1 or more.')
    if (high > 1_000_000_000) throw new Error('That number is too big.')
    return `Random number from 1 to ${high}: ${randInt(1, high)}.`
  }
  if (raw.includes(',')) {
    const items = raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    if (items.length >= 2) {
      return `Random pick from ${items.length} options: ${items[randInt(0, items.length - 1)]}.`
    }
  }
  throw new Error('Use /random 1-100, /random 20, /random 2d6, /random coin, or /random option1, option2, option3.')
}

/* ------------------------------------------------------------------ weather */

function toCelsius(fahrenheit: number): number {
  return Math.round(((fahrenheit - 32) * 5) / 9)
}

async function cityWeather(city: string, signal?: AbortSignal): Promise<string> {
  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
      { signal },
    )
    if (!geoRes.ok) throw new Error('lookup failed')
    const geo = (await geoRes.json()) as {
      results?: { name?: string; admin1?: string; country?: string; latitude?: number; longitude?: number }[]
    }
    const place = geo.results?.[0]
    if (!place || typeof place.latitude !== 'number' || typeof place.longitude !== 'number') {
      throw new Error(`Could not find a place named "${city}".`)
    }

    const url = new URL('https://api.open-meteo.com/v1/forecast')
    url.searchParams.set('latitude', String(place.latitude))
    url.searchParams.set('longitude', String(place.longitude))
    url.searchParams.set('current', 'temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m')
    url.searchParams.set('temperature_unit', 'fahrenheit')
    url.searchParams.set('wind_speed_unit', 'mph')
    url.searchParams.set('timezone', 'auto')
    const res = await fetch(url.toString(), { signal })
    if (!res.ok) throw new Error('lookup failed')
    const current = ((await res.json()) as { current?: Record<string, unknown> }).current
    const temp = Number(current?.temperature_2m)
    if (!current || !Number.isFinite(temp)) throw new Error('lookup failed')

    const code = Number(current.weather_code)
    const wind = Math.round(Number(current.wind_speed_10m) || 0)
    const humidity = Math.round(Number(current.relative_humidity_2m))
    const humidityText = Number.isFinite(humidity) ? `, humidity ${humidity}%` : ''
    const label = [place.name, place.admin1, place.country]
      .filter((part, index, list) => Boolean(part) && list.indexOf(part) === index)
      .join(', ')
    return `Current weather in ${label}: ${describeCode(code)}, ${Math.round(temp)}°F (${toCelsius(temp)}°C), wind ${wind} mph${humidityText}.`
  } catch (error) {
    if (signal?.aborted) throw error
    if (error instanceof Error && error.message.startsWith('Could not find')) throw error
    throw new Error('The weather service did not answer.')
  }
}

async function weatherReport(arg: string, signal?: AbortSignal): Promise<string> {
  const city = arg.trim()
  if (city) return cityWeather(city, signal)
  const now = await loadWeather()
  if (!now) throw new Error('The weather service did not answer.')
  return `${now.city ? `Current weather in ${now.city}` : 'Current weather'}: ${now.desc}, ${now.tempF}°F (${toCelsius(now.tempF)}°C), wind ${now.windMph} mph${now.windDir ? ` ${now.windDir}` : ''}.`
}

/* -------------------------------------------------------------------- runner */

export async function runTool(
  tool: AiTool,
  arg: string,
  signal?: AbortSignal,
  remember?: (fact: string) => string,
  rename?: (title: string) => string | Promise<string>,
): Promise<string> {
  try {
    if (tool === 'time') {
      return `[Time tool] The user's current local date and time is ${timeToolResult()}. Use it to finish your reply to the user's last message.`
    }
    if (tool === 'calc') {
      return `[Calc tool] ${arg.trim()} = ${calculate(arg)}. Use this exact result in your reply.`
    }
    if (tool === 'weather') {
      return `[Weather tool] ${await weatherReport(arg, signal)} Use this in your reply.`
    }
    if (tool === 'remember') {
      if (!remember) throw new Error('Memory is not available right now.')
      return `[Memory tool] ${remember(arg)}`
    }
    if (tool === 'rename') {
      if (!rename) throw new Error('Chat renaming is not available right now.')
      return `[Rename tool] ${await rename(arg)}`
    }
    return `[Random tool] ${randomFor(arg)} Use this in your reply.`
  } catch (error) {
    const label = `${tool[0].toUpperCase()}${tool.slice(1)} tool`
    const message = error instanceof Error ? error.message : 'The tool failed'
    return `[${label}] Error: ${message} Tell the user the tool could not answer and do not make up a result.`
  }
}
