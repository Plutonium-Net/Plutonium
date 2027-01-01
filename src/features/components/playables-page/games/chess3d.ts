import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { fileOf, rankOf, type Board, type Color, type PieceType } from '@/features/lib/playables/chess'
import { gameTheme, rgba } from './game-theme'

export type SceneTarget = { to: number; capture: boolean }

export type SceneLast = {
  from: number
  to: number
  ply: number
  captured: number | null
  promotion: PieceType | null
}

export type SceneState = {
  board: Board
  flipped: boolean
  selected: number | null
  targets: SceneTarget[]
  last: SceneLast | null
  checkSquare: number
  interactive: boolean
  finished: boolean
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const CAM_RADIUS = 17.6
const CAM_POLAR = 0.62
const CAM_MIN_DISTANCE = 16.8
const CAM_MAX_DISTANCE = 23
const CAM_SWING = 0.1
const CAM_TARGET = new THREE.Vector3(0, 0.12, 0.2)


const PIECE_TYPES: PieceType[] = ['p', 'r', 'n', 'b', 'q', 'k']
const MODEL_DIR = 'models/chess/'
const MODEL_FILES: Record<PieceType, string> = {
  p: 'pawn.stl',
  r: 'rook.stl',
  n: 'knight.stl',
  b: 'bishop.stl',
  q: 'queen.stl',
  k: 'king.stl',
}
// Longest base side, in square widths. All pieces share one scale so their
// real relative heights stay the same.
const MODEL_BASE = 0.72
// Extra turn to face the knight the right way (radians). The model faces +z.
const MODEL_TURN: Partial<Record<PieceType, number>> = { n: Math.PI }

type Tween = {
  t: number
  delay: number
  dur: number
  step: (k: number) => void
  done?: () => void
}

type ShardData = {
  geometry: THREE.BufferGeometry
  center: THREE.Vector3
}

type Debris = {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  axis: THREE.Vector3
  spin: number
  age: number
  life: number
  baseScale: number
}

function easeOutCubic(k: number) {
  return 1 - Math.pow(1 - k, 3)
}

function easeInOutCubic(k: number) {
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
}

/** World position of a square. White's back rank (rank 1) sits at the near side (+z). */
function squarePos(sq: number) {
  return { x: fileOf(sq) - 3.5, z: rankOf(sq) - 3.5 }
}

function lathe(points: number[][], segments = 32) {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  )
}

/** Light click target that follows the outline of a model: one ring per height band. */
function buildPickGeometry(geometry: THREE.BufferGeometry) {
  geometry.computeBoundingBox()
  const height = geometry.boundingBox?.max.y || 1
  const bands = 10
  const radii = new Array<number>(bands).fill(0)
  const positions = geometry.attributes.position
  for (let i = 0; i < positions.count; i += 1) {
    const y = positions.getY(i)
    const band = Math.min(bands - 1, Math.max(0, Math.floor((y / height) * bands)))
    const radius = Math.hypot(positions.getX(i), positions.getZ(i))
    if (radius > radii[band]) radii[band] = radius
  }
  for (let i = 1; i < bands; i += 1) {
    if (!radii[i]) radii[i] = radii[i - 1]
  }
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(radii[0] || 0.2, 0),
  ]
  for (let i = 0; i < bands; i += 1) {
    points.push(new THREE.Vector2(radii[i] || 0.2, ((i + 0.5) / bands) * height))
  }
  points.push(new THREE.Vector2(0, height))
  return new THREE.LatheGeometry(points, 12)
}

function buildTemplates(material: THREE.Material): Record<PieceType, THREE.Group> {
  const part = (geometry: THREE.BufferGeometry, y = 0, z = 0, x = 0) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    return mesh
  }

  const group = (...meshes: THREE.Mesh[]) => {
    const next = new THREE.Group()
    for (const mesh of meshes) next.add(mesh)
    return next
  }

  const sphere = (radius: number, y: number, x = 0, z = 0) =>
    part(new THREE.SphereGeometry(radius, 28, 20), y, z, x)

  // Pawn
  const pawn = group(
    part(
      lathe([
        [0, 0], [0.26, 0], [0.27, 0.035], [0.235, 0.07], [0.17, 0.095], [0.115, 0.14],
        [0.10, 0.30], [0.15, 0.33], [0.17, 0.355], [0.145, 0.385], [0.105, 0.40],
        [0.15, 0.43], [0.175, 0.48], [0.17, 0.535], [0.13, 0.585], [0.07, 0.62], [0, 0.63],
      ]),
    ),
  )

  // Rook
  const rookParts: THREE.Mesh[] = [
    part(
      lathe([
        [0, 0], [0.27, 0], [0.28, 0.035], [0.245, 0.07], [0.18, 0.10], [0.16, 0.14],
        [0.15, 0.30], [0.165, 0.42], [0.185, 0.475], [0.23, 0.49], [0.235, 0.565], [0, 0.565],
      ]),
    ),
  ]
  for (let i = 0; i < 5; i += 1) {
    const angle = (i / 5) * Math.PI * 2
    const merlon = part(new THREE.BoxGeometry(0.115, 0.115, 0.1), 0.615, 0, 0)
    merlon.position.x = Math.sin(angle) * 0.165
    merlon.position.z = Math.cos(angle) * 0.165
    merlon.rotation.y = angle
    rookParts.push(merlon)
  }
  const rook = group(...rookParts)

  // Bishop
  const bishop = group(
    part(
      lathe([
        [0, 0], [0.26, 0], [0.27, 0.035], [0.235, 0.07], [0.17, 0.095], [0.115, 0.14],
        [0.095, 0.30], [0.13, 0.36], [0.16, 0.40], [0.14, 0.43], [0.10, 0.45],
        [0.115, 0.49], [0.13, 0.54], [0.11, 0.60], [0.06, 0.65], [0, 0.66],
      ]),
    ),
    sphere(0.13, 0.70),
    sphere(0.045, 0.835),
  )

  // Knight: lathe base plus an extruded horse-head silhouette.
  const headShape = new THREE.Shape()
  headShape.moveTo(-0.2, 0)
  headShape.lineTo(0.16, 0)
  headShape.lineTo(0.13, 0.1)
  headShape.quadraticCurveTo(0.25, 0.13, 0.3, 0.22)
  headShape.lineTo(0.32, 0.29)
  headShape.quadraticCurveTo(0.32, 0.35, 0.24, 0.35)
  headShape.lineTo(0.13, 0.33)
  headShape.lineTo(0.16, 0.47)
  headShape.lineTo(0.05, 0.39)
  headShape.lineTo(0, 0.5)
  headShape.lineTo(-0.05, 0.36)
  headShape.quadraticCurveTo(-0.16, 0.34, -0.24, 0.17)
  headShape.lineTo(-0.22, 0.06)
  headShape.closePath()
  const headGeometry = new THREE.ExtrudeGeometry(headShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.03,
    bevelSegments: 2,
    curveSegments: 10,
  })
  headGeometry.translate(-0.02, 0, -0.08)
  const knight = group(
    part(
      lathe([
        [0, 0], [0.27, 0], [0.28, 0.035], [0.245, 0.07], [0.18, 0.10], [0.15, 0.15],
        [0.15, 0.24], [0.19, 0.28], [0.2, 0.31], [0, 0.31],
      ]),
    ),
    part(headGeometry, 0.27),
  )

  // Queen
  const queenParts: THREE.Mesh[] = [
    part(
      lathe([
        [0, 0], [0.28, 0], [0.29, 0.035], [0.25, 0.075], [0.18, 0.10], [0.12, 0.15],
        [0.10, 0.34], [0.14, 0.40], [0.17, 0.44], [0.14, 0.47], [0.10, 0.49],
        [0.14, 0.54], [0.20, 0.62], [0.24, 0.66], [0.24, 0.69], [0, 0.69],
      ]),
    ),
    sphere(0.085, 0.79),
    sphere(0.035, 0.875),
  ]
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2
    const bead = sphere(0.045, 0.735, Math.sin(angle) * 0.205, Math.cos(angle) * 0.205)
    queenParts.push(bead)
  }
  const queen = group(...queenParts)

  // King
  const king = group(
    part(
      lathe([
        [0, 0], [0.28, 0], [0.29, 0.035], [0.25, 0.075], [0.18, 0.10], [0.12, 0.15],
        [0.10, 0.36], [0.14, 0.42], [0.17, 0.46], [0.14, 0.50], [0.10, 0.52],
        [0.15, 0.57], [0.21, 0.64], [0.24, 0.67], [0.24, 0.70], [0, 0.70],
      ]),
    ),
    part(new THREE.BoxGeometry(0.075, 0.27, 0.075), 0.83),
    part(new THREE.BoxGeometry(0.19, 0.075, 0.075), 0.855),
  )

  return { p: pawn, r: rook, b: bishop, n: knight, q: queen, k: king }
}

export class ChessScene {
  private container: HTMLElement
  private onSquare: (sq: number) => void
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
  private matWhite: THREE.MeshPhysicalMaterial
  private matBlack: THREE.MeshPhysicalMaterial
  private templates: Record<PieceType, THREE.Group>
  private pickGeometry: THREE.CylinderGeometry
  private pickMaterial: THREE.MeshBasicMaterial
  private pickGeometries = new Map<PieceType, THREE.BufferGeometry>()
  private shardCache = new Map<PieceType, ShardData[]>()
  private debris: Debris[] = []
  private sparkGeometry: THREE.OctahedronGeometry
  private sparkMaterial: THREE.MeshBasicMaterial

  private piecesGroup = new THREE.Group()
  private pieces = new Map<number, THREE.Group>()
  private targetsGroup = new THREE.Group()
  private boardPlane: THREE.Mesh

  private selectionMesh: THREE.Mesh
  private hoverMesh: THREE.Mesh
  private lastMeshes: [THREE.Mesh, THREE.Mesh]
  private checkMesh: THREE.Mesh
  private checkMaterial: THREE.MeshBasicMaterial

  private dotGeometry: THREE.BufferGeometry
  private ringGeometry: THREE.BufferGeometry
  private matTargetDot: THREE.MeshBasicMaterial
  private matTargetRing: THREE.MeshBasicMaterial

  private tweens: Tween[] = []
  private fitValue = CAM_RADIUS
  private boardRef: Board | null = null
  private shownPly = 0
  private flipped = false
  private interactive = false
  private finished = false
  private hoverSquare: number | null = null
  private pointerDown: { x: number; y: number } | null = null
  private flipTween: {
    t: number
    startAz: number
    endAz: number
    radius: number
    polar: number
  } | null = null
  private textures: THREE.Texture[] = []
  private disposed = false

  constructor(container: HTMLElement, options: { onSquare: (sq: number) => void }) {
    this.container = container
    this.onSquare = options.onSquare

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.2
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.className = 'chess__canvas'
    this.renderer.domElement.setAttribute('aria-hidden', 'true')
    container.appendChild(this.renderer.domElement)

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 120)
    this.placeCamera(false)
    this.camera.lookAt(CAM_TARGET)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.target.copy(CAM_TARGET)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.enablePan = false
    this.controls.rotateSpeed = 0.5
    this.controls.zoomSpeed = 0.6
    this.controls.minDistance = CAM_MIN_DISTANCE
    this.controls.maxDistance = CAM_MAX_DISTANCE
    this.controls.minPolarAngle = 0.45
    this.controls.maxPolarAngle = 1.05
    this.controls.minAzimuthAngle = -CAM_SWING
    this.controls.maxAzimuthAngle = CAM_SWING
    this.controls.update()

    // Materials
    this.matWhite = new THREE.MeshPhysicalMaterial({
      color: this.theme.pieceLight,
      roughness: 0.36,
      metalness: 0.04,
      clearcoat: 0.45,
      clearcoatRoughness: 0.35,
    })
    this.matBlack = new THREE.MeshPhysicalMaterial({
      color: this.theme.pieceDark,
      roughness: 0.3,
      metalness: 0.12,
      clearcoat: 0.75,
      clearcoatRoughness: 0.22,
    })
    this.templates = buildTemplates(this.matWhite)

    // Cheap click target around each piece: one unit cylinder scaled to the
    // piece bounds. STL meshes skip raycasts so hover stays fast.
    this.pickGeometry = new THREE.CylinderGeometry(1, 1, 1, 12)
    this.pickGeometry.translate(0, 0.5, 0)
    this.pickMaterial = new THREE.MeshBasicMaterial({ visible: false })
    this.sparkGeometry = new THREE.OctahedronGeometry(0.04, 0)
    this.sparkMaterial = new THREE.MeshBasicMaterial({ color: this.theme.mark })
    this.applyTemplateBounds()
    void this.loadModels()

    this.buildBoard()
    this.buildLights()

    // Overlays
    this.selectionMesh = this.makeOverlay(this.overlayTexture('selection'), 1, 0.052)
    this.hoverMesh = this.makeOverlay(this.overlayTexture('hover'), 1, 0.06)
    this.hoverMesh.visible = false
    const lastMatTemplate = new THREE.MeshBasicMaterial({
      color: this.theme.mark,
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
    })
    const lastGeo = new THREE.PlaneGeometry(0.985, 0.985)
    lastGeo.rotateX(-Math.PI / 2)
    const makeLast = () => {
      const mesh = new THREE.Mesh(lastGeo, lastMatTemplate)
      mesh.position.y = 0.03
      mesh.renderOrder = 8
      mesh.visible = false
      this.scene.add(mesh)
      return mesh
    }
    this.lastMeshes = [makeLast(), makeLast()]

    this.checkMaterial = new THREE.MeshBasicMaterial({
      map: this.overlayTexture('check'),
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    })
    this.checkMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), this.checkMaterial)
    this.checkMesh.geometry.rotateX(-Math.PI / 2)
    this.checkMesh.position.y = 0.04
    this.checkMesh.renderOrder = 9
    this.checkMesh.visible = false
    this.scene.add(this.checkMesh)

    this.dotGeometry = new THREE.CircleGeometry(0.11, 28)
    this.dotGeometry.rotateX(-Math.PI / 2)
    this.ringGeometry = new THREE.RingGeometry(0.33, 0.42, 40)
    this.ringGeometry.rotateX(-Math.PI / 2)
    this.matTargetDot = new THREE.MeshBasicMaterial({
      color: this.theme.mark,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    })
    this.matTargetRing = new THREE.MeshBasicMaterial({
      color: this.theme.mark,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
    this.scene.add(this.targetsGroup)

    // Hidden raycast plane across the 8x8 squares.
    const planeGeo = new THREE.PlaneGeometry(8, 8)
    planeGeo.rotateX(-Math.PI / 2)
    this.boardPlane = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({ visible: false }),
    )
    this.boardPlane.position.y = 0.01
    this.scene.add(this.boardPlane)

    // Events
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown)
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp)
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove)
    this.renderer.domElement.addEventListener('pointerleave', this.handlePointerLeave)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()

    this.raf = requestAnimationFrame(this.tick)
  }

  private overlayTexture(kind: 'selection' | 'hover' | 'check') {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.clearRect(0, 0, size, size)
      const mark = this.theme.mark
      if (kind === 'selection') {
        ctx.fillStyle = rgba(mark, 0.13)
        ctx.fillRect(10, 10, size - 20, size - 20)
        ctx.strokeStyle = rgba(mark, 1)
        ctx.lineWidth = 15
        this.roundRect(ctx, 12, 12, size - 24, size - 24, 22)
        ctx.stroke()
      } else if (kind === 'hover') {
        ctx.strokeStyle = rgba(mark, 0.55)
        ctx.lineWidth = 9
        this.roundRect(ctx, 10, 10, size - 20, size - 20, 20)
        ctx.stroke()
      } else {
        const gradient = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2)
        gradient.addColorStop(0, rgba(mark, 0.75))
        gradient.addColorStop(0.55, rgba(mark, 0.32))
        gradient.addColorStop(1, rgba(mark, 0))
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, size, size)
      }
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    this.textures.push(texture)
    return texture
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
  ) {
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.lineTo(x + w - radius, y)
    ctx.arcTo(x + w, y, x + w, y + radius, radius)
    ctx.lineTo(x + w, y + h - radius)
    ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
    ctx.lineTo(x + radius, y + h)
    ctx.arcTo(x, y + h, x, y + h - radius, radius)
    ctx.lineTo(x, y + radius)
    ctx.arcTo(x, y, x + radius, y, radius)
    ctx.closePath()
  }

  private makeOverlay(map: THREE.Texture, scale: number, y: number) {
    const material = new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(scale, scale), material)
    mesh.geometry.rotateX(-Math.PI / 2)
    mesh.position.y = y
    mesh.renderOrder = 11
    mesh.visible = false
    this.scene.add(mesh)
    return mesh
  }

  private buildBoard() {
    const frameMat = new THREE.MeshStandardMaterial({ color: this.theme.boardFrame, roughness: 0.62, metalness: 0.2 })
    const lightMat = new THREE.MeshStandardMaterial({ color: this.theme.boardLight, roughness: 0.84, metalness: 0.02 })
    const darkMat = new THREE.MeshStandardMaterial({ color: this.theme.boardDark, roughness: 0.84, metalness: 0.02 })
    const underMat = new THREE.MeshStandardMaterial({ color: this.theme.boardUnder, roughness: 1 })

    const frameWidth = 9.3
    const border = 0.65
    const depth = 0.42
    const centerY = -depth / 2

    const addBox = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      material: THREE.Material,
      receive = true,
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
      mesh.position.set(x, y, z)
      mesh.receiveShadow = receive
      mesh.castShadow = true
      this.scene.add(mesh)
      return mesh
    }

    // Frame: four border bars, flush with the top of the squares.
    addBox(frameWidth, depth, border, 0, centerY, 4 + border / 2, frameMat)
    addBox(frameWidth, depth, border, 0, centerY, -(4 + border / 2), frameMat)
    addBox(border, depth, 8, 4 + border / 2, centerY, 0, frameMat)
    addBox(border, depth, 8, -(4 + border / 2), centerY, 0, frameMat)

    // Dark underlay between the squares.
    addBox(8, 0.36, 8, 0, -0.2, 0, underMat, true)

    // Squares.
    const squareGeo = new THREE.BoxGeometry(0.975, 0.08, 0.975)
    for (let sq = 0; sq < 64; sq += 1) {
      const file = fileOf(sq)
      const rank = rankOf(sq)
      const mesh = new THREE.Mesh(squareGeo, (file + rank) % 2 === 0 ? lightMat : darkMat)
      const pos = squarePos(sq)
      mesh.position.set(pos.x, -0.04, pos.z)
      mesh.receiveShadow = true
      this.scene.add(mesh)
    }

    // Rim line around the outer frame.
    const rimMat = new THREE.MeshStandardMaterial({ color: this.theme.boardRim, roughness: 0.5, metalness: 0.35 })
    addBox(frameWidth + 0.06, 0.045, frameWidth + 0.06, 0, -depth + 0.02, 0, rimMat, false)

    // Coordinate labels on both long edges, turned to read from each side.
    const labelGeo = new THREE.PlaneGeometry(0.34, 0.34)
    labelGeo.rotateX(-Math.PI / 2)
    for (let i = 0; i < 8; i += 1) {
      const fileLabel = this.makeLabel(FILES[i], labelGeo)
      fileLabel.position.set(i - 3.5, 0.005, 4.315)
      const fileLabelBack = this.makeLabel(FILES[i], labelGeo)
      fileLabelBack.position.set(i - 3.5, 0.005, -4.315)
      fileLabelBack.rotation.y = Math.PI
      const rankLabel = this.makeLabel(String(8 - i), labelGeo)
      rankLabel.position.set(-4.315, 0.005, i - 3.5)
      const rankLabelBack = this.makeLabel(String(8 - i), labelGeo)
      rankLabelBack.position.set(4.315, 0.005, i - 3.5)
      rankLabelBack.rotation.y = Math.PI
    }

    // Soft ground shadow under the board.
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(48, 48),
      new THREE.ShadowMaterial({ opacity: 0.42 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.43
    floor.receiveShadow = true
    this.scene.add(floor)

    this.scene.add(this.piecesGroup)
  }

  private makeLabel(char: string, geometry: THREE.BufferGeometry) {
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 96
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.clearRect(0, 0, 96, 96)
      ctx.fillStyle = rgba(this.theme.boardLabel, 1)
      ctx.font = '600 58px ui-sans-serif, system-ui, -apple-system, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(char, 48, 52)
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    this.textures.push(texture)
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      alphaTest: 0.04,
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.renderOrder = 2
    this.scene.add(mesh)
    return mesh
  }

  private buildLights() {
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x0b0b0b, 0.75)
    this.scene.add(hemisphere)

    const key = new THREE.DirectionalLight(0xffffff, 3.2)
    key.position.set(6, 14, 9)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.camera.left = -7.5
    key.shadow.camera.right = 7.5
    key.shadow.camera.top = 7.5
    key.shadow.camera.bottom = -7.5
    key.shadow.camera.near = 1
    key.shadow.camera.far = 40
    key.shadow.bias = -0.0006
    key.shadow.radius = 3
    this.scene.add(key)

    const fill = new THREE.DirectionalLight(0xffffff, 0.8)
    fill.position.set(-8, 7, 5)
    this.scene.add(fill)

    const rim = new THREE.DirectionalLight(0xffffff, 1.8)
    rim.position.set(-4, 6, -9)
    this.scene.add(rim)
  }

  /** Camera distance that keeps the board clear of the floating side cards. */
  private viewRadius() {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (!width || !height) return CAM_RADIUS
    const side = width > 1180 ? 264 : width > 900 ? 236 : 210
    const free = Math.max(width / 2 - side, 120)
    const need = 3.108 + (4.65 * height) / (2 * Math.tan((18 * Math.PI) / 180) * free)
    return Math.max(CAM_RADIUS, Math.min(CAM_MAX_DISTANCE, need))
  }

  private placeCamera(flipped: boolean) {
    const az = flipped ? Math.PI : 0
    const radius = this.viewRadius()
    this.fitValue = radius
    const horizontal = radius * Math.sin(CAM_POLAR)
    this.camera.position.set(
      CAM_TARGET.x + horizontal * Math.sin(az),
      CAM_TARGET.y + radius * Math.cos(CAM_POLAR),
      CAM_TARGET.z + horizontal * Math.cos(az),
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
      if (!this.flipTween) {
        const offset = this.camera.position.clone().sub(this.controls.target)
        offset.setLength(offset.length() * ratio)
        this.camera.position.copy(this.controls.target).add(offset)
      }
    }
  }

  private applyTemplateBounds() {
    const box = new THREE.Box3()
    for (const type of PIECE_TYPES) {
      const template = this.templates[type]
      box.setFromObject(template)
      template.userData.height = Math.max(0.2, box.max.y)
      template.userData.radius = Math.max(0.2, Math.abs(box.min.x), box.max.x, Math.abs(box.min.z), box.max.z)
    }
  }

  private async loadModels() {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/')
    const loader = new STLLoader()
    const geometries: THREE.BufferGeometry[] = []
    let swapped = false
    try {
      const loaded = await Promise.all(
        PIECE_TYPES.map(async (type) => {
          const response = await fetch(`${base}${MODEL_DIR}${MODEL_FILES[type]}`)
          if (!response.ok) throw new Error(`Chess model ${MODEL_FILES[type]} failed: ${response.status}`)
          return { type, geometry: loader.parse(await response.arrayBuffer()) }
        }),
      )
      for (const entry of loaded) geometries.push(entry.geometry)
      if (this.disposed) throw new Error('disposed')

      // STL is flat-shaded, Z-up and not centered. Rotate to Y-up, weld the
      // vertices so each piece is indexed and smooth-shaded, then find one
      // scale that fits the widest base inside a square.
      let maxBase = 0
      const smooth = new Map<PieceType, THREE.BufferGeometry>()
      for (const { type, geometry } of loaded) {
        geometry.rotateX(-Math.PI / 2)
        geometry.deleteAttribute('normal')
        geometry.deleteAttribute('uv')
        const merged = mergeVertices(geometry, 0.001)
        geometry.dispose()
        merged.computeBoundingBox()
        const box = merged.boundingBox
        if (box) maxBase = Math.max(maxBase, box.max.x - box.min.x, box.max.z - box.min.z)
        smooth.set(type, merged)
        geometries.push(merged)
      }
      const scale = MODEL_BASE / (maxBase || 1)

      const next = {} as Record<PieceType, THREE.Group>
      for (const type of PIECE_TYPES) {
        const geometry = smooth.get(type)
        if (!geometry) throw new Error('Missing chess model')
        geometry.computeBoundingBox()
        const box = geometry.boundingBox
        if (box) {
          geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
        }
        geometry.scale(scale, scale, scale)
        const turn = MODEL_TURN[type]
        if (turn) geometry.rotateY(turn)
        geometry.computeBoundingBox()
        geometry.computeBoundingSphere()
        geometry.computeVertexNormals()
        const group = new THREE.Group()
        group.add(new THREE.Mesh(geometry, this.matWhite))
        next[type] = group
      }

      if (this.disposed) throw new Error('disposed')
      const previous = this.templates
      this.templates = next
      swapped = true
      this.applyTemplateBounds()
      for (const shards of this.shardCache.values()) {
        for (const shard of shards) shard.geometry.dispose()
      }
      this.shardCache.clear()
      for (const type of PIECE_TYPES) {
        const geometry = smooth.get(type)
        if (geometry) this.pickGeometries.set(type, buildPickGeometry(geometry))
      }
      if (this.boardRef) this.rebuild(this.boardRef)
      for (const group of Object.values(previous)) {
        group.traverse((object) => {
          const mesh = object as THREE.Mesh
          if (mesh.isMesh) mesh.geometry.dispose()
        })
      }
    } catch {
      if (!swapped) {
        for (const geometry of geometries) geometry.dispose()
        for (const pick of this.pickGeometries.values()) pick.dispose()
        this.pickGeometries.clear()
      }
      // Keep the procedural pieces when a model fails to load.
    }
  }

  private instantiate(type: PieceType, color: Color) {
    const template = this.templates[type]
    const group = template.clone(true)
    const material = color === 'w' ? this.matWhite : this.matBlack
    group.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (mesh.isMesh) {
        mesh.material = material
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.raycast = () => {}
      }
    })
    const modelPick = this.pickGeometries.get(type)
    const pick = new THREE.Mesh(modelPick ?? this.pickGeometry, this.pickMaterial)
    if (!modelPick) {
      pick.scale.set(template.userData.radius as number, template.userData.height as number, template.userData.radius as number)
    }
    group.add(pick)
    // Knights face the other side: black knights turn around.
    if (type === 'n' && color === 'b') group.rotation.y = Math.PI
    group.userData.type = type
    group.userData.color = color
    return group
  }

  private rebuild(board: Board) {
    for (const group of this.pieces.values()) this.piecesGroup.remove(group)
    this.pieces.clear()
    for (let sq = 0; sq < 64; sq += 1) {
      const piece = board[sq]
      if (!piece) continue
      const group = this.instantiate(piece.type, piece.color)
      const pos = squarePos(sq)
      group.position.set(pos.x, 0, pos.z)
      group.userData.square = sq
      this.piecesGroup.add(group)
      this.pieces.set(sq, group)
    }
  }

  private syncPieces(board: Board, last: SceneLast | null) {
    const canAnimate = last !== null && this.boardRef !== null && last.ply === this.shownPly + 1
    if (canAnimate) {
      this.animateMove(board, last)
    } else if (board !== this.boardRef || !this.pieces.size) {
      this.rebuild(board)
    }
    this.boardRef = board
    this.shownPly = last ? last.ply : 0
  }

  private animateMove(board: Board, last: SceneLast) {
    const moving = this.pieces.get(last.from)
    if (!moving) {
      this.rebuild(board)
      return
    }

    this.pieces.delete(last.from)

    // Remove any occupant of the destination and the captured piece.
    if (last.captured !== null) {
      const captured = this.pieces.get(last.captured)
      if (captured) {
        this.pieces.delete(last.captured)
        this.animateCapture(captured)
      }
    }
    const atDest = this.pieces.get(last.to)
    if (atDest && atDest !== moving) {
      this.pieces.delete(last.to)
      this.piecesGroup.remove(atDest)
    }

    moving.userData.square = last.to
    this.pieces.set(last.to, moving)

    // Castling moves the rook as well.
    const movedPiece = board[last.to]
    if (movedPiece?.type === 'k' && Math.abs(fileOf(last.to) - fileOf(last.from)) === 2) {
      const kingSide = fileOf(last.to) > fileOf(last.from)
      const rookFrom = kingSide ? last.from + 3 : last.from - 4
      const rookTo = kingSide ? last.to - 1 : last.to + 1
      const rook = this.pieces.get(rookFrom)
      if (rook) {
        this.pieces.delete(rookFrom)
        rook.userData.square = rookTo
        this.pieces.set(rookTo, rook)
        this.slide(rook, rookFrom, rookTo, 0.34, 0, last.ply)
      }
    }

    const isKnight = movedPiece?.type === 'n' || moving.userData.type === 'n'
    this.slide(moving, last.from, last.to, isKnight ? 0.4 : 0.3, isKnight ? 0.85 : 0.06, last.ply)

    if (last.promotion) {
      const promotedType = last.promotion
      const color = (moving.userData.color ?? 'w') as Color
      const to = last.to
      this.addTween({
        t: 0,
        delay: 0.26,
        dur: 0.14,
        step: (k) => {
          moving.scale.setScalar(1 - k * 0.9)
        },
        done: () => {
          if (this.pieces.get(to) === moving) {
            this.piecesGroup.remove(moving)
            this.pieces.delete(to)
            const next = this.instantiate(promotedType, color)
            const pos = squarePos(to)
            next.position.set(pos.x, 0, pos.z)
            next.userData.square = to
            next.scale.setScalar(0.01)
            const restTurn = promotedType === 'n' && color === 'b' ? Math.PI : 0
            next.rotation.y = restTurn + Math.PI
            this.piecesGroup.add(next)
            this.pieces.set(to, next)
            this.addTween({
              t: 0,
              delay: 0,
              dur: 0.3,
              step: (kk) => {
                const e = easeOutCubic(kk)
                next.scale.setScalar(0.01 + 0.99 * e)
                next.rotation.y = restTurn + Math.PI * (1 - e)
              },
            })
          }
        },
      })
    }

    // Repair any other mismatch (for example an unexpected board jump).
    for (let sq = 0; sq < 64; sq += 1) {
      const piece = board[sq]
      const current = this.pieces.get(sq)
      const currentType = current?.userData.type as PieceType | undefined
      const currentColor = current?.userData.color as Color | undefined
      if (!piece && current) {
        this.pieces.delete(sq)
        this.piecesGroup.remove(current)
      } else if (piece && !current) {
        const group = this.instantiate(piece.type, piece.color)
        const pos = squarePos(sq)
        group.position.set(pos.x, 0, pos.z)
        group.userData.square = sq
        this.piecesGroup.add(group)
        this.pieces.set(sq, group)
      } else if (
        piece &&
        current &&
        currentType !== piece.type &&
        !(last.promotion && sq === last.to) // promotion swaps when the move finishes
      ) {
        this.piecesGroup.remove(current)
        const group = this.instantiate(piece.type, piece.color)
        const pos = squarePos(sq)
        group.position.set(pos.x, 0, pos.z)
        group.userData.square = sq
        this.piecesGroup.add(group)
        this.pieces.set(sq, group)
      } else if (piece && current && currentColor !== piece.color) {
        this.piecesGroup.remove(current)
        const group = this.instantiate(piece.type, piece.color)
        const pos = squarePos(sq)
        group.position.set(pos.x, 0, pos.z)
        group.userData.square = sq
        this.piecesGroup.add(group)
        this.pieces.set(sq, group)
      }
    }
  }

  private slide(group: THREE.Group, from: number, to: number, dur: number, hop: number, ply: number) {
    const a = squarePos(from)
    const b = squarePos(to)
    const startX = a.x
    const startZ = a.z
    group.position.set(startX, 0, startZ)
    this.addTween({
      t: 0,
      delay: 0,
      dur,
      step: (k) => {
        const e = easeInOutCubic(k)
        group.position.x = startX + (b.x - startX) * e
        group.position.z = startZ + (b.z - startZ) * e
        group.position.y = Math.sin(Math.PI * k) * hop
      },
      done: () => {
        group.position.set(b.x, 0, b.z)
      },
    })
    void ply
  }

  private animateCapture(group: THREE.Group) {
    delete group.userData.square
    const type = ((group.userData.type as PieceType | undefined) ?? 'p') as PieceType
    const color = ((group.userData.color as Color | undefined) ?? 'w') as Color
    const material = color === 'w' ? this.matWhite : this.matBlack
    const origin = group.position.clone()
    const quat = group.quaternion.clone()
    this.piecesGroup.remove(group)
    this.explode(origin, quat, type, material)
  }

  /** Split a piece template into chunks so a captured piece can shatter. */
  private buildShards(type: PieceType): ShardData[] {
    const cached = this.shardCache.get(type)
    if (cached) return cached

    const template = this.templates[type]
    template.updateMatrixWorld(true)
    const inverse = new THREE.Matrix4().copy(template.matrixWorld).invert()
    const positions: number[] = []
    const normals: number[] = []
    const vertex = new THREE.Vector3()
    const normal = new THREE.Vector3()
    const matrix = new THREE.Matrix4()
    const normalMatrix = new THREE.Matrix3()
    template.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      const source = mesh.geometry
      const pos = source.attributes.position
      if (!pos) return
      const nrm = source.attributes.normal
      matrix.multiplyMatrices(inverse, mesh.matrixWorld)
      normalMatrix.getNormalMatrix(matrix)
      const index = source.index
      const count = index ? index.count : pos.count
      for (let i = 0; i < count; i += 1) {
        const vi = index ? index.getX(i) : i
        vertex.fromBufferAttribute(pos, vi).applyMatrix4(matrix)
        positions.push(vertex.x, vertex.y, vertex.z)
        if (nrm) {
          normal.fromBufferAttribute(nrm, vi).applyMatrix3(normalMatrix).normalize()
        } else {
          normal.set(0, 1, 0)
        }
        normals.push(normal.x, normal.y, normal.z)
      }
    })

    const triangles = Math.floor(positions.length / 9)
    if (!triangles) {
      this.shardCache.set(type, [])
      return []
    }

    let minX = Infinity
    let minY = Infinity
    let minZ = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    let maxZ = -Infinity
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i]
      const y = positions[i + 1]
      const z = positions[i + 2]
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (z < minZ) minZ = z
      if (z > maxZ) maxZ = z
    }

    // Seed points on a jittered 2 x 4 x 2 grid. Each triangle joins the
    // nearest seed, so shards are irregular but cover the whole piece.
    const sizeX = maxX - minX
    const sizeY = maxY - minY
    const sizeZ = maxZ - minZ
    const seeds: number[][] = []
    for (let iy = 0; iy < 4; iy += 1) {
      for (let ix = 0; ix < 2; ix += 1) {
        for (let iz = 0; iz < 2; iz += 1) {
          seeds.push([
            minX + ((ix + 0.5 + (Math.random() - 0.5) * 0.5) / 2) * sizeX,
            minY + ((iy + 0.5 + (Math.random() - 0.5) * 0.5) / 4) * sizeY,
            minZ + ((iz + 0.5 + (Math.random() - 0.5) * 0.5) / 2) * sizeZ,
          ])
        }
      }
    }

    const owner = new Int16Array(triangles)
    const sums = seeds.map(() => ({ x: 0, y: 0, z: 0, n: 0 }))
    for (let t = 0; t < triangles; t += 1) {
      const o = t * 9
      const cx = (positions[o] + positions[o + 3] + positions[o + 6]) / 3
      const cy = (positions[o + 1] + positions[o + 4] + positions[o + 7]) / 3
      const cz = (positions[o + 2] + positions[o + 5] + positions[o + 8]) / 3
      let best = 0
      let bestDist = Infinity
      for (let s = 0; s < seeds.length; s += 1) {
        const seed = seeds[s]
        const dx = cx - seed[0]
        const dy = cy - seed[1]
        const dz = cz - seed[2]
        const dist = dx * dx + dy * dy + dz * dz
        if (dist < bestDist) {
          bestDist = dist
          best = s
        }
      }
      owner[t] = best
      const sum = sums[best]
      sum.x += cx
      sum.y += cy
      sum.z += cz
      sum.n += 1
    }

    const chunkPos = seeds.map((_, s) => new Float32Array(sums[s].n * 9))
    const chunkNrm = seeds.map((_, s) => new Float32Array(sums[s].n * 9))
    const cursor = new Array<number>(seeds.length).fill(0)
    const centers = sums.map((sum) =>
      sum.n ? new THREE.Vector3(sum.x / sum.n, sum.y / sum.n, sum.z / sum.n) : new THREE.Vector3(),
    )
    for (let t = 0; t < triangles; t += 1) {
      const s = owner[t]
      const center = centers[s]
      const dstP = chunkPos[s]
      const dstN = chunkNrm[s]
      const at = cursor[s]
      const o = t * 9
      for (let k = 0; k < 3; k += 1) {
        const p = o + k * 3
        const q = at + k * 3
        dstP[q] = positions[p] - center.x
        dstP[q + 1] = positions[p + 1] - center.y
        dstP[q + 2] = positions[p + 2] - center.z
        dstN[q] = normals[p]
        dstN[q + 1] = normals[p + 1]
        dstN[q + 2] = normals[p + 2]
      }
      cursor[s] = at + 9
    }

    const shards: ShardData[] = []
    for (let s = 0; s < seeds.length; s += 1) {
      if (!sums[s].n) continue
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(chunkPos[s], 3))
      geometry.setAttribute('normal', new THREE.BufferAttribute(chunkNrm[s], 3))
      geometry.computeBoundingSphere()
      shards.push({ geometry, center: centers[s] })
    }
    this.shardCache.set(type, shards)
    return shards
  }

  private explode(origin: THREE.Vector3, quat: THREE.Quaternion, type: PieceType, material: THREE.Material) {
    const shards = this.buildShards(type)
    const height = (this.templates[type].userData.height as number) || 0.9
    const blast = origin.clone().add(new THREE.Vector3(0, height * 0.42, 0))

    // Model chunks fly out from the piece's core, spin, and fall.
    for (const shard of shards) {
      const mesh = new THREE.Mesh(shard.geometry, material)
      mesh.castShadow = true
      const offset = shard.center.clone().applyQuaternion(quat)
      mesh.position.copy(origin).add(offset)
      mesh.quaternion.copy(quat)

      const push = new THREE.Vector3(offset.x, 0, offset.z)
      if (push.lengthSq() < 1e-6) push.set(Math.random() - 0.5, 0, Math.random() - 0.5)
      push.normalize().multiplyScalar(0.9 + Math.random() * 2.1)
      const vel = new THREE.Vector3(
        push.x + (Math.random() - 0.5) * 0.7,
        1.2 + Math.random() * 2.6,
        push.z + (Math.random() - 0.5) * 0.7,
      )
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      if (axis.lengthSq() < 1e-6) axis.set(0, 1, 0)
      axis.normalize()
      this.addDebris(mesh, vel, axis, 5 + Math.random() * 15, 0.85 + Math.random() * 0.3)
    }

    // Bright sparks shoot out faster than the chunks.
    for (let i = 0; i < 18; i += 1) {
      const spark = new THREE.Mesh(this.sparkGeometry, this.sparkMaterial)
      spark.position.copy(blast)
      spark.position.x += (Math.random() - 0.5) * 0.3
      spark.position.y += (Math.random() - 0.5) * 0.5
      spark.position.z += (Math.random() - 0.5) * 0.3
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).normalize()
      const vel = dir.multiplyScalar(2.4 + Math.random() * 3.4)
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      if (axis.lengthSq() < 1e-6) axis.set(0, 1, 0)
      axis.normalize()
      const base = 0.7 + Math.random() * 0.9
      spark.scale.setScalar(base)
      this.addDebris(spark, vel, axis, 10 + Math.random() * 20, 0.45 + Math.random() * 0.35, base)
    }

    this.spawnFlash(origin.x, origin.z)
  }

  private addDebris(
    mesh: THREE.Mesh,
    vel: THREE.Vector3,
    axis: THREE.Vector3,
    spin: number,
    life: number,
    baseScale = 1,
  ) {
    this.scene.add(mesh)
    this.debris.push({ mesh, vel, axis, spin, age: 0, life, baseScale })
  }

  private spawnFlash(x: number, z: number) {
    const ring = (inner: number, outer: number, delay: number, dur: number, reach: number) => {
      const geometry = new THREE.RingGeometry(inner, outer, 40)
      geometry.rotateX(-Math.PI / 2)
      const material = new THREE.MeshBasicMaterial({
        color: this.theme.mark,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x, 0.08, z)
      mesh.renderOrder = 14
      this.scene.add(mesh)
      this.addTween({
        t: 0,
        delay,
        dur,
        step: (k) => {
          const e = easeOutCubic(k)
          mesh.scale.setScalar(1 + e * reach)
          material.opacity = 0.9 * (1 - k)
        },
        done: () => {
          this.scene.remove(mesh)
          geometry.dispose()
          material.dispose()
        },
      })
    }
    ring(0.14, 0.24, 0, 0.36, 2.6)
    ring(0.1, 0.16, 0.05, 0.52, 3.4)
  }

  private addTween(tween: Tween) {
    this.tweens.push(tween)
  }

  private updateOverlays(state: SceneState) {
    if (state.selected !== null) {
      const pos = squarePos(state.selected)
      this.selectionMesh.position.set(pos.x, 0.052, pos.z)
      this.selectionMesh.visible = true
    } else {
      this.selectionMesh.visible = false
    }

    if (state.last) {
      const from = squarePos(state.last.from)
      const to = squarePos(state.last.to)
      this.lastMeshes[0].position.set(from.x, 0.03, from.z)
      this.lastMeshes[0].visible = true
      this.lastMeshes[1].position.set(to.x, 0.03, to.z)
      this.lastMeshes[1].visible = true
    } else {
      this.lastMeshes[0].visible = false
      this.lastMeshes[1].visible = false
    }

    this.targetsGroup.clear()
    for (const target of state.targets) {
      const mesh = new THREE.Mesh(
        target.capture ? this.ringGeometry : this.dotGeometry,
        target.capture ? this.matTargetRing : this.matTargetDot,
      )
      const pos = squarePos(target.to)
      mesh.position.set(pos.x, 0.055, pos.z)
      mesh.renderOrder = 12
      this.targetsGroup.add(mesh)
    }

    if (state.checkSquare >= 0) {
      const pos = squarePos(state.checkSquare)
      this.checkMesh.position.set(pos.x, 0.04, pos.z)
      this.checkMesh.visible = true
    } else {
      this.checkMesh.visible = false
    }

    if (!state.interactive) {
      this.hoverMesh.visible = false
      this.hoverSquare = null
    }
  }

  update(state: SceneState) {
    if (this.disposed) return
    this.syncPieces(state.board, state.last)
    this.updateOverlays(state)
    this.interactive = state.interactive
    this.finished = state.finished

    if (state.flipped !== this.flipped) {
      const first = !this.ready
      this.setFlipped(state.flipped, first)
    }
    this.ready = true

    this.renderer.domElement.style.cursor = state.interactive ? 'grab' : 'default'
  }

  private ready = false

  private setFlipped(flipped: boolean, instant: boolean) {
    this.flipped = flipped
    const az = flipped ? Math.PI : 0
    this.controls.minAzimuthAngle = az - CAM_SWING
    this.controls.maxAzimuthAngle = az + CAM_SWING

    if (instant) {
      this.placeCamera(flipped)
      this.controls.update()
      return
    }

    const radius = this.camera.position.distanceTo(this.controls.target)
    const polar = Math.acos(
      Math.max(-1, Math.min(1, (this.camera.position.y - this.controls.target.y) / radius)),
    )
    const startAz = Math.atan2(
      this.camera.position.x - this.controls.target.x,
      this.camera.position.z - this.controls.target.z,
    )
    let endAz = az
    while (endAz - startAz > Math.PI) endAz -= Math.PI * 2
    while (endAz - startAz < -Math.PI) endAz += Math.PI * 2

    this.controls.enabled = false
    this.flipTween = { t: 0, startAz, endAz, radius, polar }
  }

  private pointerToSquare(event: PointerEvent): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)

    const pieceHits = this.raycaster.intersectObjects(this.piecesGroup.children, true)
    for (const hit of pieceHits) {
      let object: THREE.Object3D | null = hit.object
      while (object) {
        if (typeof object.userData.square === 'number') return object.userData.square as number
        if (object === this.piecesGroup) break
        object = object.parent
      }
    }

    const hits = this.raycaster.intersectObject(this.boardPlane, false)
    if (!hits.length) return null
    const point = hits[0].point
    const file = Math.floor(point.x + 4)
    const rank = Math.floor(point.z + 4)
    if (file < 0 || file > 7 || rank < 0 || rank > 7) return null
    return rank * 8 + file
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
    const sq = this.pointerToSquare(event)
    if (sq !== null) this.onSquare(sq)
  }

  private handlePointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return
    if (this.pointerDown) {
      this.hoverMesh.visible = false
      this.hoverSquare = null
      return
    }
    const sq = this.interactive ? this.pointerToSquare(event) : null
    if (sq === null) {
      this.hoverMesh.visible = false
      this.hoverSquare = null
      this.renderer.domElement.style.cursor = this.interactive ? 'grab' : 'default'
      return
    }
    if (sq !== this.hoverSquare) {
      const pos = squarePos(sq)
      this.hoverMesh.position.set(pos.x, 0.06, pos.z)
      this.hoverSquare = sq
    }
    this.hoverMesh.visible = true
    this.renderer.domElement.style.cursor = 'pointer'
  }

  private handlePointerLeave = () => {
    this.hoverMesh.visible = false
    this.hoverSquare = null
    this.pointerDown = null
  }

  private tick = () => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.tick)
    const now = performance.now()
    const dt = Math.min((now - this.lastTime) / 1000, 0.05)
    this.lastTime = now
    this.elapsed += dt
    const time = this.elapsed

    // Camera flip around the board.
    if (this.flipTween) {
      const tween = this.flipTween
      tween.t += dt
      const k = Math.min(1, tween.t / 0.7)
      const e = easeInOutCubic(k)
      const az = tween.startAz + (tween.endAz - tween.startAz) * e
      const sinPolar = Math.sin(tween.polar)
      this.camera.position.set(
        this.controls.target.x + tween.radius * sinPolar * Math.sin(az),
        this.controls.target.y + tween.radius * Math.cos(tween.polar),
        this.controls.target.z + tween.radius * sinPolar * Math.cos(az),
      )
      this.camera.lookAt(this.controls.target)
      if (k >= 1) {
        this.flipTween = null
        this.controls.enabled = true
        this.controls.update()
      }
    } else {
      this.controls.update()
    }

    // Tweens.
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

    // Debris from captured pieces: fly, bounce on the board, then shrink out.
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
      const onBoard = Math.abs(piece.mesh.position.x) <= 4.7 && Math.abs(piece.mesh.position.z) <= 4.7
      const floor = onBoard ? 0.045 : -0.38
      if (piece.mesh.position.y < floor && piece.vel.y < 0) {
        piece.mesh.position.y = floor
        piece.vel.y = -piece.vel.y * 0.36
        piece.vel.x *= 0.7
        piece.vel.z *= 0.7
        piece.spin *= 0.6
        if (piece.vel.y < 0.45) piece.vel.y = 0
      }
      piece.mesh.rotateOnWorldAxis(piece.axis, piece.spin * dt)
      const left = piece.life - piece.age
      if (left < 0.26) {
        piece.mesh.scale.setScalar(piece.baseScale * Math.max(0.001, left / 0.26))
      }
    }

    // Check pulse.
    if (this.checkMesh.visible) {
      this.checkMaterial.opacity = 0.42 + Math.sin(time * 3.4) * 0.2
    }

    // Slight hover breathing on the selected square.
    if (this.selectionMesh.visible) {
      const pulse = 0.94 + Math.sin(time * 2.4) * 0.03
      this.selectionMesh.scale.set(pulse, 1, pulse)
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

    const disposeObject = (root: THREE.Object3D) => {
      root.traverse((object) => {
        const mesh = object as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.geometry?.dispose()
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const material of materials) {
          if (!material) continue
          const map = (material as THREE.MeshBasicMaterial).map
          map?.dispose()
          material.dispose()
        }
      })
    }
    disposeObject(this.scene)
    for (const template of Object.values(this.templates)) disposeObject(template)
    this.pickGeometry.dispose()
    this.pickMaterial.dispose()
    for (const pick of this.pickGeometries.values()) pick.dispose()
    this.pickGeometries.clear()
    for (const shards of this.shardCache.values()) {
      for (const shard of shards) shard.geometry.dispose()
    }
    this.shardCache.clear()
    this.debris = []
    this.sparkGeometry.dispose()
    this.sparkMaterial.dispose()
    for (const texture of this.textures) texture.dispose()
    this.textures = []
    this.tweens = []
    this.pieces.clear()

    this.renderer.dispose()
    this.renderer.forceContextLoss()
    el.remove()
  }
}
