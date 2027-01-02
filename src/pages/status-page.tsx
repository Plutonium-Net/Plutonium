import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import Icon from '@/ui/icon'
import networkData from '@/data/status-network.json'
import './status-page.css'

/* Status: the Plutonium mark with a ring system and a mind map read from
   src/data/status-network.json. Each item points at a parent item, or at the
   center mark when parent is null. Items are laid out once so groups stay
   apart, and each item is its own element on a grid. Drag to move the map and
   scroll to zoom. */

type Status = 'good' | 'degraded' | 'broken'
type NetItem = {
  id: string
  label: string
  parent?: string | null
  size?: number | string
  description?: string
  status?: string
}
type NetNode = {
  id: string
  label: string
  parent: string | null
  depth: number
  scale: number
  description: string
  ownStatus: Status
  status: Status
}

const STATUS_COLOR: Record<Status, string> = {
  good: '#4ade80',
  degraded: '#fbbf24',
  broken: '#f87171',
}

const STATUS_LABEL: Record<Status, string> = {
  good: 'Good',
  degraded: 'Degraded',
  broken: 'Broken',
}

/* Live ping results. Each target id maps to an item in the JSON, with a few
   older pinger ids kept as aliases so the old list still lines up. */
const STATUS_URL = 'https://stelena.plutoniumnet.work/status'
const PINGER_ALIASES: Record<string, string[]> = {
  api: ['plutonium-api'],
  gcdn: ['plutonium-games'],
  'compaxy-us-east': ['compaxy-us-east-1'],
  'compaxy-us-central': ['compaxy-us-east-2'],
  'rapi-us-east': ['radio-us-east', 'radio-us-east-1'],
  'rapi-us-central': ['radio-us-east-2', 'radio-us-central'],
  'rapi-us-west': ['radio-us-west'],
  'rapi-europe': ['radio-europe'],
  'rapi-asia': ['radio-asia'],
  'cgapi-us-east': ['cgapi-us-east-1'],
  'cgapi-us-central': ['cgapi-us-east-2'],
  'cgapi-us-west': ['cgapi-west'],
  'p-transfer-us-west': ['ptransfer-us-west', 'ptransfer-west'],
  'p-transfer-us-east': ['ptransfer-us-east', 'ptransfer-us-east-1'],
  'p-transfer-us-central': ['ptransfer-us-central', 'ptransfer-us-east-2'],
  'p-transfer-europe': ['ptransfer-europe'],
  'p-transfer-asia': ['ptransfer-asia'],
  'music-us-east': ['mapi-us-east-1'],
  'music-us-central': ['mapi-us-east-2'],
  'music-us-west': ['mapi-us-west'],
}

const STATUS_RANK: Record<Status, number> = { good: 0, degraded: 1, broken: 2 }

/* Read the status text from the JSON. Unknown or missing text counts as good. */
function statusOf(value: unknown): Status {
  if (typeof value !== 'string') return 'good'
  const key = value.trim().toLowerCase()
  if (['broken', 'red', 'down', 'offline', 'failed', 'fail', 'outage', 'dead', 'critical'].includes(key)) return 'broken'
  if (['degraded', 'yellow', 'partial', 'partially degraded', 'slow', 'warn', 'warning', 'unstable', 'minor'].includes(key)) return 'degraded'
  return 'good'
}

/* Combine an item's own status with its children. A leaf keeps its own
   status. If every child is broken, the item is broken. If the item is fine
   and every child is fine, it is good. Any other mix means a part still
   works, so the item is degraded. */
function combineStatus(own: Status, children: Status[]): Status {
  if (!children.length) return own
  const allBroken = children.every((part) => part === 'broken')
  const allGood = children.every((part) => part === 'good')
  if (own === 'broken') return allBroken ? 'broken' : 'degraded'
  if (allBroken) return 'broken'
  if (own === 'degraded') return 'degraded'
  return allGood ? 'good' : 'degraded'
}
type Body = NetNode & { x: number; y: number; tx: number; ty: number; radius: number }
type Size = { w: number; h: number }
type Camera = { zoom: number; x: number; y: number }
type SceneNode = {
  id: string
  label: string
  side: 'left' | 'right'
  x: number
  y: number
  dot: number
  core: number
  font: number
  gap: number
  color: string
  status: Status
  statusLabel: string
  root: boolean
  clickable: boolean
  description: string
}
type SceneEdge = { id: string; d: string; opacity: number; width: number; color: string }
type Scene = { nodes: SceneNode[]; edges: SceneEdge[]; empty: boolean }

const MIN_ZOOM = 0.18
const MAX_ZOOM = 2.5
const MIN_WORLD_W = 3400
const MIN_WORLD_H = 2800

/* Stable pseudo-random value from 0 to 1 for an id, so the map keeps the same
   natural-looking jitter and angles on every load. */
function hash(text: string) {
  let value = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return ((value >>> 0) % 10000) / 10000
}

/* Item bubble size: a multiplier (1 = normal) or small, medium or big. */
function scaleOf(size: unknown): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) return Math.min(3, Math.max(0.5, size))
  if (typeof size === 'string') {
    const key = size.trim().toLowerCase()
    if (key === 'small' || key === 'sm') return 0.7
    if (key === 'big' || key === 'large' || key === 'lg') return 1.6
    if (key === 'medium' || key === 'md') return 1
  }
  return 1
}

function buildNodes(items: NetItem[], live: Record<string, Status>): NetNode[] {
  const byId = new Map<string, NetItem>()
  for (const item of items) {
    if (item && typeof item.id === 'string' && typeof item.label === 'string') byId.set(item.id, item)
  }
  const nodes: NetNode[] = []
  for (const item of byId.values()) {
    let parent: string | null = null
    if (item.parent && item.parent !== item.id && byId.has(item.parent)) parent = item.parent
    let depth = 1
    let cursor = parent
    const seen = new Set<string>([item.id])
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor)
      depth += 1
      const next = byId.get(cursor)?.parent
      cursor = next && next !== cursor && byId.has(next) ? next : null
    }
    nodes.push({
      id: item.id,
      label: item.label,
      parent,
      depth,
      scale: scaleOf(item.size),
      description: typeof item.description === 'string' ? item.description.trim() : '',
      ownStatus: live[item.id] ?? statusOf(item.status),
      status: 'good',
    })
  }

  /* Roll the status up from the leaves to the top-level items. */
  const childStatuses = new Map<string, Status[]>()
  const byNodeId = new Map(nodes.map((node) => [node.id, node]))
  const solving = new Set<string>()
  function solve(node: NetNode): Status {
    if (childStatuses.has(node.id)) return node.status
    if (solving.has(node.id)) return node.ownStatus
    solving.add(node.id)
    const kids: Status[] = []
    const children = nodes.filter((other) => other.parent === node.id && other.id !== node.id)
    for (const kid of children) {
      const child = byNodeId.get(kid.id)
      if (!child) continue
      kids.push(solve(child))
    }
    childStatuses.set(node.id, kids)
    solving.delete(node.id)
    node.status = combineStatus(node.ownStatus, kids)
    return node.status
  }
  for (const node of nodes) solve(node)
  return nodes
}

/* Mind-map targets: top-level items sit far out around the center with a wide
   gap, and each item's children fan out from that item like tree branches. */
function layoutTargets(nodes: NetNode[], cx: number, cy: number, minSide: number) {
  const children = new Map<string | null, NetNode[]>()
  for (const node of nodes) {
    const list = children.get(node.parent) ?? []
    list.push(node)
    children.set(node.parent, list)
  }

  const weights = new Map<string, number>()
  function weigh(node: NetNode, seen: Set<string>): number {
    if (seen.has(node.id)) return 0
    const nextSeen = new Set(seen)
    nextSeen.add(node.id)
    const kids = (children.get(node.id) ?? []).filter((kid) => !nextSeen.has(kid.id))
    if (!kids.length) {
      weights.set(node.id, 1)
      return 1
    }
    let total = 0
    for (const kid of kids) total += weigh(kid, nextSeen)
    total = Math.max(1, total)
    weights.set(node.id, total)
    return total
  }

  const roots = children.get(null) ?? []
  for (const root of roots) weigh(root, new Set())

  const targets = new Map<string, { x: number; y: number }>()
  const groupOf = new Map<string, string>()

  /* Children fan out from their parent like tree branches: an arc facing away
     from the center, with small angle jitter and a slightly varied length so
     the shape looks grown, not drawn with a compass. Deeper fans are tighter. */
  const orbitDecay = 0.7
  function placeChildren(parent: NetNode, orbitBase: number, groupId: string) {
    const kids = children.get(parent.id) ?? []
    if (!kids.length) return
    const from = targets.get(parent.id)
    if (!from) return
    const count = kids.length
    const orbit = orbitBase * Math.pow(orbitDecay, Math.max(0, parent.depth - 1))
    const dir = Math.atan2(from.y - cy, from.x - cx)
    const spread = count === 1 ? 0 : Math.min(Math.PI * 1.05, count * 0.48)
    const start = dir - spread / 2
    for (let index = 0; index < count; index += 1) {
      const kid = kids[index]
      const slot = count === 1 ? dir : start + (index / (count - 1)) * spread
      const angle = slot + (hash(`${kid.id}-a`) - 0.5) * 0.2
      const reach = orbit * (0.86 + hash(`${kid.id}-r`) * 0.3)
      const x = from.x + Math.cos(angle) * reach
      const y = from.y + Math.sin(angle) * reach
      targets.set(kid.id, { x, y })
      groupOf.set(kid.id, groupId)
      placeChildren(kid, orbitBase, groupId)
    }
  }

  /* Size the second ring so the busiest branch keeps its children close.
     Branches that have their own children get a little extra room. */
  let orbit = 0
  for (const node of nodes) {
    if (node.depth !== 1) continue
    const kids = children.get(node.id) ?? []
    if (!kids.length) continue
    const hasGrandchildren = kids.some((kid) => (children.get(kid.id) ?? []).length > 0)
    const needed = Math.max(120, ((kids.length * 128) / (Math.PI * 2)) * (hasGrandchildren ? 1.3 : 1))
    orbit = Math.max(orbit, needed)
  }
  orbit = Math.min(orbit, 235)

  /* Keep a wide gap around the mark and fit the clusters inside the world. */
  const maxDepth = Math.max(1, ...nodes.map((node) => node.depth))
  const budget = minSide / 2 - 120
  const rootR = Math.min(1250, budget * 0.68)
  const levels = Math.max(0, maxDepth - 1)
  let factors = 0
  for (let level = 0; level < levels; level += 1) factors += Math.pow(orbitDecay, level)
  if (levels > 0 && orbit * factors > budget - rootR) {
    orbit = Math.max(100, (budget - rootR) / factors)
  }

  /* Each branch gets an arc by size, with a minimum slot so small branches
     never crowd the children of a neighbour. */
  const rootWeight = (root: NetNode) => Math.max(3, weights.get(root.id) ?? 1)
  const rootTotal = roots.reduce((sum, root) => sum + rootWeight(root), 0)
  let cursor = 0
  for (const root of roots) {
    const share = (rootWeight(root) / Math.max(1, rootTotal)) * Math.PI * 2
    const mid = cursor + share / 2 + (hash(`${root.id}-a`) - 0.5) * 0.14
    const reach = rootR * (0.93 + hash(`${root.id}-r`) * 0.14)
    const x = cx + Math.cos(mid) * reach
    const y = cy + Math.sin(mid) * reach
    targets.set(root.id, { x, y })
    groupOf.set(root.id, root.id)
    placeChildren(root, orbit, root.id)
    cursor += share
  }

  for (const node of nodes) {
    if (!targets.has(node.id)) {
      const angle = (nodes.indexOf(node) / Math.max(1, nodes.length)) * Math.PI * 2
      targets.set(node.id, { x: cx + Math.cos(angle) * rootR, y: cy + Math.sin(angle) * rootR })
      groupOf.set(node.id, node.id)
    }
  }

  /* Each group is one cluster around its root. Push whole groups apart so two
     clusters never share the same space. */
  const members = new Map<string, string[]>()
  for (const node of nodes) {
    const group = groupOf.get(node.id) ?? node.id
    const list = members.get(group) ?? []
    list.push(node.id)
    members.set(group, list)
  }
  const rootPos = new Map<string, { x: number; y: number }>()
  const rootOrig = new Map<string, { x: number; y: number }>()
  const branchRadius = new Map<string, number>()
  for (const root of roots) {
    const spot = targets.get(root.id)
    if (!spot) continue
    rootPos.set(root.id, { x: spot.x, y: spot.y })
    rootOrig.set(root.id, { x: spot.x, y: spot.y })
    let radius = 0
    for (const id of members.get(root.id) ?? []) {
      const point = targets.get(id)
      if (!point) continue
      radius = Math.max(radius, Math.hypot(point.x - spot.x, point.y - spot.y))
    }
    branchRadius.set(root.id, radius)
  }

  const rootIds = roots.map((root) => root.id).filter((id) => rootPos.has(id))
  for (let iteration = 0; iteration < 80; iteration += 1) {
    for (let i = 0; i < rootIds.length; i += 1) {
      for (let j = i + 1; j < rootIds.length; j += 1) {
        const a = rootPos.get(rootIds[i])!
        const b = rootPos.get(rootIds[j])!
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dist = Math.hypot(dx, dy) || 0.001
        const need = (branchRadius.get(rootIds[i]) ?? 0) + (branchRadius.get(rootIds[j]) ?? 0) + 90
        if (dist < need) {
          const push = (need - dist) / 2
          const ux = dx / dist
          const uy = dy / dist
          a.x -= ux * push
          a.y -= uy * push
          b.x += ux * push
          b.y += uy * push
        }
      }
    }
  }

  for (const root of roots) {
    const moved = rootPos.get(root.id)
    const orig = rootOrig.get(root.id)
    if (!moved || !orig) continue
    const dx = moved.x - orig.x
    const dy = moved.y - orig.y
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue
    for (const id of members.get(root.id) ?? []) {
      const point = targets.get(id)
      if (!point) continue
      point.x += dx
      point.y += dy
    }
  }

  return { targets, groupOf }
}

/* Solve the final positions once: settle bubbles apart, keep groups separate,
   and build the curved branches. Runs on layout only, never per frame. */
function buildScene(
  nodes: NetNode[],
  targets: Map<string, { x: number; y: number }>,
  groupOf: Map<string, string>,
  cx: number,
  cy: number,
  worldW: number,
  worldH: number,
  coreRadius: number,
): Scene {
  const padX = 230
  const padY = 170
  const bodies: Body[] = nodes.map((node) => {
    const target = targets.get(node.id) ?? { x: cx, y: cy }
    return {
      ...node,
      x: target.x,
      y: target.y,
      tx: target.x,
      ty: target.y,
      /* Bigger bubbles for the top ring, smaller for deeper leaves, like the
         main branches and twigs of a mind map. */
      radius:
        (node.depth === 1 ? 17 : node.depth === 2 ? 13 : 11) *
        node.scale *
        (0.95 + hash(`${node.id}-size`) * 0.1),
    }
  })
  const bodyById = new Map(bodies.map((body) => [body.id, body]))

  /* Which branch each item belongs to, so different branches push away. */
  const branchOf = new Map<string, string>()
  for (const body of bodies) {
    let group = groupOf.get(body.id) ?? body.id
    const seen = new Set<string>([body.id])
    let cursor = body.parent
    while (cursor && bodyById.has(cursor) && !seen.has(cursor)) {
      seen.add(cursor)
      group = groupOf.get(cursor) ?? cursor
      cursor = bodyById.get(cursor)?.parent ?? null
    }
    branchOf.set(body.id, group)
  }

  /* Each item takes the color of its computed status. */
  const nodeColor = new Map<string, string>()
  for (const body of bodies) nodeColor.set(body.id, STATUS_COLOR[body.status])

  /* The second-ring item a node sits under, so Rounds and the other specialty
     games keep an extra gap. */
  const sectionOf = new Map<string, string>()
  for (const body of bodies) {
    let section: string | null = body.depth === 2 ? body.id : null
    let cursor = body.depth > 2 ? body.parent : null
    const seen = new Set<string>([body.id])
    while (cursor && bodyById.has(cursor) && !seen.has(cursor)) {
      seen.add(cursor)
      const current = bodyById.get(cursor)!
      if (current.depth === 2) {
        section = current.id
        break
      }
      cursor = current.parent
    }
    if (section) sectionOf.set(body.id, section)
  }

  /* Settle the layout once so bubbles never sit on top of each other. */
  for (let iteration = 0; iteration < 140; iteration += 1) {
    for (let i = 0; i < bodies.length; i += 1) {
      for (let j = i + 1; j < bodies.length; j += 1) {
        const a = bodies[i]
        const b = bodies[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const raw = Math.hypot(dx, dy)
        const otherGroup = branchOf.get(a.id) !== branchOf.get(b.id)
        const sectionA = sectionOf.get(a.id)
        const sectionB = sectionOf.get(b.id)
        const otherSection = !otherGroup && !!sectionA && !!sectionB && sectionA !== sectionB
        /* Small gap inside one fan so siblings stay in a tidy arc, bigger gaps
           between sections and whole groups. */
        const minDist =
          a.radius +
          b.radius +
          (otherGroup ? 110 : otherSection ? 70 : 22)
        if (raw < minDist && raw > 0.001) {
          const push = (minDist - raw) * 0.5
          const ux = dx / raw
          const uy = dy / raw
          a.x -= ux * push
          a.y -= uy * push
          b.x += ux * push
          b.y += uy * push
        }
      }
    }

    for (const body of bodies) {
      /* Ease back toward the mind-map spot so the shape stays neat. */
      body.x += (body.tx - body.x) * 0.12
      body.y += (body.ty - body.y) * 0.12

      /* Keep the mark clear. */
      const cdx = body.x - cx
      const cdy = body.y - cy
      const cd = Math.hypot(cdx, cdy) || 0.001
      const keepOut = coreRadius + body.radius + 12
      if (cd < keepOut) {
        const push = keepOut - cd
        body.x += (cdx / cd) * push
        body.y += (cdy / cd) * push
      }

      /* Stay inside the map area. */
      body.x = Math.min(worldW - padX, Math.max(padX, body.x))
      body.y = Math.min(worldH - padY, Math.max(padY, body.y))
    }
  }

  const sceneNodes: SceneNode[] = []
  const edges: SceneEdge[] = []
  const byId = new Map(bodies.map((body) => [body.id, body]))

  for (const body of bodies) {
    const parent = body.parent ? byId.get(body.parent) : null
    const sx = parent ? parent.x : cx
    const sy = parent ? parent.y : cy
    const dx = body.x - sx
    const dy = body.y - sy
    const dist = Math.hypot(dx, dy) || 1
    /* Cubic branch with a slight side bow that varies per item, like a drawn
       mind-map branch. */
    const bow = dist * (0.1 + hash(`${body.id}-bow`) * 0.1) * (hash(`${body.id}-dir`) > 0.5 ? 1 : -1)
    const nx = -dy / dist
    const ny = dx / dist
    const c1x = sx + dx * 0.34 + nx * bow
    const c1y = sy + dy * 0.34 + ny * bow
    const c2x = sx + dx * 0.72 - nx * bow * 0.55
    const c2y = sy + dy * 0.72 - ny * bow * 0.55
    const color = nodeColor.get(body.id) ?? '#ffffff'
    edges.push({
      id: body.id,
      d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${body.x.toFixed(1)} ${body.y.toFixed(1)}`,
      opacity: body.depth === 1 ? 0.7 : body.depth === 2 ? 0.55 : 0.45,
      width: body.depth === 1 ? 2.8 : body.depth === 2 ? 2.1 : 1.6,
      color,
    })

    const dot = body.radius * 2
    const baseFont = body.depth === 1 ? 25 : body.depth === 2 ? 20 : 16
    const font = Math.round(baseFont * (body.scale >= 1.4 ? 1.15 : body.scale <= 0.8 ? 0.85 : 1))
    sceneNodes.push({
      id: body.id,
      label: body.label,
      side: body.x >= cx ? 'right' : 'left',
      x: body.x - cx,
      y: body.y - cy,
      dot,
      core: (body.depth === 1 ? 6 : 4.5) * body.scale,
      font,
      gap: body.radius + 10,
      color,
      status: body.status,
      statusLabel: STATUS_LABEL[body.status],
      root: body.depth === 1,
      clickable: body.depth === 1 && body.description.length > 0,
      description: body.description,
    })
  }

  return { nodes: sceneNodes, edges, empty: sceneNodes.length === 0 }
}

function Rings() {
  return (
    <svg className="status__rings" viewBox="14 14 372 372" aria-hidden="true">
      <g className="status__ring status__ring--slow">
        <circle cx="200" cy="200" r="176" className="s-thin" opacity="0.5" />
        <circle cx="200" cy="200" r="170" className="s-bright" strokeWidth="4" strokeDasharray="52 300" strokeDashoffset="-10" />
        <circle cx="200" cy="200" r="162" className="s-thick" strokeWidth="5" strokeDasharray="90 140" strokeDashoffset="40" />
      </g>

      <g className="status__ring status__ring--rev">
        <circle cx="200" cy="200" r="140" className="s-bright" strokeWidth="3.2" strokeDasharray="64 220" strokeDashoffset="70" />
        <circle cx="200" cy="200" r="130" className="s-tick" strokeWidth="8" strokeDasharray="1.4 8.4" opacity="0.85" />
      </g>

      <g className="status__ring status__ring--mid">
        <circle cx="200" cy="200" r="116" className="s-dot" strokeWidth="4" />
        <circle cx="200" cy="200" r="104" className="s-bright" strokeWidth="2.5" strokeDasharray="110 150" strokeDashoffset="130" />
      </g>

      <g className="status__ring status__ring--rev-fast">
        <circle cx="200" cy="200" r="98.5" className="s-bright" strokeWidth="2.2" strokeDasharray="64 120" strokeDashoffset="-30" />
      </g>
    </svg>
  )
}

const EMPTY_SCENE: Scene = { nodes: [], edges: [], empty: true }

export default function StatusPage() {
  const items = useMemo<NetItem[]>(() => {
    const data = networkData as { items?: NetItem[] } | NetItem[]
    return Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : []
  }, [])
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  const [scene, setScene] = useState<Scene>(EMPTY_SCENE)
  const [live, setLive] = useState<Record<string, Status>>({})
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const suppressClickRef = useRef(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const netRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const coreRef = useRef<HTMLDivElement>(null)
  const camRef = useRef<Camera>({ zoom: 1, x: 0, y: 0 })
  const fitRef = useRef(1)
  const sizeRef = useRef(size)
  sizeRef.current = size

  const world = useMemo(
    () => ({
      w: Math.max(size.w || MIN_WORLD_W, MIN_WORLD_W),
      h: Math.max(size.h || MIN_WORLD_H, MIN_WORLD_H),
    }),
    [size],
  )
  const worldRef = useRef(world)
  worldRef.current = world

  /* Apply the camera with plain CSS variables and an SVG viewBox, so text
     stays crisp and nothing is rasterized as one big scaled picture. */
  const applyCamera = useCallback(() => {
    const net = netRef.current
    const svg = svgRef.current
    const view = sizeRef.current
    if (!net) return
    const cam = camRef.current
    net.style.setProperty('--z', cam.zoom.toFixed(3))
    net.style.setProperty('--px', `${cam.x.toFixed(1)}px`)
    net.style.setProperty('--py', `${cam.y.toFixed(1)}px`)
    if (svg && view.w > 0 && view.h > 0) {
      const worldSize = worldRef.current
      const vw = view.w / cam.zoom
      const vh = view.h / cam.zoom
      const vx = worldSize.w / 2 - (view.w / 2 + cam.x) / cam.zoom
      const vy = worldSize.h / 2 - (view.h / 2 + cam.y) / cam.zoom
      svg.setAttribute('viewBox', `${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`)
    }
  }, [])

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const measure = () => {
      const rect = root.getBoundingClientRect()
      setSize({ w: Math.round(rect.width), h: Math.round(rect.height) })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  /* Fit the whole map in view when the page size settles. */
  useEffect(() => {
    if (size.w < 20 || size.h < 20) return
    const fit = Math.min(size.w / world.w, size.h / world.h)
    fitRef.current = fit
    camRef.current = { zoom: Math.min(1, fit * 1.02), x: 0, y: 0 }
    applyCamera()
  }, [size, world, applyCamera])

  /* Scroll to zoom around the pointer. */
  useEffect(() => {
    const net = netRef.current
    if (!net) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = net.getBoundingClientRect()
      const mx = event.clientX - (rect.left + rect.width / 2)
      const my = event.clientY - (rect.top + rect.height / 2)
      const cam = camRef.current
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom * Math.exp(-event.deltaY * 0.0014)))
      const ratio = next / cam.zoom
      cam.x = mx - (mx - cam.x) * ratio
      cam.y = my - (my - cam.y) * ratio
      cam.zoom = next
      applyCamera()
    }
    net.addEventListener('wheel', onWheel, { passive: false })
    return () => net.removeEventListener('wheel', onWheel)
  }, [applyCamera])

  /* Drag to pan. */
  useEffect(() => {
    const net = netRef.current
    if (!net) return
    let pointerId: number | null = null
    let lastX = 0
    let lastY = 0
    let dragging = false
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      if (event.target instanceof Element && event.target.closest('button')) return
      pointerId = event.pointerId
      lastX = event.clientX
      lastY = event.clientY
      dragging = false
      suppressClickRef.current = false
    }
    const onMove = (event: PointerEvent) => {
      if (pointerId !== event.pointerId) return
      const dx = event.clientX - lastX
      const dy = event.clientY - lastY
      /* Only grab the pointer and start panning after a real drag, so a plain
         click on a name still reaches the name and opens its panel. */
      if (!dragging) {
        if (Math.abs(dx) + Math.abs(dy) <= 4) return
        dragging = true
        suppressClickRef.current = true
        try {
          net.setPointerCapture(event.pointerId)
        } catch {
        }
        net.classList.add('is-panning')
      }
      const cam = camRef.current
      cam.x += dx
      cam.y += dy
      lastX = event.clientX
      lastY = event.clientY
      applyCamera()
    }
    const onUp = (event: PointerEvent) => {
      if (pointerId !== event.pointerId) return
      pointerId = null
      dragging = false
      net.classList.remove('is-panning')
      if (net.hasPointerCapture(event.pointerId)) net.releasePointerCapture(event.pointerId)
    }
    net.addEventListener('pointerdown', onDown)
    net.addEventListener('pointermove', onMove)
    net.addEventListener('pointerup', onUp)
    net.addEventListener('pointercancel', onUp)
    return () => {
      net.removeEventListener('pointerdown', onDown)
      net.removeEventListener('pointermove', onMove)
      net.removeEventListener('pointerup', onUp)
      net.removeEventListener('pointercancel', onUp)
    }
  }, [applyCamera])

  function zoomBy(factor: number) {
    const cam = camRef.current
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom * factor))
    const ratio = next / cam.zoom
    cam.x *= ratio
    cam.y *= ratio
    cam.zoom = next
    applyCamera()
  }

  function resetView() {
    camRef.current = { zoom: Math.min(1, fitRef.current * 1.02), x: 0, y: 0 }
    applyCamera()
  }

  /* Poll the pinger every minute and use its result as each item's status. */
  useEffect(() => {
    let stop = false
    const load = async () => {
      try {
        const res = await fetch(STATUS_URL, { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as { targets?: { id?: unknown; status?: unknown }[] }
        const targets = Array.isArray(data?.targets) ? data.targets : []
        /* Pinger id to JSON item id, including the older aliases. */
        const idFor = new Map<string, string>()
        for (const item of items) {
          idFor.set(item.id, item.id)
          for (const alias of PINGER_ALIASES[item.id] ?? []) idFor.set(alias, item.id)
        }
        const next: Record<string, Status> = {}
        for (const target of targets) {
          if (typeof target?.id !== 'string') continue
          const itemId = idFor.get(target.id)
          if (!itemId) continue
          const state = statusOf(target.status)
          const old = next[itemId]
          if (!old || STATUS_RANK[state] > STATUS_RANK[old]) next[itemId] = state
        }
        if (!stop && Object.keys(next).length) setLive(next)
      } catch {
        /* Offline or blocked: the JSON status stays in use. */
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), 60000)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [items])

  /* Escape closes the description panel. */
  useEffect(() => {
    if (!selectedId) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedId])

  const nodes = useMemo(() => buildNodes(items, live), [items, live])
  const selected = selectedId ? scene.nodes.find((node) => node.id === selectedId) ?? null : null

  /* Lay the map out once when the data or page size changes. */
  useEffect(() => {
    if (!nodes.length || size.w < 20 || size.h < 20) {
      setScene(EMPTY_SCENE)
      return
    }
    const worldW = world.w
    const worldH = world.h
    const cx = worldW / 2
    const cy = worldH / 2
    const minSide = Math.min(worldW, worldH)
    const coreRadius = Math.max(140, (coreRef.current?.offsetWidth ?? 320) / 2)
    const { targets, groupOf } = layoutTargets(nodes, cx, cy, minSide)
    setScene(buildScene(nodes, targets, groupOf, cx, cy, worldW, worldH, coreRadius))
  }, [nodes, size, world])

  return (
    <div className="feature status" ref={rootRef}>
      <div className="status__net" ref={netRef}>
        <div className="status__grid" aria-hidden="true" />

        <svg className="status__web" ref={svgRef} preserveAspectRatio="none" aria-hidden="true">
          {scene.edges.map((edge) => (
            <path
              key={edge.id}
              d={edge.d}
              className="status__edge"
              style={{ stroke: edge.color, strokeOpacity: edge.opacity, strokeWidth: edge.width }}
            />
          ))}
        </svg>

        {/* Dots first, labels in a layer above them so text never hides under a dot. */}
        <div className="status__nodes">
          {scene.nodes.map((node) => {
            const style = {
              '--x': `${node.x.toFixed(1)}px`,
              '--y': `${node.y.toFixed(1)}px`,
              '--dot': `${node.dot.toFixed(1)}px`,
              '--core': `${node.core.toFixed(1)}px`,
              '--c': node.color,
            } as CSSProperties
            const classes = `status__node is-${node.side}${node.clickable ? ' is-clickable' : ''}${
              selectedId === node.id ? ' is-selected' : ''
            }`
            if (!node.clickable) {
              return (
                <div key={node.id} className={classes} style={style}>
                  <span className="status__dot">
                    <span className="status__dot-core" />
                  </span>
                </div>
              )
            }
            return (
              <div
                key={node.id}
                className={classes}
                style={style}
                role="button"
                tabIndex={0}
                aria-label={`Show description for ${node.label}`}
                aria-expanded={selectedId === node.id}
                onClick={() => {
                  if (suppressClickRef.current) return
                  setSelectedId((current) => (current === node.id ? current : node.id))
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedId(node.id)
                  }
                }}
              >
                <span className="status__dot">
                  <span className="status__dot-core" />
                </span>
              </div>
            )
          })}
        </div>

        <div className="status__labels" aria-hidden={false}>
          {scene.nodes.map((node) => {
            const style = {
              '--x': `${node.x.toFixed(1)}px`,
              '--y': `${node.y.toFixed(1)}px`,
              '--fs': `${node.font}px`,
              '--gap': `${node.gap.toFixed(1)}px`,
            } as CSSProperties
            const classes = `status__label-anchor is-${node.side}${node.root ? ' is-root' : ''}${
              node.clickable ? ' is-clickable' : ''
            }${selectedId === node.id ? ' is-selected' : ''}`
            if (!node.clickable) {
              return (
                <div key={node.id} className={classes} style={style}>
                  <span className="status__label" style={{ color: node.color }}>
                    {node.label}
                  </span>
                </div>
              )
            }
            return (
              <div
                key={node.id}
                className={classes}
                style={style}
                role="button"
                tabIndex={0}
                aria-label={`Show description for ${node.label}`}
                aria-expanded={selectedId === node.id}
                onClick={() => {
                  if (suppressClickRef.current) return
                  setSelectedId((current) => (current === node.id ? current : node.id))
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedId(node.id)
                  }
                }}
              >
                <span className="status__label" style={{ color: node.color }}>
                  {node.label}
                </span>
              </div>
            )
          })}
        </div>

        <div className="status__core" ref={coreRef}>
          <Rings />
          <img className="status__logo" src="/icon-white.png" alt="Plutonium" draggable={false} />
        </div>
      </div>

      {selected && (
        <aside className="status__info" key={selected.id} aria-label={selected.label}>
          <button
            type="button"
            className="status__info-close"
            aria-label="Close description"
            title="Close"
            onClick={() => setSelectedId(null)}
          >
            <Icon name="close" />
          </button>
          <p className="status__info-kicker" style={{ color: selected.color }}>
            <span className="status__info-dot" />
            {selected.statusLabel}
          </p>
          <h2 className="status__info-title" style={{ color: selected.color }}>
            {selected.label}
          </h2>
          <div className="status__info-rule" style={{ background: selected.color }} />
          <p className="status__info-text">{selected.description}</p>
        </aside>
      )}

      <div className="status__controls">
        <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in">
          <Icon name="add" />
        </button>
        <button type="button" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out" title="Zoom out">
          <Icon name="remove" />
        </button>
        <button type="button" onClick={resetView} aria-label="Reset view" title="Reset view">
          <Icon name="center_focus_strong" />
        </button>
      </div>
      <div className="status__legend" aria-label="Status colors">
        {(['good', 'degraded', 'broken'] as Status[]).map((status) => (
          <span key={status} className="status__legend-item">
            <span className="status__legend-dot" style={{ background: STATUS_COLOR[status] }} />
            {STATUS_LABEL[status]}
          </span>
        ))}
      </div>
      <p className="status__hint">Scroll to zoom · drag to move</p>
    </div>
  )
}
