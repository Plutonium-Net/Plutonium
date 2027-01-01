import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  COLS,
  ROWS,
  type Connect4Cell,
  type Connect4Color,
} from '@/features/lib/playables/connect4'
import { gameTheme } from './game-theme'

export type C4Last = { col: number; cell: number; ply: number }

export type C4SceneState = {
  board: Connect4Cell[]
  line: number[]
  turn: Connect4Color
  last: C4Last | null
  interactive: boolean
  finished: boolean
}

const FOV = 34
const CAM_POLAR = 1.33
const CAM_MIN_DISTANCE = 10.5
const CAM_MAX_DISTANCE = 24
const CAM_SWING = 0.26
const CAM_TARGET = new THREE.Vector3(0, -0.6, 0)

// The STL models share one frame in millimetres: x left to right, y up, z out
// toward the player. The 7x6 hole grid is centred on (-0.9, -1.3).
const MODEL_DIR = 'models/connect4/'
const MODEL_SCALE = 0.042
const PIVOT_X = -0.9
const PIVOT_Y = -1.3
const PITCH_X = 27.0 * MODEL_SCALE
const PITCH_Y = 23.4 * MODEL_SCALE
const HOLE_RADIUS = (16.1 / 2) * MODEL_SCALE
// The token STL is 32 model units wide; shrink it to sit inside a 16.1 unit hole.
const TOKEN_DIAMETER_RATIO = 0.94
const TOKEN_RADIUS = (16.1 / 2) * TOKEN_DIAMETER_RATIO * MODEL_SCALE
// The token sits in the gap between the back shell and the front plate.
const DISC_Z = 3.89 * MODEL_SCALE
const FRONT_Z = 9.38 * MODEL_SCALE + 0.008
const FLOOR_Y = -4.842
const TOKEN_THICKNESS = TOKEN_RADIUS * (7 / 16)
const REST_Y = FLOOR_Y + TOKEN_THICKNESS / 2 + 0.003
// Bottom edge of the board body. Tokens fall behind the front plate in their
// own column until they pass this line, then they spew out at the bottom.
const EXIT_Y = -3.9
const SPEW_Z_MIN = 0.52

type Tween = {
  t: number
  delay: number
  dur: number
  step: (k: number) => void
  done?: () => void
}

type SpillBody = {
  group: THREE.Group
  color: Connect4Color
  col: number
  releaseAt: number
  released: boolean
  exiting: boolean
  startVy: number
  shattered: boolean
  shatterAt: number
  vel: THREE.Vector3
  axis: THREE.Vector3
  spin: number
  flat: THREE.Quaternion
}

type Debris = {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  axis: THREE.Vector3
  spin: number
  age: number
  life: number
  baseScale: number
  restY: number
}

type ShardData = {
  geometry: THREE.BufferGeometry
  center: THREE.Vector3
}

const colX = (col: number) => (col - (COLS - 1) / 2) * PITCH_X
const rowY = (row: number) => ((ROWS - 1) / 2 - row) * PITCH_Y

// The hover disc shows in the empty top hole of the column, where a drop enters.
const GHOST_Y = rowY(0)

function cellPos(cell: number) {
  return { x: colX(cell % COLS), y: rowY(Math.floor(cell / COLS)) }
}

export class Connect4Scene {
  private container: HTMLElement
  private onColumn: (col: number) => void
  private onBounce?: (strength: number) => void
  private onSpill?: () => void
  private onDrawDone?: () => void
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private raycaster = new THREE.Raycaster()
  private lastTime = performance.now()
  private elapsed = 0
  private raf = 0
  private resizeObserver: ResizeObserver

  private theme = gameTheme()
  private matBoard: THREE.MeshPhysicalMaterial
  private matRed: THREE.MeshPhysicalMaterial
  private matYellow: THREE.MeshPhysicalMaterial
  private matGhost: THREE.MeshBasicMaterial
  private tokenGeometry: THREE.BufferGeometry | null = null

  private boardGroup = new THREE.Group()
  private piecesGroup = new THREE.Group()
  private pieces = new Map<number, THREE.Group>()
  private boardRef: Connect4Cell[] | null = null
  private shownPly = 0
  private initialized = false
  private interactive = false
  private finished = false
  private loaded = false

  private winGroup = new THREE.Group()
  private winGeometry: THREE.RingGeometry
  private winMaterial: THREE.MeshBasicMaterial
  private lastMesh: THREE.Mesh
  private lastGeometry: THREE.RingGeometry
  private lastMaterial: THREE.MeshBasicMaterial

  private ghost = new THREE.Group()
  private ghostMesh: THREE.Mesh | null = null
  private boardPlane: THREE.Mesh

  private tweens: Tween[] = []
  private bounceEvents: Array<{ at: number; strength: number }> = []
  private spillHandled = false
  private spillRequested = false
  private spillStartAt = 0
  private spillTime = 0
  private spilling = false
  private spillShattered = false
  private drawNotified = false
  private spillBodies: SpillBody[] = []
  private debris: Debris[] = []
  private tokenShards: ShardData[] | null = null
  private sparkGeometry: THREE.OctahedronGeometry
  private sparkMaterial: THREE.MeshBasicMaterial
  private lastDropEndsAt = 0
  private fitValue = 15
  private hoverCol: number | null = null
  private pointerDown: { x: number; y: number } | null = null
  private disposed = false

  constructor(
    container: HTMLElement,
    options: {
      onColumn: (col: number) => void
      onBounce?: (strength: number) => void
      onSpill?: () => void
      onDrawDone?: () => void
    },
  ) {
    this.container = container
    this.onColumn = options.onColumn
    this.onBounce = options.onBounce
    this.onSpill = options.onSpill
    this.onDrawDone = options.onDrawDone

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 0.9
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.className = 'c4__canvas'
    this.renderer.domElement.setAttribute('aria-hidden', 'true')
    container.appendChild(this.renderer.domElement)

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 120)
    this.placeCamera()

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.target.copy(CAM_TARGET)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.enablePan = false
    this.controls.rotateSpeed = 0.5
    this.controls.zoomSpeed = 0.6
    this.controls.minDistance = CAM_MIN_DISTANCE
    this.controls.maxDistance = CAM_MAX_DISTANCE
    this.controls.minPolarAngle = 1.0
    this.controls.maxPolarAngle = 1.56
    this.controls.minAzimuthAngle = -CAM_SWING
    this.controls.maxAzimuthAngle = CAM_SWING
    this.controls.update()

    this.matBoard = new THREE.MeshPhysicalMaterial({
      color: this.theme.c4Board,
      roughness: 0.52,
      metalness: 0.02,
      clearcoat: 0.22,
      clearcoatRoughness: 0.5,
    })
    this.matRed = new THREE.MeshPhysicalMaterial({
      color: this.theme.c4Red,
      roughness: 0.3,
      metalness: 0.02,
      clearcoat: 0.65,
      clearcoatRoughness: 0.28,
    })
    this.matYellow = new THREE.MeshPhysicalMaterial({
      color: this.theme.c4Yellow,
      roughness: 0.3,
      metalness: 0.02,
      clearcoat: 0.65,
      clearcoatRoughness: 0.28,
    })
    this.matGhost = new THREE.MeshBasicMaterial({
      color: this.theme.c4Red,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    })
    this.sparkGeometry = new THREE.OctahedronGeometry(0.035, 0)
    this.sparkMaterial = new THREE.MeshBasicMaterial({ color: this.theme.onSurface })

    this.scene.add(this.boardGroup)
    this.scene.add(this.piecesGroup)
    this.scene.add(this.ghost)
    this.buildLights()

    // Winner and last-move rings sit on the blue front plate around a hole.
    this.winGeometry = new THREE.RingGeometry(HOLE_RADIUS + 0.016, HOLE_RADIUS + 0.08, 44)
    this.winMaterial = new THREE.MeshBasicMaterial({
      color: this.theme.onSurface,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
    this.scene.add(this.winGroup)

    this.lastGeometry = new THREE.RingGeometry(HOLE_RADIUS + 0.004, HOLE_RADIUS + 0.04, 44)
    this.lastMaterial = new THREE.MeshBasicMaterial({
      color: this.theme.onSurface,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
    this.lastMesh = new THREE.Mesh(this.lastGeometry, this.lastMaterial)
    this.lastMesh.position.z = FRONT_Z
    this.lastMesh.renderOrder = 13
    this.lastMesh.visible = false
    this.scene.add(this.lastMesh)

    // Hidden plane across the 7x6 holes for hover and click raycasts.
    const planeGeo = new THREE.PlaneGeometry(COLS * PITCH_X, ROWS * PITCH_Y)
    this.boardPlane = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ visible: false }))
    this.boardPlane.position.z = 0.6
    this.scene.add(this.boardPlane)

    // Soft ground shadow under the stand.
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(44, 44),
      new THREE.ShadowMaterial({ opacity: 0.6 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = FLOOR_Y
    floor.receiveShadow = true
    this.scene.add(floor)

    void this.loadModels()

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown)
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp)
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove)
    this.renderer.domElement.addEventListener('pointerleave', this.handlePointerLeave)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()

    this.raf = requestAnimationFrame(this.tick)
  }

  private buildLights() {
    const hemisphere = new THREE.HemisphereLight(0xffffff, this.theme.surfaceLowest, 0.45)
    this.scene.add(hemisphere)

    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(5, 10, 13)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.camera.left = -7.5
    key.shadow.camera.right = 7.5
    key.shadow.camera.top = 7.5
    key.shadow.camera.bottom = -7.5
    key.shadow.camera.near = 1
    key.shadow.camera.far = 48
    key.shadow.bias = -0.0005
    key.shadow.radius = 5
    this.scene.add(key)

    const fill = new THREE.DirectionalLight(0xffffff, 0.4)
    fill.position.set(-9, 4, 9)
    this.scene.add(fill)

    const rim = new THREE.DirectionalLight(0xffffff, 0.7)
    rim.position.set(-4, 7, -8)
    this.scene.add(rim)
  }

  private async loadModels() {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/')
    const loader = new STLLoader()
    const names = ['body-back', 'body-front', 'leg-1', 'leg-2', 'token'] as const
    try {
      const loaded = await Promise.all(
        names.map(async (name) => {
          const response = await fetch(`${base}${MODEL_DIR}${name}.stl`)
          if (!response.ok) throw new Error(`Connect 4 model ${name}.stl failed: ${response.status}`)
          return { name, geometry: loader.parse(await response.arrayBuffer()) }
        }),
      )
      if (this.disposed) {
        for (const entry of loaded) entry.geometry.dispose()
        return
      }

      for (const { name, geometry } of loaded) {
        geometry.deleteAttribute('normal')
        geometry.deleteAttribute('uv')
        if (name === 'token') {
          geometry.computeBoundingBox()
          const box = geometry.boundingBox
          if (box) {
            geometry.translate(
              -(box.min.x + box.max.x) / 2,
              -(box.min.y + box.max.y) / 2,
              -(box.min.z + box.max.z) / 2,
            )
          }
          // The token STL lies in the XZ plane; stand it up to face the camera.
          geometry.rotateX(-Math.PI / 2)
          geometry.computeBoundingBox()
          const standing = geometry.boundingBox
          const radius = standing ? Math.max(standing.max.x, -standing.min.x, standing.max.y, -standing.min.y) : 1
          const tokenScale = TOKEN_RADIUS / (radius || 1)
          geometry.scale(tokenScale, tokenScale, tokenScale)
          const smooth = mergeVertices(geometry, 0.001)
          geometry.dispose()
          smooth.computeVertexNormals()
          smooth.computeBoundingSphere()
          this.tokenGeometry = smooth
        } else {
          // Model frame -> scene world: centre on the hole grid, then scale.
          geometry.translate(-PIVOT_X, -PIVOT_Y, 0)
          geometry.scale(MODEL_SCALE, MODEL_SCALE, MODEL_SCALE)
          const smooth = mergeVertices(geometry, 0.001)
          geometry.dispose()
          smooth.computeVertexNormals()
          smooth.computeBoundingSphere()
          const mesh = new THREE.Mesh(smooth, this.matBoard)
          mesh.castShadow = true
          mesh.receiveShadow = true
          this.boardGroup.add(mesh)
        }
      }

      if (this.tokenGeometry) {
        const ghost = new THREE.Mesh(this.tokenGeometry, this.matGhost)
        ghost.renderOrder = 12
        ghost.raycast = () => {}
        this.ghostMesh = ghost
        this.ghost.add(ghost)
      }

      this.loaded = true
      if (this.boardRef) this.rebuild(this.boardRef)
    } catch (error) {
      console.error(error)
    }
  }

  /** Camera distance that keeps the board clear of the floating side cards. */
  private viewRadius() {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (!width || !height) return 15
    const tanV = Math.tan((FOV / 2) * (Math.PI / 180))
    const aspect = width / height
    const side = width > 1180 ? 264 : width > 900 ? 236 : 0
    const free = Math.max(width / 2 - side, 120)
    const needHeight = 4.6 / tanV
    const needWidth = (4.7 * (width / 2)) / (free * tanV * aspect)
    return Math.max(12.5, Math.min(CAM_MAX_DISTANCE, Math.max(needHeight, needWidth)))
  }

  private placeCamera() {
    const radius = this.viewRadius()
    this.fitValue = radius
    const horizontal = radius * Math.sin(CAM_POLAR)
    this.camera.position.set(
      CAM_TARGET.x,
      CAM_TARGET.y + radius * Math.cos(CAM_POLAR),
      CAM_TARGET.z + horizontal,
    )
    this.camera.lookAt(CAM_TARGET)
  }

  private resize() {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (!width || !height) return
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height, false)
    const fit = this.viewRadius()
    if (Math.abs(fit - this.fitValue) > 0.01) {
      const ratio = fit / this.fitValue
      this.fitValue = fit
      const offset = this.camera.position.clone().sub(this.controls.target)
      const scaled = offset.length() * ratio
      if (scaled > CAM_MIN_DISTANCE && scaled < CAM_MAX_DISTANCE) offset.setLength(scaled)
      else offset.setLength(fit)
      this.camera.position.copy(this.controls.target).add(offset)
    }
  }

  private instantiateDisc(color: Connect4Color) {
    if (!this.tokenGeometry) return null
    const group = new THREE.Group()
    const mesh = new THREE.Mesh(this.tokenGeometry, color === 'r' ? this.matRed : this.matYellow)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.raycast = () => {}
    group.add(mesh)
    group.userData.color = color
    return group
  }

  private rebuild(board: Connect4Cell[]) {
    for (const group of this.pieces.values()) this.piecesGroup.remove(group)
    this.pieces.clear()
    this.bounceEvents = []
    this.resetSpill()
    for (let cell = 0; cell < COLS * ROWS; cell += 1) {
      const color = board[cell]
      if (!color) continue
      const group = this.instantiateDisc(color)
      if (!group) continue
      const pos = cellPos(cell)
      group.position.set(pos.x, pos.y, DISC_Z)
      this.piecesGroup.add(group)
      this.pieces.set(cell, group)
    }
    this.initialized = true
  }

  private syncDiscs(board: Connect4Cell[], last: C4Last | null) {
    const cell = last?.cell ?? -1
    const canAnimate =
      this.loaded &&
      last !== null &&
      cell >= 0 &&
      cell < COLS * ROWS &&
      this.boardRef !== null &&
      last.ply === this.shownPly + 1 &&
      !this.pieces.has(cell) &&
      Boolean(board[cell])

    if (canAnimate && last) {
      this.animateDrop(cell, board[cell] as Connect4Color)
    } else if (board !== this.boardRef || !this.initialized) {
      this.rebuild(board)
    } else if (this.loaded && !this.spilling) {
      // Repair any mismatch, such as a reset or an unexpected state jump.
      for (let index = 0; index < COLS * ROWS; index += 1) {
        const color = board[index]
        const existing = this.pieces.get(index)
        if (!color && existing) {
          this.piecesGroup.remove(existing)
          this.pieces.delete(index)
        } else if (color && !existing) {
          const group = this.instantiateDisc(color)
          if (!group) continue
          const pos = cellPos(index)
          group.position.set(pos.x, pos.y, DISC_Z)
          this.piecesGroup.add(group)
          this.pieces.set(index, group)
        }
      }
    }
    this.boardRef = board
    this.shownPly = last ? last.ply : 0
  }

  private animateDrop(cell: number, color: Connect4Color) {
    const group = this.instantiateDisc(color)
    if (!group) return
    const pos = cellPos(cell)
    const startY = 4.15
    const endY = pos.y
    group.position.set(pos.x, startY, DISC_Z)
    this.piecesGroup.add(group)
    this.pieces.set(cell, group)

    // Fall under gravity, then rebound a few times with decreasing height.
    const gravity = 20
    const restitution = 0.38
    const fallTime = Math.sqrt((2 * Math.max(0.01, startY - endY)) / gravity)
    const phases: Array<{ start: number; dur: number; speed: number }> = [
      { start: 0, dur: fallTime, speed: 0 },
    ]
    let speed = gravity * fallTime
    let total = fallTime
    for (let i = 0; i < 5; i += 1) {
      speed *= restitution
      const dur = (2 * speed) / gravity
      if (dur < 0.04) break
      phases.push({ start: total, dur, speed })
      total += dur
    }
    const duration = total + 0.04
    this.lastDropEndsAt = this.elapsed + duration

    // Notify on each impact so the game can play land and bounce sounds.
    const initialSpeed = gravity * fallTime
    this.bounceEvents.push({ at: this.elapsed + fallTime, strength: 1 })
    for (let i = 1; i < phases.length; i += 1) {
      const phase = phases[i]
      const strength = phase.speed / initialSpeed
      if (strength < 0.04) break
      this.bounceEvents.push({ at: this.elapsed + phase.start + phase.dur, strength })
    }

    this.addTween({
      t: 0,
      delay: 0,
      dur: duration,
      step: (k) => {
        const time = k * duration
        const phase = phases.find((entry) => time <= entry.start + entry.dur) ?? phases[phases.length - 1]
        const dt = Math.min(phase.dur, Math.max(0, time - phase.start))
        if (phase.speed === 0) {
          group.position.y = startY - 0.5 * gravity * dt * dt
        } else {
          group.position.y = endY + phase.speed * dt - 0.5 * gravity * dt * dt
        }
      },
      done: () => {
        group.position.set(pos.x, endY, DISC_Z)
      },
    })
  }

  private updateOverlays(state: C4SceneState) {
    if (this.spilling) return
    this.winGroup.clear()
    for (const cell of state.line) {
      if (state.board[cell] == null) continue
      const pos = cellPos(cell)
      const ring = new THREE.Mesh(this.winGeometry, this.winMaterial)
      ring.position.set(pos.x, pos.y, FRONT_Z)
      ring.renderOrder = 14
      this.winGroup.add(ring)
    }

    const lastCell = state.last?.cell ?? -1
    if (lastCell >= 0 && lastCell < COLS * ROWS && state.board[lastCell] != null) {
      const pos = cellPos(lastCell)
      this.lastMesh.position.set(pos.x, pos.y, FRONT_Z)
      this.lastMesh.visible = true
    } else {
      this.lastMesh.visible = false
    }

    if (!state.interactive) {
      this.ghost.visible = false
      this.hoverCol = null
    }
  }

  update(state: C4SceneState) {
    if (this.disposed) return
    this.syncDiscs(state.board, state.last)
    if (!this.spilling) this.updateOverlays(state)
    this.interactive = state.interactive
    this.finished = state.finished
    this.matGhost.color.setHex(state.turn === 'r' ? this.theme.c4Red : this.theme.c4Yellow)
    this.renderer.domElement.style.cursor = state.interactive ? 'grab' : 'default'

    // A draw fills the board with no winning line: release the slider once the
    // last disc has landed, so every token spills out and then shatters.
    const isDraw = state.finished && state.line.length === 0 && state.board.every(Boolean)
    if (isDraw && !this.spillHandled) {
      this.spillHandled = true
      this.spillRequested = true
      this.spillStartAt = Math.max(this.elapsed + 0.15, this.lastDropEndsAt + 0.12)
    }
  }

  private resetSpill() {
    for (const body of this.spillBodies) this.piecesGroup.remove(body.group)
    this.spillBodies = []
    for (const debris of this.debris) this.scene.remove(debris.mesh)
    this.debris = []
    this.spillHandled = false
    this.spillRequested = false
    this.spillTime = 0
    this.spilling = false
    this.spillShattered = false
    this.drawNotified = false
    this.spillStartAt = 0
  }

  private startSpill(board: Connect4Cell[]) {
    this.onSpill?.()
    this.spilling = true
    this.spillTime = 0
    this.spillShattered = false
    this.drawNotified = false
    this.lastMesh.visible = false
    this.winGroup.clear()
    this.bounceEvents = []

    const bodies: SpillBody[] = []
    for (let cell = 0; cell < COLS * ROWS; cell += 1) {
      const color = board[cell]
      if (!color) continue
      const group = this.pieces.get(cell)
      if (!group) continue
      const col = cell % COLS
      const row = Math.floor(cell / COLS)
      const rowFromBottom = ROWS - 1 - row
      const colDelay = Math.abs(Math.sin(col * 12.9898 + 4.1414)) * 0.06
      const yaw = Math.random() * Math.PI * 2
      bodies.push({
        group,
        color,
        col,
        releaseAt: colDelay + rowFromBottom * 0.03,
        released: false,
        exiting: false,
        startVy: -(0.4 + rowFromBottom * 0.9),
        shattered: false,
        shatterAt: 0,
        vel: new THREE.Vector3(),
        axis: new THREE.Vector3(0, 0, 1),
        spin: 0,
        flat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, yaw, 0, 'YXZ')),
      })
    }
    this.pieces.clear()
    this.spillBodies = bodies
  }

  private stepSpill(dt: number) {
    this.spillTime += dt
    const gravity = 20
    const subSteps = 2
    const h = dt / subSteps

    for (let step = 0; step < subSteps; step += 1) {
      for (const body of this.spillBodies) {
        if (body.shattered) continue
        if (!body.released) {
          if (this.spillTime < body.releaseAt) continue
          body.released = true
          body.exiting = false
          // Higher tokens start a little faster, so they catch the ones below.
          body.vel.set(0, body.startVy, 0)
        }

        const pos = body.group.position
        if (!body.exiting) {
          // Still inside the board: fall straight down the column channel,
          // behind the front plate, with no side or forward motion.
          body.vel.y -= gravity * h
          pos.x = colX(body.col)
          pos.z = DISC_Z
          pos.y += body.vel.y * h
          if (pos.y <= EXIT_Y) {
            pos.y = EXIT_Y
            body.exiting = true
            const down = Math.abs(body.vel.y)
            body.vel.set(
              (Math.random() - 0.5) * 0.9,
              -Math.max(1.4, down * 0.55),
              1.2 + Math.random() * 0.9 + down * 0.05,
            )
            body.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
            if (body.axis.lengthSq() < 1e-4) body.axis.set(1, 0, 0)
            body.axis.normalize()
            body.spin = 4 + Math.random() * 7
          }
          continue
        }

        body.vel.y -= gravity * h
        pos.addScaledVector(body.vel, h)

        if (pos.y <= REST_Y) {
          pos.y = REST_Y
          if (body.vel.y < 0) {
            const impact = -body.vel.y
            body.vel.y = impact > 0.45 ? impact * 0.36 : 0
            if (impact > 0.45) {
              body.vel.x *= 0.85
              body.vel.z *= 0.85
              body.spin *= 0.7
            }
          }
          const friction = Math.exp(-h * 3.5)
          body.vel.x *= friction
          body.vel.z *= friction
          body.spin *= Math.exp(-h * 6)
          if (Math.abs(body.vel.y) < 0.05) body.vel.y = 0
          body.group.quaternion.slerp(body.flat, Math.min(1, h * 10))
        } else if (body.spin > 0.01) {
          body.group.rotateOnWorldAxis(body.axis, body.spin * h)
        }

        // Soft walls around the spill area in front of the stand.
        if (pos.x > 4.05) {
          pos.x = 4.05
          body.vel.x = -Math.abs(body.vel.x) * 0.3
        } else if (pos.x < -4.05) {
          pos.x = -4.05
          body.vel.x = Math.abs(body.vel.x) * 0.3
        }
        if (pos.z > 2.8) {
          pos.z = 2.8
          body.vel.z = -Math.abs(body.vel.z) * 0.3
        } else if (pos.z < SPEW_Z_MIN) {
          pos.z = SPEW_Z_MIN
          body.vel.z = Math.max(body.vel.z, 0.25)
        }
      }

      // Tokens still inside the board share a column channel. They stack on
      // each other and pass on momentum while they fall to the bottom.
      const columns: Array<SpillBody[] | undefined> = []
      for (const body of this.spillBodies) {
        if (!body.released || body.exiting || body.shattered) continue
        const list = columns[body.col] ?? (columns[body.col] = [])
        list.push(body)
      }
      const contact = TOKEN_RADIUS * 2
      for (const column of columns) {
        if (!column) continue
        column.sort((a, b) => a.group.position.y - b.group.position.y)
        for (let pass = 0; pass < 2; pass += 1) {
          for (let i = 1; i < column.length; i += 1) {
            const lower = column[i - 1]
            const upper = column[i]
            const gap = upper.group.position.y - lower.group.position.y
            if (gap >= contact) continue
            const overlap = contact - gap
            upper.group.position.y += overlap * 0.5
            lower.group.position.y -= overlap * 0.5
            if (lower.group.position.y < EXIT_Y) lower.group.position.y = EXIT_Y
            const rel = upper.vel.y - lower.vel.y
            if (rel < 0) {
              const impulse = -(1 + 0.12) * rel * 0.5
              upper.vel.y += impulse
              lower.vel.y -= impulse
            }
          }
        }
      }

      // Simple horizontal collisions between tokens.
      const minDist = TOKEN_RADIUS * 2.05
      const list = this.spillBodies
      for (let i = 0; i < list.length; i += 1) {
        const a = list[i]
        if (!a.exiting || a.shattered) continue
        for (let j = i + 1; j < list.length; j += 1) {
          const b = list[j]
          if (!b.exiting || b.shattered) continue
          const pa = a.group.position
          const pb = b.group.position
          if (Math.abs(pa.y - pb.y) > 0.65) continue
          let dx = pa.x - pb.x
          let dz = pa.z - pb.z
          let dist = Math.hypot(dx, dz)
          if (dist >= minDist) continue
          if (dist < 1e-4) {
            dx = Math.random() - 0.5
            dz = Math.random() - 0.5
            dist = Math.hypot(dx, dz) || 1
          }
          const nx = dx / dist
          const nz = dz / dist
          const push = (minDist - dist) / 2
          pa.x += nx * push
          pa.z += nz * push
          pb.x -= nx * push
          pb.z -= nz * push
          const rvx = a.vel.x - b.vel.x
          const rvz = a.vel.z - b.vel.z
          const vn = rvx * nx + rvz * nz
          if (vn < 0) {
            const impulse = -(1 + 0.15) * vn * 0.5
            a.vel.x += nx * impulse
            a.vel.z += nz * impulse
            b.vel.x -= nx * impulse
            b.vel.z -= nz * impulse
          }
        }
      }
    }

    if (!this.spillShattered) {
      const settled = this.spillBodies.every(
        (body) =>
          body.shattered ||
          (body.exiting &&
            body.group.position.y <= REST_Y + 0.02 &&
            body.vel.lengthSq() < 0.004 &&
            body.group.quaternion.angleTo(body.flat) < 0.08),
      )
      if ((settled && this.spillTime > 0.8) || this.spillTime > 5.5) this.beginShatter()
    } else {
      for (const body of this.spillBodies) {
        if (!body.shattered && this.elapsed >= body.shatterAt) this.explodeToken(body)
      }
    }
  }

  private beginShatter() {
    this.spillShattered = true
    const order = this.spillBodies.slice()
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      const temp = order[i]
      order[i] = order[j]
      order[j] = temp
    }
    order.forEach((body, index) => {
      body.shatterAt = this.elapsed + index * 0.016
    })
  }

  private buildTokenShards(): ShardData[] {
    if (this.tokenShards) return this.tokenShards
    const geometry = this.tokenGeometry
    if (!geometry) return []
    const positions = geometry.attributes.position
    const normals = geometry.attributes.normal
    const index = geometry.index
    const count = index ? index.count : positions.count
    const sectors = 8
    const buckets: number[][][] = Array.from({ length: sectors }, () => [])
    for (let t = 0; t < count; t += 3) {
      const indices = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k))
      const cx = (positions.getX(indices[0]) + positions.getX(indices[1]) + positions.getX(indices[2])) / 3
      const cy = (positions.getY(indices[0]) + positions.getY(indices[1]) + positions.getY(indices[2])) / 3
      const angle = Math.atan2(cy, cx)
      const sector = Math.min(sectors - 1, Math.floor(((angle + Math.PI) / (Math.PI * 2)) * sectors))
      for (const vi of indices) {
        buckets[sector].push([
          positions.getX(vi),
          positions.getY(vi),
          positions.getZ(vi),
          normals ? normals.getX(vi) : 0,
          normals ? normals.getY(vi) : 0,
          normals ? normals.getZ(vi) : 1,
        ])
      }
    }
    const shards: ShardData[] = []
    for (const bucket of buckets) {
      if (bucket.length < 3) continue
      const center = new THREE.Vector3()
      for (const v of bucket) center.add(new THREE.Vector3(v[0], v[1], v[2]))
      center.multiplyScalar(1 / bucket.length)
      const p = new Float32Array(bucket.length * 3)
      const n = new Float32Array(bucket.length * 3)
      bucket.forEach((v, i) => {
        p[i * 3] = v[0] - center.x
        p[i * 3 + 1] = v[1] - center.y
        p[i * 3 + 2] = v[2] - center.z
        n[i * 3] = v[3]
        n[i * 3 + 1] = v[4]
        n[i * 3 + 2] = v[5]
      })
      const shard = new THREE.BufferGeometry()
      shard.setAttribute('position', new THREE.BufferAttribute(p, 3))
      shard.setAttribute('normal', new THREE.BufferAttribute(n, 3))
      shard.computeBoundingSphere()
      shards.push({ geometry: shard, center })
    }
    this.tokenShards = shards
    return shards
  }

  private explodeToken(body: SpillBody) {
    body.shattered = true
    const group = body.group
    const origin = group.position.clone()
    const quat = group.quaternion.clone()
    const material = body.color === 'r' ? this.matRed : this.matYellow
    this.piecesGroup.remove(group)

    for (const shard of this.buildTokenShards()) {
      const mesh = new THREE.Mesh(shard.geometry, material)
      mesh.castShadow = true
      const offset = shard.center.clone().applyQuaternion(quat)
      mesh.position.copy(origin).add(offset)
      mesh.quaternion.copy(quat)
      const push = new THREE.Vector3(offset.x, offset.y, 0)
      if (push.lengthSq() < 1e-6) push.set(Math.random() - 0.5, 0.5, 0)
      push.normalize().multiplyScalar(1.0 + Math.random() * 2.2)
      const vel = new THREE.Vector3(
        push.x + (Math.random() - 0.5) * 0.6 + body.vel.x * 0.4,
        1.1 + Math.random() * 2.5,
        push.z + (Math.random() - 0.5) * 0.6 + body.vel.z * 0.4,
      )
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      if (axis.lengthSq() < 1e-6) axis.set(0, 1, 0)
      axis.normalize()
      this.addDebris(mesh, vel, axis, 5 + Math.random() * 15, 0.8 + Math.random() * 0.35, 1)
    }

    for (let i = 0; i < 3; i += 1) {
      const spark = new THREE.Mesh(this.sparkGeometry, this.sparkMaterial)
      spark.position.copy(origin)
      spark.position.x += (Math.random() - 0.5) * 0.3
      spark.position.y += Math.random() * 0.25
      spark.position.z += (Math.random() - 0.5) * 0.3
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.25, Math.random() - 0.5).normalize()
      const vel = dir.multiplyScalar(2.2 + Math.random() * 3)
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      if (axis.lengthSq() < 1e-6) axis.set(0, 1, 0)
      axis.normalize()
      const base = 0.7 + Math.random() * 0.9
      spark.scale.setScalar(base)
      this.addDebris(spark, vel, axis, 10 + Math.random() * 20, 0.4 + Math.random() * 0.3, base)
    }
  }

  private addDebris(
    mesh: THREE.Mesh,
    vel: THREE.Vector3,
    axis: THREE.Vector3,
    spin: number,
    life: number,
    baseScale: number,
  ) {
    this.scene.add(mesh)
    this.debris.push({ mesh, vel, axis, spin, age: 0, life, baseScale, restY: FLOOR_Y + 0.045 })
  }

  private stepDebris(dt: number) {
    for (let i = this.debris.length - 1; i >= 0; i -= 1) {
      const piece = this.debris[i]
      piece.age += dt
      if (piece.age >= piece.life) {
        this.scene.remove(piece.mesh)
        this.debris.splice(i, 1)
        continue
      }
      piece.vel.y -= 11 * dt
      piece.mesh.position.addScaledVector(piece.vel, dt)
      if (piece.mesh.position.y < piece.restY && piece.vel.y < 0) {
        piece.mesh.position.y = piece.restY
        piece.vel.y = -piece.vel.y * 0.36
        piece.vel.x *= 0.72
        piece.vel.z *= 0.72
        piece.spin *= 0.65
        if (piece.vel.y < 0.4) piece.vel.y = 0
      }
      piece.mesh.rotateOnWorldAxis(piece.axis, piece.spin * dt)
      const left = piece.life - piece.age
      if (left < 0.26) {
        piece.mesh.scale.setScalar(piece.baseScale * Math.max(0.001, left / 0.26))
      }
    }
  }

  private pointerToColumn(event: PointerEvent): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    const hits = this.raycaster.intersectObject(this.boardPlane, false)
    if (!hits.length) return null
    const col = Math.floor(hits[0].point.x / PITCH_X + COLS / 2)
    if (col < 0 || col >= COLS) return null
    return col
  }

  private columnFull(col: number) {
    const board = this.boardRef
    if (!board) return true
    return board[col] != null
  }

  private handlePointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    this.pointerDown = { x: event.clientX, y: event.clientY }
  }

  private handlePointerUp = (event: PointerEvent) => {
    const down = this.pointerDown
    this.pointerDown = null
    if (!down || event.button !== 0) return
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 7) return
    if (!this.interactive || !this.loaded) return
    const col = this.pointerToColumn(event)
    if (col === null || this.columnFull(col)) return
    this.onColumn(col)
  }

  private handlePointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return
    if (this.pointerDown) {
      this.ghost.visible = false
      this.hoverCol = null
      return
    }
    const col = this.interactive && this.loaded ? this.pointerToColumn(event) : null
    if (col === null || this.columnFull(col)) {
      this.ghost.visible = false
      this.hoverCol = null
      this.renderer.domElement.style.cursor = this.interactive ? 'grab' : 'default'
      return
    }
    if (col !== this.hoverCol) {
      this.ghost.position.set(colX(col), GHOST_Y, DISC_Z)
      this.hoverCol = col
    }
    this.ghost.visible = true
    this.renderer.domElement.style.cursor = 'pointer'
  }

  private handlePointerLeave = () => {
    this.ghost.visible = false
    this.hoverCol = null
    this.pointerDown = null
  }

  private addTween(tween: Tween) {
    this.tweens.push(tween)
  }

  private tick = () => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.tick)
    const now = performance.now()
    const dt = Math.min((now - this.lastTime) / 1000, 0.05)
    this.lastTime = now
    this.elapsed += dt
    const time = this.elapsed

    this.controls.update()

    for (let i = this.tweens.length - 1; i >= 0; i -= 1) {
      const tween = this.tweens[i]
      tween.t += dt
      if (tween.t < tween.delay) continue
      const k = Math.min(1, (tween.t - tween.delay) / tween.dur)
      tween.step(k)
      if (k >= 1) {
        this.tweens.splice(i, 1)
        tween.done?.()
      }
    }

    while (this.bounceEvents.length && this.elapsed >= this.bounceEvents[0].at) {
      const event = this.bounceEvents.shift()
      if (event) this.onBounce?.(event.strength)
    }

    if (this.spillRequested && !this.spilling && this.elapsed >= this.spillStartAt) {
      this.spillRequested = false
      if (this.boardRef) this.startSpill(this.boardRef)
    }
    if (this.spilling) this.stepSpill(dt)
    if (this.debris.length) this.stepDebris(dt)
    if (
      this.spilling &&
      !this.drawNotified &&
      this.spillShattered &&
      this.spillBodies.every((body) => body.shattered) &&
      this.debris.length === 0
    ) {
      this.drawNotified = true
      this.onDrawDone?.()
    }

    if (this.winGroup.children.length) {
      this.winMaterial.opacity = 0.6 + Math.sin(time * 4.2) * 0.32
    }

    if (this.ghost.visible) {
      this.ghost.position.y = GHOST_Y + Math.sin(time * 3) * 0.015
    }

    if (this.finished) {
      this.ghost.visible = false
    }

    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.resizeObserver.disconnect()
    const el = this.renderer.domElement
    el.removeEventListener('pointerdown', this.handlePointerDown)
    el.removeEventListener('pointerup', this.handlePointerUp)
    el.removeEventListener('pointermove', this.handlePointerMove)
    el.removeEventListener('pointerleave', this.handlePointerLeave)
    this.controls.dispose()

    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry?.dispose()
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const material of materials) {
        if (material) material.dispose()
      }
    })
    this.tokenGeometry?.dispose()
    for (const shard of this.tokenShards ?? []) shard.geometry.dispose()
    this.tokenShards = null
    this.sparkGeometry.dispose()
    this.sparkMaterial.dispose()
    this.matBoard.dispose()
    this.matRed.dispose()
    this.matYellow.dispose()
    this.matGhost.dispose()
    this.winGeometry.dispose()
    this.winMaterial.dispose()
    this.lastGeometry.dispose()
    this.lastMaterial.dispose()
    this.spillBodies = []
    this.debris = []
    this.pieces.clear()
    this.tweens = []
    this.bounceEvents = []

    this.renderer.dispose()
    this.renderer.forceContextLoss()
    el.remove()
  }
}
