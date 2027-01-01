import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { colOf, rowOf, type CheckersCell, type CheckersColor } from '@/features/lib/playables/checkers'
import { gameTheme, rgba } from './game-theme'

export type SceneTarget = { to: number; capture: boolean }

export type SceneLast = {
  from: number
  to: number
  ply: number
  captured: number | null
  kinged: boolean
}

export type SceneState = {
  board: CheckersCell[]
  flipped: boolean
  selected: number | null
  targets: SceneTarget[]
  last: SceneLast | null
  interactive: boolean
  finished: boolean
}

type TokenKind = 'man' | 'king'

const CAM_RADIUS = 17.6
const CAM_POLAR = 0.62
const CAM_MIN_DISTANCE = 16.8
const CAM_MAX_DISTANCE = 23
const CAM_SWING = 0.1
const CAM_TARGET = new THREE.Vector3(0, 0.12, 0.2)


// Checker token: a ridged disc (radius 0.36) with a raised ring around a
// recessed top face. A king is a second disc stacked on top, and the top face
// of the king carries the Plutonium icon.
const TOKEN_RADIUS = 0.36
const DISC_TOP = 0.14
const KING_HEIGHT = 0.3
const DISC_PROFILE: number[][] = [
  [0, 0],
  [0.29, 0],
  [0.335, 0.008],
  [0.36, 0.024],
  [0.36, 0.038],
  [0.335, 0.046],
  [0.335, 0.058],
  [0.36, 0.066],
  [0.36, 0.08],
  [0.335, 0.088],
  [0.335, 0.1],
  [0.36, 0.108],
  [0.36, 0.122],
  [0.34, 0.134],
  [0.295, 0.14],
  [0.27, 0.14],
  [0.255, 0.157],
  [0.215, 0.157],
  [0.2, 0.14],
  [0, 0.14],
]
const DECAL_RADIUS = 0.193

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

/** World position of a square. Row 0 is the far rank (-z), column 0 is the left file (-x). */
function squarePos(sq: number) {
  return { x: colOf(sq) - 3.5, z: rowOf(sq) - 3.5 }
}

function lathe(points: number[][], segments = 56) {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  )
}

function buildTemplates(material: THREE.Material, decal: THREE.Material): Record<TokenKind, THREE.Group> {
  const disc = (y: number) => {
    const mesh = new THREE.Mesh(lathe(DISC_PROFILE), material)
    mesh.position.y = y
    return mesh
  }
  const decalGeometry = new THREE.CircleGeometry(DECAL_RADIUS, 56)
  decalGeometry.rotateX(-Math.PI / 2)
  const mark = new THREE.Mesh(decalGeometry, decal)
  mark.position.y = DISC_TOP * 2 + 0.003
  mark.userData.decal = true
  mark.renderOrder = 4

  const man = new THREE.Group()
  man.add(disc(0))

  const king = new THREE.Group()
  king.add(disc(0), disc(DISC_TOP), mark)

  return { man, king }
}

export class CheckersScene {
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
  private matRed: THREE.MeshPhysicalMaterial
  private matBlack: THREE.MeshPhysicalMaterial
  private matDecal: THREE.MeshBasicMaterial
  private templates: Record<TokenKind, THREE.Group>
  private pickGeometry: THREE.CylinderGeometry
  private pickMaterial: THREE.MeshBasicMaterial
  private shardCache = new Map<TokenKind, ShardData[]>()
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

  private dotGeometry: THREE.BufferGeometry
  private ringGeometry: THREE.BufferGeometry
  private matTargetDot: THREE.MeshBasicMaterial
  private matTargetRing: THREE.MeshBasicMaterial

  private tweens: Tween[] = []
  private fitValue = CAM_RADIUS
  private boardRef: CheckersCell[] | null = null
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
  private ready = false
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
    this.renderer.domElement.className = 'chk__canvas'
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
    this.matRed = new THREE.MeshPhysicalMaterial({
      color: this.theme.pieceRed,
      roughness: 0.3,
      metalness: 0.1,
      clearcoat: 0.75,
      clearcoatRoughness: 0.22,
    })
    this.matBlack = new THREE.MeshPhysicalMaterial({
      color: this.theme.pieceDark,
      roughness: 0.3,
      metalness: 0.12,
      clearcoat: 0.75,
      clearcoatRoughness: 0.22,
    })
    this.matDecal = new THREE.MeshBasicMaterial({
      color: this.theme.pieceLight,
      transparent: true,
      alphaTest: 0.06,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    this.matDecal.visible = false
    void this.loadLogo()

    this.templates = buildTemplates(this.matRed, this.matDecal)
    for (const kind of ['man', 'king'] as TokenKind[]) {
      const template = this.templates[kind]
      template.userData.height = kind === 'king' ? KING_HEIGHT : 0.16
      template.userData.radius = TOKEN_RADIUS
    }

    // Cheap click target around each token: one unit cylinder scaled to the
    // token bounds. The visual meshes skip raycasts so hover stays fast.
    this.pickGeometry = new THREE.CylinderGeometry(1, 1, 1, 12)
    this.pickGeometry.translate(0, 0.5, 0)
    this.pickMaterial = new THREE.MeshBasicMaterial({ visible: false })
    this.sparkGeometry = new THREE.OctahedronGeometry(0.04, 0)
    this.sparkMaterial = new THREE.MeshBasicMaterial({ color: this.theme.mark })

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

  /** The Plutonium icon (the site favicon), drawn as a decal on the top face of each king. */
  private async loadLogo() {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/')
    try {
      const loader = new THREE.TextureLoader()
      const texture = await loader.loadAsync(`${base}icon-white.png`)
      if (this.disposed) {
        texture.dispose()
        return
      }
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 8
      this.textures.push(texture)
      this.matDecal.map = texture
      this.matDecal.visible = true
      this.matDecal.needsUpdate = true
    } catch {
      // The kings stay plain when the logo cannot load.
    }
  }

  private overlayTexture(kind: 'selection' | 'hover') {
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
      } else {
        ctx.strokeStyle = rgba(mark, 0.55)
        ctx.lineWidth = 9
        this.roundRect(ctx, 10, 10, size - 20, size - 20, 20)
        ctx.stroke()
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

    // Squares. Checkers is played on the dark squares.
    const squareGeo = new THREE.BoxGeometry(0.975, 0.08, 0.975)
    for (let sq = 0; sq < 64; sq += 1) {
      const file = colOf(sq)
      const rank = rowOf(sq)
      const mesh = new THREE.Mesh(squareGeo, (file + rank) % 2 === 0 ? lightMat : darkMat)
      const pos = squarePos(sq)
      mesh.position.set(pos.x, -0.04, pos.z)
      mesh.receiveShadow = true
      this.scene.add(mesh)
    }

    // Rim line around the outer frame.
    const rimMat = new THREE.MeshStandardMaterial({ color: this.theme.boardRim, roughness: 0.5, metalness: 0.35 })
    addBox(frameWidth + 0.06, 0.045, frameWidth + 0.06, 0, -depth + 0.02, 0, rimMat, false)

    // Square numbers on all four edges, turned to read from each side.
    const labelGeo = new THREE.PlaneGeometry(0.34, 0.34)
    labelGeo.rotateX(-Math.PI / 2)
    for (let i = 0; i < 8; i += 1) {
      const fileLabel = this.makeLabel(String(i + 1), labelGeo)
      fileLabel.position.set(i - 3.5, 0.005, 4.315)
      const fileLabelBack = this.makeLabel(String(8 - i), labelGeo)
      fileLabelBack.position.set(i - 3.5, 0.005, -4.315)
      fileLabelBack.rotation.y = Math.PI
      const rankLabel = this.makeLabel(String(8 - i), labelGeo)
      rankLabel.position.set(-4.315, 0.005, i - 3.5)
      const rankLabelBack = this.makeLabel(String(i + 1), labelGeo)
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

  private instantiate(kind: TokenKind, color: CheckersColor) {
    const template = this.templates[kind]
    const group = template.clone(true)
    const body = color === 'r' ? this.matRed : this.matBlack
    group.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      if (mesh.userData.decal) {
        mesh.material = this.matDecal
        mesh.castShadow = false
        mesh.receiveShadow = false
        mesh.raycast = () => {}
        return
      }
      mesh.material = body
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.raycast = () => {}
    })
    const pick = new THREE.Mesh(this.pickGeometry, this.pickMaterial)
    const height = kind === 'king' ? KING_HEIGHT + 0.02 : 0.2
    pick.scale.set(TOKEN_RADIUS, height, TOKEN_RADIUS)
    group.add(pick)
    group.userData.kind = kind
    group.userData.color = color
    return group
  }

  private rebuild(board: CheckersCell[]) {
    for (const group of this.pieces.values()) this.piecesGroup.remove(group)
    this.pieces.clear()
    for (let sq = 0; sq < 64; sq += 1) {
      const cell = board[sq]
      if (!cell) continue
      const group = this.instantiate(cell.king ? 'king' : 'man', cell.color)
      const pos = squarePos(sq)
      group.position.set(pos.x, 0, pos.z)
      group.userData.square = sq
      this.piecesGroup.add(group)
      this.pieces.set(sq, group)
    }
  }

  private syncPieces(board: CheckersCell[], last: SceneLast | null) {
    const canAnimate = last !== null && this.boardRef !== null && last.ply === this.shownPly + 1
    if (canAnimate) {
      this.animateMove(board, last)
    } else if (board !== this.boardRef || !this.pieces.size) {
      this.rebuild(board)
    }
    this.boardRef = board
    this.shownPly = last ? last.ply : 0
  }

  private animateMove(board: CheckersCell[], last: SceneLast) {
    const moving = this.pieces.get(last.from)
    if (!moving) {
      this.rebuild(board)
      return
    }

    this.pieces.delete(last.from)

    // Remove the captured token.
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

    this.slide(moving, last.from, last.to, 0.32, 0.12)

    if (last.kinged) {
      const color = (moving.userData.color ?? 'r') as CheckersColor
      const to = last.to
      const pos = squarePos(to)
      let token = moving
      // After the slide the man lifts off the board, flips once in the air,
      // swaps to a king while it is upside down, and lands on the square.
      this.addTween({
        t: 0,
        delay: 0.34,
        dur: 0.9,
        step: (k) => {
          if (this.pieces.get(to) !== token) return
          token.position.set(pos.x, Math.sin(Math.PI * k) * 1.45, pos.z)
          token.rotation.x = -Math.PI * 2 * k
          if (k >= 0.5 && token.userData.kind === 'man') {
            const king = this.instantiate('king', color)
            king.position.copy(token.position)
            king.rotation.copy(token.rotation)
            king.userData.square = to
            this.piecesGroup.remove(token)
            this.piecesGroup.add(king)
            this.pieces.set(to, king)
            token = king
          }
        },
        done: () => {
          if (this.pieces.get(to) !== token) return
          token.position.set(pos.x, 0, pos.z)
          token.rotation.x = 0
          // Small landing bounce.
          this.addTween({
            t: 0,
            delay: 0,
            dur: 0.18,
            step: (kk) => {
              token.position.y = Math.sin(Math.PI * kk) * 0.11
            },
            done: () => {
              token.position.y = 0
            },
          })
        },
      })
    }

    // Repair any other mismatch (for example after undo or a board jump).
    for (let sq = 0; sq < 64; sq += 1) {
      const cell = board[sq]
      const current = this.pieces.get(sq)
      const currentKind = current?.userData.kind as TokenKind | undefined
      const currentColor = current?.userData.color as CheckersColor | undefined
      const wantKind: TokenKind | null = cell ? (cell.king ? 'king' : 'man') : null
      if (!cell && current) {
        this.pieces.delete(sq)
        this.piecesGroup.remove(current)
      } else if (cell && !current) {
        const group = this.instantiate(wantKind as TokenKind, cell.color)
        const pos = squarePos(sq)
        group.position.set(pos.x, 0, pos.z)
        group.userData.square = sq
        this.piecesGroup.add(group)
        this.pieces.set(sq, group)
      } else if (
        cell &&
        current &&
        (currentKind !== wantKind || currentColor !== cell.color) &&
        !(last.kinged && sq === last.to)
      ) {
        this.piecesGroup.remove(current)
        const group = this.instantiate(wantKind as TokenKind, cell.color)
        const pos = squarePos(sq)
        group.position.set(pos.x, 0, pos.z)
        group.userData.square = sq
        this.piecesGroup.add(group)
        this.pieces.set(sq, group)
      }
    }
  }

  private slide(group: THREE.Group, from: number, to: number, dur: number, hop: number) {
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
  }

  private animateCapture(group: THREE.Group) {
    delete group.userData.square
    const kind = ((group.userData.kind as TokenKind | undefined) ?? 'man') as TokenKind
    const color = ((group.userData.color as CheckersColor | undefined) ?? 'r') as CheckersColor
    const material = color === 'r' ? this.matRed : this.matBlack
    const origin = group.position.clone()
    const quat = group.quaternion.clone()
    this.piecesGroup.remove(group)
    this.explode(origin, quat, kind, material)
  }

  /** Split a token template into chunks so a captured token can shatter. */
  private buildShards(kind: TokenKind): ShardData[] {
    const cached = this.shardCache.get(kind)
    if (cached) return cached

    const template = this.templates[kind]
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
      this.shardCache.set(kind, [])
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

    // Seed points on a jittered 3 x 2 x 3 grid. Each triangle joins the
    // nearest seed, so shards are irregular but cover the whole token.
    const sizeX = maxX - minX
    const sizeY = maxY - minY
    const sizeZ = maxZ - minZ
    const seeds: number[][] = []
    for (let iy = 0; iy < 2; iy += 1) {
      for (let ix = 0; ix < 3; ix += 1) {
        for (let iz = 0; iz < 3; iz += 1) {
          seeds.push([
            minX + ((ix + 0.5 + (Math.random() - 0.5) * 0.5) / 3) * sizeX,
            minY + ((iy + 0.5 + (Math.random() - 0.5) * 0.5) / 2) * sizeY,
            minZ + ((iz + 0.5 + (Math.random() - 0.5) * 0.5) / 3) * sizeZ,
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
    this.shardCache.set(kind, shards)
    return shards
  }

  private explode(origin: THREE.Vector3, quat: THREE.Quaternion, kind: TokenKind, material: THREE.Material) {
    const shards = this.buildShards(kind)
    const height = (this.templates[kind].userData.height as number) || 0.16
    const blast = origin.clone().add(new THREE.Vector3(0, height * 0.42, 0))

    // Model chunks fly out from the token's core, spin, and fall.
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
      this.setFlipped(state.flipped, !this.ready)
    }
    this.ready = true

    this.renderer.domElement.style.cursor = state.interactive ? 'grab' : 'default'
  }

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

    // Debris from captured tokens: fly, bounce on the board, then shrink out.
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
