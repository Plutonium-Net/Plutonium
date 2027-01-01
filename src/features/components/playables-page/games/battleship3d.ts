import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  SIZE,
  cellsFor,
  type Fleet,
  type Shot,
} from '@/features/lib/playables/battleship'
import { gameTheme } from './game-theme'

export type BsSceneState = {
  phase: 'place' | 'battle' | 'won'
  /** Ships on the tray. */
  fleet: Fleet
  /** Shots fired at this fleet: pins stand on the tray grid. */
  trayShots: Shot[]
  /** Shots fired by this player: pins go into the lid pin holes. */
  lidShots: Shot[]
  nextShip: { name: string; size: number } | null
  horizontal: boolean
  canPlace: boolean
  canFire: boolean
}

const FOV = 34
const CAM_POLAR = 1.06
const CAM_MIN_DISTANCE = 10
const CAM_MAX_DISTANCE = 30
const CAM_SWING = 0.34
const CAM_MIN_POLAR = 0.72
const CAM_MAX_POLAR = 1.42

// The STL models use millimetres: x left to right, y depth, z up. A 10 mm
// cell pitch matches the grid in the case bottom tray and the pin holes in
// the case top lid.
const MODEL_DIR = 'models/battleship/'
const SCALE = 0.055
const CELL = 10 * SCALE
const BOARD_FLOOR = 9 * SCALE
// The tray grid is centred on old (x = -116, y = 59). Translate it so the
// grid centre is the origin, row 0 at the back (-z) and column 0 on the left.
const GRID_X = -116
const GRID_Y = 59
// Tray hinge knuckles sit at old y = 122.9, z = 12.5 mm; the lid folds up
// from that hinge and leans back a little, like the classic console.
const HINGE_Y = 12.5 * SCALE
const HINGE_Z = (-122.9 + GRID_Y) * SCALE
const LID_TILT = 0.24
// Lid pin grid after the lid transform: column c at x = (c - 4.5) * 10 mm,
// row r at y = (106.5 - 10 r) mm, pin face at z = -0.4 mm.
const LID_GRID_CENTER_Y = 61.5 * SCALE
const PIN_FACE_Z = -0.4 * SCALE
const PEG_HIT_LEN = 2 * 0.075 + 0.3
const PEG_MISS_LEN = 2 * 0.05 + 0.22
const PEG_TRAY_HIT_LEN = 2 * 0.075 + 0.42

const SHIP_FILES: Record<string, string> = {
  Carrier: 'carrier',
  Battleship: 'battleship',
  Cruiser: 'cruiser',
  Submarine: 'submarine',
  Destroyer: 'destroyer',
}

const colX = (col: number) => (col - (SIZE - 1) / 2) * CELL
const rowZ = (row: number) => (row - (SIZE - 1) / 2) * CELL
const lidRowY = (row: number) => LID_GRID_CENTER_Y + ((SIZE - 1) / 2 - row) * CELL
const cellCenter = (cell: number) => ({
  x: colX(cell % SIZE),
  z: rowZ(Math.floor(cell / SIZE)),
})

type Tween = {
  t: number
  delay: number
  dur: number
  step: (k: number) => void
  done?: () => void
}

type ShipEntry = { mesh: THREE.Mesh; key: string }
type MarkerEntry = { mesh: THREE.Mesh; key: string }

export class BattleshipScene {
  private container: HTMLElement
  private onPlace: (cell: number) => void
  private onFire: (cell: number) => void
  private onRotate: () => void
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private raycaster = new THREE.Raycaster()
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BOARD_FLOOR)
  private lastTime = performance.now()
  private elapsed = 0
  private raf = 0
  private resizeObserver: ResizeObserver
  private disposed = false
  private loaded = false

  private boardGeo: THREE.BufferGeometry | null = null
  private lidGeo: THREE.BufferGeometry | null = null
  private shipGeos = new Map<string, THREE.BufferGeometry>()

  private theme = gameTheme()
  private matBoard: THREE.MeshPhysicalMaterial
  private matShip: THREE.MeshPhysicalMaterial
  private matSunk: THREE.MeshPhysicalMaterial
  private matHit: THREE.MeshBasicMaterial
  private matMiss: THREE.MeshBasicMaterial
  private matHover: THREE.MeshBasicMaterial
  private matGhostOk: THREE.MeshBasicMaterial
  private matGhostBad: THREE.MeshBasicMaterial
  private matHitPlane: THREE.MeshBasicMaterial
  private pegLidHitGeo: THREE.CapsuleGeometry
  private pegMissGeo: THREE.CapsuleGeometry
  private pegTrayHitGeo: THREE.CapsuleGeometry

  private boardGroup = new THREE.Group()
  private lidGroup = new THREE.Group()
  private ships = new Map<number, ShipEntry>()
  private trayPins = new Map<number, MarkerEntry>()
  private lidPins = new Map<number, MarkerEntry>()
  private trayHover: THREE.Mesh
  private lidHover: THREE.Mesh
  private hitPlane: THREE.Mesh
  private ghostMesh: THREE.Mesh | null = null
  private ghostShipName = ''

  private tweens: Tween[] = []
  private state: BsSceneState | null = null
  private pointerCell: { aim: 'place' | 'fire'; cell: number } | null = null
  private pointerDown: { x: number; y: number } | null = null
  private wheelAcc = 0
  private lastRotate = 0

  constructor(
    container: HTMLElement,
    options: {
      onPlace: (cell: number) => void
      onFire: (cell: number) => void
      onRotate?: () => void
    },
  ) {
    this.container = container
    this.onPlace = options.onPlace
    this.onFire = options.onFire
    this.onRotate = options.onRotate ?? (() => {})

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 0.9
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.className = 'bat__canvas'
    this.renderer.domElement.setAttribute('aria-hidden', 'true')
    container.appendChild(this.renderer.domElement)

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 180)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.enablePan = false
    this.controls.rotateSpeed = 0.5
    this.controls.zoomSpeed = 0.6
    this.controls.minDistance = CAM_MIN_DISTANCE
    this.controls.maxDistance = CAM_MAX_DISTANCE
    this.controls.minPolarAngle = CAM_MIN_POLAR
    this.controls.maxPolarAngle = CAM_MAX_POLAR
    this.controls.minAzimuthAngle = -CAM_SWING
    this.controls.maxAzimuthAngle = CAM_SWING

    this.matBoard = new THREE.MeshPhysicalMaterial({
      color: this.theme.bsBoard,
      roughness: 0.5,
      metalness: 0.02,
      clearcoat: 0.22,
      clearcoatRoughness: 0.5,
    })
    this.matShip = new THREE.MeshPhysicalMaterial({
      color: this.theme.bsShip,
      roughness: 0.42,
      metalness: 0.02,
      clearcoat: 0.35,
      clearcoatRoughness: 0.4,
    })
    this.matSunk = new THREE.MeshPhysicalMaterial({
      color: this.theme.bsSunk,
      roughness: 0.55,
      metalness: 0.02,
      clearcoat: 0.2,
      clearcoatRoughness: 0.5,
      emissive: this.theme.bsSunkGlow,
      emissiveIntensity: 0.5,
    })
    this.matHit = new THREE.MeshBasicMaterial({ color: this.theme.bsHit })
    this.matMiss = new THREE.MeshBasicMaterial({ color: this.theme.bsMiss })
    this.matHover = new THREE.MeshBasicMaterial({
      color: this.theme.bsHoverOk,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    })
    this.matGhostOk = new THREE.MeshBasicMaterial({
      color: this.theme.bsHoverOk,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    })
    this.matGhostBad = new THREE.MeshBasicMaterial({
      color: this.theme.bsHoverBad,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    })
    this.matHitPlane = new THREE.MeshBasicMaterial({ visible: false })

    this.pegLidHitGeo = new THREE.CapsuleGeometry(0.075, 0.3, 4, 12)
    this.pegMissGeo = new THREE.CapsuleGeometry(0.05, 0.22, 4, 12)
    this.pegTrayHitGeo = new THREE.CapsuleGeometry(0.075, 0.42, 4, 12)

    this.scene.add(this.boardGroup)

    this.lidGroup.position.set(0, HINGE_Y, HINGE_Z)
    this.lidGroup.rotation.x = -LID_TILT
    this.boardGroup.add(this.lidGroup)

    this.hitPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(SIZE * CELL, SIZE * CELL),
      this.matHitPlane,
    )
    this.hitPlane.position.set(0, LID_GRID_CENTER_Y, PIN_FACE_Z + 0.01)
    this.lidGroup.add(this.hitPlane)

    this.lidHover = new THREE.Mesh(
      new THREE.PlaneGeometry(CELL * 0.86, CELL * 0.86),
      this.matHover,
    )
    this.lidHover.position.set(0, LID_GRID_CENTER_Y, PIN_FACE_Z + 0.02)
    this.lidHover.renderOrder = 5
    this.lidHover.visible = false
    this.lidGroup.add(this.lidHover)

    this.trayHover = new THREE.Mesh(
      new THREE.PlaneGeometry(CELL * 0.94, CELL * 0.94),
      this.matHover,
    )
    this.trayHover.rotation.x = -Math.PI / 2
    this.trayHover.renderOrder = 5
    this.trayHover.visible = false
    this.scene.add(this.trayHover)

    this.buildLights()

    // Soft ground shadow under the case.
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.ShadowMaterial({ opacity: 0.55 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = 0
    floor.receiveShadow = true
    this.scene.add(floor)

    void this.loadModels()

    const el = this.renderer.domElement
    el.addEventListener('pointerdown', this.handlePointerDown)
    el.addEventListener('pointerup', this.handlePointerUp)
    el.addEventListener('pointermove', this.handlePointerMove)
    el.addEventListener('pointerleave', this.handlePointerLeave)
    // Capture on the stage so the wheel turns the ship during placement
    // instead of zooming the camera.
    container.addEventListener('wheel', this.handleWheel, { passive: false, capture: true })

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
    const start = this.computeGoal()
    this.camera.position.copy(start.pos)
    this.controls.target.copy(start.target)
    this.controls.update()

    this.raf = requestAnimationFrame(this.tick)
  }

  private buildLights() {
    const hemisphere = new THREE.HemisphereLight(0xffffff, this.theme.surfaceLowest, 0.5)
    this.scene.add(hemisphere)

    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(5, 16, 13)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.camera.left = -8
    key.shadow.camera.right = 8
    key.shadow.camera.top = 8
    key.shadow.camera.bottom = -8
    key.shadow.camera.near = 1
    key.shadow.camera.far = 52
    key.shadow.bias = -0.0005
    key.shadow.radius = 5
    this.scene.add(key)

    const fill = new THREE.DirectionalLight(0xffffff, 0.4)
    fill.position.set(-9, 6, 10)
    this.scene.add(fill)

    const rim = new THREE.DirectionalLight(0xffffff, 0.7)
    rim.position.set(-4, 9, -10)
    this.scene.add(rim)
  }

  private async loadModels() {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/')
    const loader = new STLLoader()
    const files = [
      'case-bottom',
      'case-top',
      'carrier',
      'battleship',
      'cruiser',
      'submarine',
      'destroyer',
    ] as const
    try {
      const loaded = await Promise.all(
        files.map(async (name) => {
          const response = await fetch(`${base}${MODEL_DIR}${name}.stl`)
          if (!response.ok) throw new Error(`Battleship model ${name}.stl failed: ${response.status}`)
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
        // STL z is up and y is depth: lay the print flat on the table.
        geometry.rotateX(-Math.PI / 2)
        if (name === 'case-bottom') {
          geometry.translate(-GRID_X, 0, GRID_Y)
          geometry.scale(SCALE, SCALE, SCALE)
          const smooth = mergeVertices(geometry, 0.001)
          geometry.dispose()
          smooth.computeVertexNormals()
          smooth.computeBoundingSphere()
          this.boardGeo = smooth
          continue
        }
        if (name === 'case-top') {
          // Stand the lid on its hinge edge with the pin face toward the
          // player: row 0 at the top, column 0 on the left, hinge at y = 0.
          geometry.applyMatrix4(
            new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1),
          )
          geometry.translate(-100, 321.5, -5.5)
          geometry.scale(SCALE, SCALE, SCALE)
          const smooth = mergeVertices(geometry, 0.001)
          geometry.dispose()
          smooth.computeVertexNormals()
          smooth.computeBoundingSphere()
          this.lidGeo = smooth
          continue
        }
        geometry.computeBoundingBox()
        let box = geometry.boundingBox
        if (box && box.max.z - box.min.z > box.max.x - box.min.x) {
          geometry.rotateY(Math.PI / 2)
          geometry.computeBoundingBox()
          box = geometry.boundingBox
        }
        if (box) {
          geometry.translate(
            -(box.min.x + box.max.x) / 2,
            -box.min.y,
            -(box.min.z + box.max.z) / 2,
          )
        }
        geometry.scale(SCALE, SCALE, SCALE)
        const smooth = mergeVertices(geometry, 0.001)
        geometry.dispose()
        smooth.computeVertexNormals()
        smooth.computeBoundingSphere()
        this.shipGeos.set(name, smooth)
      }

      this.loaded = true

      if (this.boardGeo) {
        const tray = new THREE.Mesh(this.boardGeo, this.matBoard)
        tray.castShadow = true
        tray.receiveShadow = true
        this.boardGroup.add(tray)
      }
      if (this.lidGeo) {
        const lid = new THREE.Mesh(this.lidGeo, this.matBoard)
        lid.castShadow = true
        lid.receiveShadow = true
        this.lidGroup.add(lid)
      }

      const firstShip = this.shipGeos.values().next().value
      if (firstShip) {
        this.ghostMesh = new THREE.Mesh(firstShip, this.matGhostOk)
        this.ghostMesh.renderOrder = 6
        this.ghostMesh.visible = false
        this.scene.add(this.ghostMesh)
      }

      this.applyState()
    } catch (error) {
      console.error(error)
    }
  }

  private computeGoal(): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const width = this.container.clientWidth || 1200
    const height = this.container.clientHeight || 800
    const tanV = Math.tan((FOV / 2) * (Math.PI / 180))
    const aspect = width / height
    const side = width > 1180 ? 264 : width > 900 ? 236 : 0
    const free = Math.max(width / 2 - side, 120)
    const halfW = 6.3
    const halfH = 5.5
    const needHeight = halfH / tanV
    const needWidth = (halfW * (width / 2)) / (free * tanV * aspect)
    const radius = Math.max(
      CAM_MIN_DISTANCE,
      Math.min(CAM_MAX_DISTANCE, Math.max(needHeight, needWidth)),
    )
    const target = new THREE.Vector3(0, 3.0, -0.6)
    const pos = new THREE.Vector3(
      target.x,
      target.y + radius * Math.cos(CAM_POLAR),
      target.z + radius * Math.sin(CAM_POLAR),
    )
    return { pos, target }
  }

  private resize() {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (!width || !height) return
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height, false)
    const goal = this.computeGoal()
    this.camera.position.copy(goal.pos)
    this.controls.target.copy(goal.target)
    this.controls.update()
  }

  update(state: BsSceneState) {
    if (this.disposed) return
    this.state = state
    this.applyState()
  }

  private applyState() {
    const state = this.state
    if (!state || !this.loaded) return
    this.applyShips(state.fleet)
    this.applyPins(this.trayPins, this.boardGroup, state.trayShots, 'tray')
    this.applyPins(this.lidPins, this.lidGroup, state.lidShots, 'lid')
    this.syncHover()
  }

  private applyShips(fleet: Fleet) {
    const seen = new Set<number>()
    fleet.forEach((ship, index) => {
      seen.add(index)
      const horizontal =
        ship.cells.length < 2 || Math.floor(ship.cells[0] / SIZE) === Math.floor(ship.cells[1] / SIZE)
      const key = `${ship.name}:${ship.cells.join(',')}:${horizontal ? 'h' : 'v'}`
      const existing = this.ships.get(index)
      if (existing && existing.key === key) return
      if (existing) this.boardGroup.remove(existing.mesh)

      const geo = this.shipGeos.get(SHIP_FILES[ship.name] ?? 'destroyer')
      if (!geo) return
      const mesh = new THREE.Mesh(geo, this.matShip)
      mesh.castShadow = true
      mesh.receiveShadow = true
      const start = ship.cells[0]
      const col = start % SIZE
      const row = Math.floor(start / SIZE)
      const centerCol = horizontal ? col + (ship.size - 1) / 2 : col
      const centerRow = horizontal ? row : row + (ship.size - 1) / 2
      mesh.position.set(colX(centerCol), BOARD_FLOOR + 0.85, rowZ(centerRow))
      mesh.rotation.set(0, horizontal ? 0 : -Math.PI / 2, 0)
      this.boardGroup.add(mesh)
      this.ships.set(index, { mesh, key })

      // Drop the ship into its cells.
      this.tweens.push({
        t: 0,
        delay: 0,
        dur: 0.42,
        step: (k) => {
          const e = 1 - (1 - k) ** 3
          mesh.position.y = BOARD_FLOOR + 0.85 * (1 - e)
        },
        done: () => {
          mesh.position.y = BOARD_FLOOR
        },
      })
    })
    for (const [index, entry] of this.ships) {
      if (seen.has(index)) continue
      this.boardGroup.remove(entry.mesh)
      this.ships.delete(index)
    }
  }

  // Tray pins stand on the grid floor of the tray; lid pins go into the
  // pin holes of the standing lid. Both use red for a hit, white for a miss.
  private applyPins(
    map: Map<number, MarkerEntry>,
    parent: THREE.Group,
    shots: Shot[],
    where: 'tray' | 'lid',
  ) {
    const seen = new Set<number>()
    for (const shot of shots) {
      seen.add(shot.cell)
      const key = shot.hit ? 'hit' : 'miss'
      const existing = map.get(shot.cell)
      if (existing && existing.key === key) continue
      if (existing) parent.remove(existing.mesh)

      const geo =
        where === 'tray'
          ? shot.hit
            ? this.pegTrayHitGeo
            : this.pegMissGeo
          : shot.hit
            ? this.pegLidHitGeo
            : this.pegMissGeo
      const len =
        where === 'tray'
          ? shot.hit
            ? PEG_TRAY_HIT_LEN
            : PEG_MISS_LEN
          : shot.hit
            ? PEG_HIT_LEN
            : PEG_MISS_LEN
      const mesh = new THREE.Mesh(geo, shot.hit ? this.matHit : this.matMiss)
      mesh.castShadow = true
      const col = shot.cell % SIZE
      const row = Math.floor(shot.cell / SIZE)
      const end = BOARD_FLOOR + len / 2
      if (where === 'tray') {
        mesh.position.set(colX(col), end + 0.6, rowZ(row))
      } else {
        mesh.rotation.x = Math.PI / 2
        mesh.position.set(colX(col), lidRowY(row), PIN_FACE_Z + len / 2 + 0.6)
      }
      mesh.scale.setScalar(0.4)
      parent.add(mesh)
      map.set(shot.cell, { mesh, key })

      const drop = (k: number) => {
        const e = 1 - (1 - k) ** 3
        if (where === 'tray') mesh.position.y = end + 0.6 * (1 - e)
        else mesh.position.z = PIN_FACE_Z + len / 2 + 0.6 * (1 - e)
        mesh.scale.setScalar(0.4 + 0.6 * e)
      }
      this.tweens.push({
        t: 0,
        delay: 0,
        dur: 0.3,
        step: drop,
        done: () => {
          if (where === 'tray') mesh.position.y = end
          else mesh.position.z = PIN_FACE_Z + len / 2
          mesh.scale.setScalar(1)
        },
      })
    }
    for (const [cell, entry] of map) {
      if (seen.has(cell)) continue
      parent.remove(entry.mesh)
      map.delete(cell)
    }
  }

  private aim(): 'place' | 'fire' | null {
    const state = this.state
    if (!state || !this.loaded) return null
    if (state.phase === 'place') return state.canPlace ? 'place' : null
    if (state.phase === 'battle') return state.canFire ? 'fire' : null
    return null
  }

  private setRay(event: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect()
    if (!rect.width || !rect.height) return false
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    return true
  }

  // Cell under the pointer on the flat tray floor.
  private cellFromTray(event: PointerEvent): number | null {
    if (!this.setRay(event)) return null
    const point = new THREE.Vector3()
    if (!this.raycaster.ray.intersectPlane(this.plane, point)) return null
    const half = (SIZE / 2) * CELL
    if (Math.abs(point.x) > half || Math.abs(point.z) > half) return null
    const col = Math.floor(point.x / CELL + SIZE / 2)
    const row = Math.floor(point.z / CELL + SIZE / 2)
    if (col < 0 || col >= SIZE || row < 0 || row >= SIZE) return null
    return row * SIZE + col
  }

  // Pin hole under the pointer on the upright lid.
  private cellFromLid(event: PointerEvent): number | null {
    if (!this.setRay(event)) return null
    this.scene.updateMatrixWorld()
    const hits = this.raycaster.intersectObject(this.hitPlane, false)
    if (!hits.length) return null
    const point = this.hitPlane.worldToLocal(hits[0].point.clone())
    const half = (SIZE / 2) * CELL
    if (Math.abs(point.x) > half || Math.abs(point.y) > half) return null
    const col = Math.floor(point.x / CELL + SIZE / 2)
    const row = Math.floor(SIZE / 2 - point.y / CELL)
    if (col < 0 || col >= SIZE || row < 0 || row >= SIZE) return null
    return row * SIZE + col
  }

  private placementStart(cell: number, size: number, horizontal: boolean): number {
    const col = cell % SIZE
    const row = Math.floor(cell / SIZE)
    const maxCol = horizontal ? SIZE - size : SIZE - 1
    const maxRow = horizontal ? SIZE - 1 : SIZE - size
    return Math.min(row, maxRow) * SIZE + Math.min(col, maxCol)
  }

  private syncHover() {
    const state = this.state
    const aim = this.aim()
    const raw = this.pointerCell
    this.trayHover.visible = false
    this.lidHover.visible = false
    if (this.ghostMesh) this.ghostMesh.visible = false
    const el = this.renderer.domElement
    if (!state || !aim || !raw || raw.aim !== aim || this.pointerDown) {
      el.style.cursor = aim ? 'grab' : 'default'
      return
    }

    // Fire: highlight the pin hole on the lid.
    if (aim === 'fire') {
      if (state.lidShots.some((shot) => shot.cell === raw.cell)) {
        el.style.cursor = 'default'
        return
      }
      const col = raw.cell % SIZE
      const row = Math.floor(raw.cell / SIZE)
      this.matHover.color.setHex(this.theme.bsHoverAim)
      this.lidHover.position.set(colX(col), lidRowY(row), PIN_FACE_Z + 0.02)
      this.lidHover.visible = true
      el.style.cursor = 'pointer'
      return
    }

    // Place: highlight the tray cell and show the next ship as a ghost.
    const ship = state.nextShip
    if (!ship) {
      el.style.cursor = 'grab'
      return
    }
    const cell = this.placementStart(raw.cell, ship.size, state.horizontal)
    const startCol = cell % SIZE
    const startRow = Math.floor(cell / SIZE)
    const cells = cellsFor(cell, ship.size, state.horizontal)
    const occupied = new Set(state.fleet.flatMap((entry) => entry.cells))
    const ok = Boolean(cells && !cells.some((c) => occupied.has(c)))
    this.matHover.color.setHex(ok ? this.theme.bsHoverOk : this.theme.bsHoverBad)
    const pos = cellCenter(cell)
    this.trayHover.position.set(pos.x, BOARD_FLOOR + 0.016, pos.z)
    this.trayHover.visible = true

    const ghost = this.ghostMesh
    const geo = this.shipGeos.get(SHIP_FILES[ship.name] ?? 'destroyer')
    if (ghost && geo) {
      if (this.ghostShipName !== ship.name) {
        ghost.geometry = geo
        this.ghostShipName = ship.name
      }
      ghost.material = ok ? this.matGhostOk : this.matGhostBad
      const centerCol = state.horizontal ? startCol + (ship.size - 1) / 2 : startCol
      const centerRow = state.horizontal ? startRow : startRow + (ship.size - 1) / 2
      ghost.position.set(colX(centerCol), BOARD_FLOOR + 0.014, rowZ(centerRow))
      ghost.rotation.set(0, state.horizontal ? 0 : -Math.PI / 2, 0)
      ghost.visible = true
    }
    el.style.cursor = 'pointer'
  }

  private handlePointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    this.pointerDown = { x: event.clientX, y: event.clientY }
    this.syncHover()
  }

  private handlePointerUp = (event: PointerEvent) => {
    const down = this.pointerDown
    this.pointerDown = null
    if (!down || event.button !== 0) return
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y)
    const state = this.state
    const aim = this.aim()
    if (moved > 7 || !state || !aim) {
      this.syncHover()
      return
    }
    if (aim === 'fire') {
      const cell = this.cellFromLid(event)
      if (cell !== null) this.onFire(cell)
    } else if (state.nextShip) {
      const cell = this.cellFromTray(event)
      if (cell !== null) this.onPlace(this.placementStart(cell, state.nextShip.size, state.horizontal))
    }
    this.syncHover()
  }

  private handlePointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return
    if (this.pointerDown) {
      this.pointerCell = null
      this.renderer.domElement.style.cursor = 'grabbing'
      this.syncHover()
      return
    }
    const aim = this.aim()
    if (!aim) {
      this.pointerCell = null
      this.syncHover()
      return
    }
    const cell = aim === 'fire' ? this.cellFromLid(event) : this.cellFromTray(event)
    this.pointerCell = cell === null ? null : { aim, cell }
    this.syncHover()
  }

  private handlePointerLeave = () => {
    this.pointerCell = null
    this.syncHover()
  }

  private handleWheel = (event: WheelEvent) => {
    const state = this.state
    if (!state || !this.loaded) return
    if (state.phase !== 'place' || !state.canPlace || !state.nextShip) return
    event.preventDefault()
    event.stopPropagation()
    const now = performance.now()
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1
    this.wheelAcc += event.deltaY * unit
    if (Math.abs(this.wheelAcc) < 50 || now - this.lastRotate < 220) return
    this.wheelAcc = 0
    this.lastRotate = now
    this.onRotate()
  }

  private tick = () => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.tick)
    const now = performance.now()
    const dt = Math.min((now - this.lastTime) / 1000, 0.05)
    this.lastTime = now
    this.elapsed += dt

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

    this.controls.update()

    if (this.ghostMesh?.visible) {
      this.ghostMesh.position.y = BOARD_FLOOR + 0.014 + Math.sin(this.elapsed * 4) * 0.012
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
    this.container.removeEventListener('wheel', this.handleWheel, { capture: true })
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
    this.boardGeo?.dispose()
    this.lidGeo?.dispose()
    for (const geo of this.shipGeos.values()) geo.dispose()
    this.shipGeos.clear()
    this.pegLidHitGeo.dispose()
    this.pegMissGeo.dispose()
    this.pegTrayHitGeo.dispose()
    this.matBoard.dispose()
    this.matShip.dispose()
    this.matSunk.dispose()
    this.matHit.dispose()
    this.matMiss.dispose()
    this.matHover.dispose()
    this.matGhostOk.dispose()
    this.matGhostBad.dispose()
    this.matHitPlane.dispose()
    this.tweens = []
    this.ships.clear()
    this.trayPins.clear()
    this.lidPins.clear()

    this.renderer.dispose()
    this.renderer.forceContextLoss()
    el.remove()
  }
}
