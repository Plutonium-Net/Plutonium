/* Wallpaper Engine UI (embedded inside Plutonium).

   Discover loads live wallpapers from Wallhaven through the app backend
   (/api/wallhaven/search). Subscribe stores the wallpaper in IndexedDB and
   syncs the installed list to the user's cloud doc. OK sets the wallpaper and
   its colour theme on the Plutonium desktop. Cloud, IndexedDB, theme and
   desktop code live in the Plutonium host (window.parent.WallpaperEngineHost);
   a small localStorage fallback is used when this page is opened directly. */
(function () {
  'use strict'

  const $ = (id) => document.getElementById(id)
  const host = window.parent && window.parent !== window ? window.parent.WallpaperEngineHost : null
  const ITEMS = []

  const state = {
    tab: '',
    search: '',
    selectedId: null,          // selected wallpaper in Discover
    installedSelectedId: null, // selected wallpaper in Installed
    installed: [],             // subscribed wallpapers (from the host / cloud)
    live: false,
    query: '',
    batch: 1,
    lastPage: 1,
    loading: false,
    retryAfter: 0,
    error: '',
  }

  function byId(id) {
    return ITEMS.find((item) => item.id === id) || null
  }
  function installedById(id) {
    return state.installed.find((item) => item.id === id) || null
  }
  function isInstalled(id) {
    return state.installed.some((item) => item.id === id)
  }
  function activeItem() {
    if (state.tab === 'installed') return installedById(state.installedSelectedId)
    return byId(state.selectedId)
  }
  function visibleItems() {
    if (state.live) return ITEMS.slice()
    const query = state.search.trim().toLowerCase()
    return ITEMS.filter((item) => {
      if (!query) return true
      return [item.title, item.type, (item.tags || []).join(' ')].join(' ').toLowerCase().includes(query)
    })
  }

  /* ------------------------------------------------------------ fallback */

  function localStorageBridge() {
    function read() {
      try {
        const raw = JSON.parse(localStorage.getItem('we-installed') || '[]')
        return { installed: Array.isArray(raw) ? raw : [], current: null }
      } catch (error) {
        return { installed: [], current: null }
      }
    }
    function write(installed) {
      try { localStorage.setItem('we-installed', JSON.stringify(installed)) } catch (error) { /* ignore */ }
    }
    return {
      loadState: async () => read(),
      subscribe: () => () => {},
      install: async (item) => {
        const data = read()
        if (!data.installed.some((entry) => entry.id === item.id)) data.installed.unshift(item)
        write(data.installed)
        return { ok: true }
      },
      uninstall: async (id) => {
        write(read().installed.filter((entry) => entry.id !== id))
        return { ok: true }
      },
      use: async () => ({ ok: false, error: 'Open Wallpaper Engine inside Plutonium to set the wallpaper.' }),
      disable: async () => ({ ok: false, error: 'Open Wallpaper Engine inside Plutonium to change this.' }),
    }
  }

  const bridge = host || localStorageBridge()

  function refOf(item) {
    return {
      id: item.id,
      wallhavenId: item.wallhavenId || (item.id.startsWith('wh-') ? item.id.slice(3) : ''),
      title: item.title,
      preview: item.preview || '',
      full: item.full || item.preview || '',
      resolution: item.resolution || '',
      quality: item.quality || '',
      size: item.size || '',
      type: item.type || 'scene',
    }
  }

  /* ------------------------------------------------------------- toast */

  let toastTimer = 0
  function toast(text) {
    const node = $('toast')
    node.textContent = text
    node.classList.add('is-on')
    window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => node.classList.remove('is-on'), 2400)
  }

  /* ------------------------------------------------------- host state */

  function applyHostState(next) {
    if (!next) return
    state.installed = Array.isArray(next.installed) ? next.installed.slice() : []
    const currentId = next.current ? next.current.id : null
    if (!installedById(state.installedSelectedId)) {
      state.installedSelectedId = currentId && installedById(currentId)
        ? currentId
        : state.installed.length ? state.installed[0].id : null
    }
    renderInstalled()
    refreshSelection()
    renderDetails()
    updateDetailbar()
  }

  /* -------------------------------------------------------------- cards */

  function makeCard(item, options) {
    const context = options && options.context === 'installed' ? 'installed' : 'discover'
    const selected = context === 'installed'
      ? state.installedSelectedId === item.id
      : state.selectedId === item.id
    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'card' + (selected ? ' is-selected' : '')
    if (options && typeof options.index === 'number') card.style.setProperty('--i', String(Math.min(options.index, 11)))
    card.dataset.id = item.id
    card.dataset.context = context
    if (options && options.compact) card.classList.add('card--compact')
    card.title = item.title

    const img = document.createElement('img')
    img.src = item.preview
    img.alt = ''
    img.loading = 'lazy'
    img.draggable = false
    img.addEventListener('error', () => {
      if (item.full && img.src !== item.full) img.src = item.full
    })
    card.append(img)

    const badge = document.createElement('span')
    badge.className = 'card__badge'
    badge.innerHTML = '<span class="msi">auto_awesome</span>'
    card.append(badge)

    const title = document.createElement('span')
    title.className = 'card__title'
    title.textContent = item.title
    card.append(title)

    card.addEventListener('click', () => {
      if (context === 'installed') selectInstalled(item.id)
      else select(item.id)
    })
    return card
  }

  /* --------------------------------------------------------- installed */

  function renderInstalled() {
    const grid = $('gridInstalled')
    grid.textContent = ''
    const hasItems = state.installed.length > 0
    grid.hidden = !hasItems
    $('emptyInstalled').hidden = hasItems
    if (!hasItems) return
    const fragment = document.createDocumentFragment()
    state.installed.forEach((item) => fragment.append(makeCard(item, { context: 'installed' })))
    grid.append(fragment)
  }

  /* ---------------------------------------------------------- discover */

  const DISCOVER_ROWS = [
    { title: 'Recent Approved Wallpapers', icon: 'auto_awesome', items: (list) => list.slice(0, 8) },
    { title: 'Popular right now', icon: 'local_fire_department', items: (list) => list.slice(7, 15) },
    { title: 'Top Picks', icon: 'auto_awesome', items: (list) => list.slice(-8).reverse() },
  ]

  function renderRows() {
    const wrap = $('discoverRows')
    wrap.textContent = ''
    const list = visibleItems()
    DISCOVER_ROWS.forEach((row) => {
      const items = row.items(list)
      if (!items.length) return
      const section = document.createElement('section')
      section.className = 'row'

      const head = document.createElement('div')
      head.className = 'row__head'
      const icon = document.createElement('span')
      icon.className = 'msi'
      icon.textContent = row.icon
      const title = document.createElement('h2')
      title.textContent = row.title
      head.append(icon, title)
      section.append(head)

      const rowWrap = document.createElement('div')
      rowWrap.className = 'row__wrap'

      const left = document.createElement('button')
      left.type = 'button'
      left.className = 'row__arrow row__arrow--left'
      left.innerHTML = '<span class="msi">chevron_left</span>'
      left.setAttribute('aria-label', 'Scroll left')
      const right = document.createElement('button')
      right.type = 'button'
      right.className = 'row__arrow row__arrow--right'
      right.innerHTML = '<span class="msi">chevron_right</span>'
      right.setAttribute('aria-label', 'Scroll right')

      const track = document.createElement('div')
      track.className = 'row__track'
      items.forEach((item, index) => track.append(makeCard(item, { compact: true, index })))

      left.addEventListener('click', () => track.scrollBy({ left: -360, behavior: 'smooth' }))
      right.addEventListener('click', () => track.scrollBy({ left: 360, behavior: 'smooth' }))

      rowWrap.append(left, track, right)
      section.append(rowWrap)

      if (row === DISCOVER_ROWS[0]) {
        const actions = document.createElement('div')
        actions.className = 'row__actions'
        const more = document.createElement('button')
        more.type = 'button'
        more.className = 'row__see'
        more.textContent = 'see more'
        more.addEventListener('click', scrollMoreIntoView)
        const fav = document.createElement('button')
        fav.type = 'button'
        fav.className = 'row__arrowbtn'
        fav.title = 'Show top picks'
        fav.innerHTML = '<span class="msi msi--sm">star</span>'
        fav.addEventListener('click', () => toast('Top picks are in the third row.'))
        actions.append(fav, more)
        section.append(actions)
      }
      wrap.append(section)
    })
    if (!list.length) {
      const wrapEmpty = document.createElement('div')
      wrapEmpty.className = 'discover-empty'
      const text = document.createElement('p')
      text.className = 'empty'
      text.textContent = state.loading
        ? 'Loading wallpapers from Wallhaven…'
        : state.error || 'No wallpapers match your search.'
      wrapEmpty.append(text)
      if (state.error && !state.loading) {
        const retry = document.createElement('button')
        retry.type = 'button'
        retry.className = 'btn btn--soft'
        retry.textContent = 'Try again'
        retry.addEventListener('click', () => {
          state.error = ''
          loadWallhaven({ query: state.query, batch: 1 })
        })
        wrapEmpty.append(retry)
      }
      wrap.append(wrapEmpty)
    }
  }

  function scrollMoreIntoView() {
    const view = $('view-discover')
    const head = document.querySelector('.more-head')
    if (view && head) view.scrollTo({ top: head.offsetTop - 8, behavior: 'smooth' })
  }

  function renderMoreGrid() {
    const grid = $('moreGrid')
    grid.textContent = ''
    const fragment = document.createDocumentFragment()
    visibleItems().forEach((item) => fragment.append(makeCard(item)))
    grid.append(fragment)
    updateMoreStatus()
  }

  function appendMoreGrid(items) {
    const grid = $('moreGrid')
    const fragment = document.createDocumentFragment()
    items.forEach((item) => fragment.append(makeCard(item)))
    grid.append(fragment)
    updateMoreStatus()
  }

  function updateMoreStatus() {
    const status = $('moreStatus')
    const total = visibleItems().length
    if (state.loading && total > 0) {
      status.textContent = 'Loading more wallpapers…'
      status.hidden = false
    } else if (state.live && !state.loading && state.batch >= state.lastPage && total > 0) {
      status.textContent = 'That is all for now.'
      status.hidden = false
    } else {
      status.hidden = true
    }
  }

  /* -------------------------------------------------------------- views */

  function renderDiscover() {
    renderRows()
    renderMoreGrid()
  }
  function renderViews() {
    renderInstalled()
    renderDiscover()
  }

  function updateDetailbar() {
    const item = activeItem()
    $('detailbar').hidden = !item
    // Only installed wallpapers can be set (OK / Cancel), so Discover shows
    // just the Subscribe button.
    $('detailsConfirm').hidden = state.tab !== 'installed'
  }

  let viewAnimationTimer = 0
  function setTab(tab) {
    const changed = state.tab !== tab
    state.tab = tab
    document.querySelectorAll('.tab').forEach((button) => {
      const on = button.dataset.tab === tab
      button.classList.toggle('is-active', on)
      button.setAttribute('aria-selected', on ? 'true' : 'false')
    })
    $('view-installed').hidden = tab !== 'installed'
    $('view-discover').hidden = tab !== 'discover'

    if (tab === 'installed') {
      if (!installedById(state.installedSelectedId)) {
        state.installedSelectedId = state.installed.length ? state.installed[0].id : null
      }
    } else if (!byId(state.selectedId)) {
      state.selectedId = ITEMS.length ? ITEMS[0].id : null
    }
    refreshSelection()
    renderDetails()
    updateDetailbar()

    if (!changed) return
    const content = document.querySelector('.content')
    content.classList.remove('is-switching')
    void content.offsetWidth
    content.classList.add('is-switching')
    window.clearTimeout(viewAnimationTimer)
    const outgoing = tab === 'installed' ? $('view-discover') : $('view-installed')
    outgoing.classList.remove('view-in')
    const incoming = tab === 'installed' ? $('view-installed') : $('view-discover')
    incoming.classList.remove('view-in')
    void incoming.offsetWidth
    incoming.classList.add('view-in')
    viewAnimationTimer = window.setTimeout(() => incoming.classList.remove('view-in'), 1050)
  }

  function refreshSelection() {
    document.querySelectorAll('.card').forEach((card) => {
      const context = card.dataset.context === 'installed' ? 'installed' : 'discover'
      const id = context === 'installed' ? state.installedSelectedId : state.selectedId
      card.classList.toggle('is-selected', card.dataset.id === id)
    })
  }

  function select(id) {
    if (!byId(id)) return
    state.selectedId = id
    refreshSelection()
    renderDetails()
    updateDetailbar()
  }
  function selectInstalled(id) {
    if (!installedById(id)) return
    state.installedSelectedId = id
    refreshSelection()
    renderDetails()
    updateDetailbar()
  }

  /* ----------------------------------------------------------- details */

  function renderDetails() {
    const item = activeItem()
    if (!item) return
    const preview = $('detailPreview')
    preview.src = item.preview
    preview.alt = item.title
    $('detailTitle').textContent = item.title

    const meta = $('detailMeta')
    meta.textContent = ''
    ;[item.resolution, item.quality, item.size].forEach((text) => {
      if (!text) return
      const pill = document.createElement('span')
      pill.className = 'pill'
      pill.textContent = text
      meta.append(pill)
    })
    updateSubscribe()
  }

  function updateSubscribe() {
    const item = activeItem()
    const on = item ? isInstalled(item.id) : false
    $('subscribeLabel').textContent = on ? 'Subscribed' : 'Subscribe'
    const button = $('subscribeBtn')
    button.classList.toggle('is-off', !on)
    button.querySelector('.msi').textContent = on ? 'check' : 'add'
  }

  /* --------------------------------------------------------- wallhaven */

  function mapWallhaven(item) {
    const id = String(item.id || '')
    return {
      id: 'wh-' + id,
      wallhavenId: id,
      title: item.title || 'Wallhaven #' + id,
      type: 'scene',
      tags: ['Wallhaven', item.category, item.purity].filter(Boolean),
      preview: item.preview,
      full: item.full || item.preview,
      link: item.page,
      resolution: item.resolution,
      quality: item.quality,
      size: item.size,
    }
  }

  // Development uses the Vite middleware (/api/wallhaven). Production uses the
  // Cloudflare Worker at api.plutoniumnet.work (CORS is open).
  function searchBase() {
    const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost'
    return local ? '/api/wallhaven/search' : 'https://api.plutoniumnet.work/wallpaper/search'
  }

  async function fetchWallhavenSearch(params) {
    const response = await fetch(searchBase() + '?' + params.toString())
    if (!response.ok) throw new Error('HTTP ' + response.status)
    return response.json()
  }

  // Wallpaper names are cached in Firebase by id. The names endpoint reads the
  // Firebase cache first, then fetches only the remaining names from Wallhaven.
  // Search does not wait for unknown names; the client asks for them in small
  // groups after the list is shown, so Wallhaven detail calls stay in budget.
  function namesBase() {
    const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost'
    return local ? '/api/wallhaven/names' : 'https://api.plutoniumnet.work/wallpaper/names'
  }

  async function loadNames(items) {
    const missing = items
      .filter((item) => item && item.wallhavenId && item.title === 'Wallhaven #' + item.wallhavenId)
      .map((item) => item.wallhavenId)
    const ids = [...new Set(missing)].slice(0, 12)
    if (!ids.length) return
    try {
      const response = await fetch(namesBase() + '?ids=' + encodeURIComponent(ids.join(',')))
      if (!response.ok) return
      const data = await response.json()
      const names = data && data.names ? data.names : {}
      let changed = false
      ITEMS.forEach((item) => {
        const name = names[item.wallhavenId]
        if (name && item.title === 'Wallhaven #' + item.wallhavenId) {
          item.title = name
          changed = true
        }
      })
      if (changed) {
        renderRows()
        renderMoreGrid()
        refreshSelection()
        renderDetails()
        updateDetailbar()
      }
    } catch (error) { /* names are optional */ }
  }

  async function loadWallhaven(options) {
    const query = options && typeof options.query === 'string' ? options.query : state.query
    const batch = options && options.batch ? options.batch : 1
    const append = Boolean(options && options.append)
    if (state.loading) return
    state.loading = true
    state.error = ''
    const view = $('view-discover')
    if (!append) {
      renderRows()
      $('moreGrid').textContent = ''
      updateMoreStatus()
    } else {
      view.classList.remove('view-in')
      updateMoreStatus()
    }
    try {
      const params = new URLSearchParams({ batch: String(batch) })
      if (query) params.set('q', query)
      const data = await fetchWallhavenSearch(params)
      const incoming = (data.items || []).map(mapWallhaven)
      if (!append) ITEMS.length = 0
      const added = []
      incoming.forEach((item) => {
        if (byId(item.id)) return
        ITEMS.push(item)
        added.push(item)
      })
      state.live = true
      state.query = query
      state.batch = data.batch || batch
      state.lastPage = data.lastPage || batch
      if (!byId(state.selectedId)) {
        state.selectedId = ITEMS.length ? ITEMS[0].id : null
      }
      state.loading = false
      if (append) {
        appendMoreGrid(added)
        refreshSelection()
      } else {
        renderDiscover()
        refreshSelection()
      }
      renderDetails()
      updateDetailbar()
      loadNames(append ? added : ITEMS.slice(0, 24))
    } catch (error) {
      state.loading = false
      if (!append) {
        state.error = 'Could not load wallpapers from Wallhaven. Check your connection and try again.'
        renderDiscover()
        renderDetails()
        updateDetailbar()
      } else {
        state.retryAfter = Date.now() + 4000
        updateMoreStatus()
        toast('Could not load more wallpapers. Scroll again to retry.')
      }
    }
  }

  /* -------------------------------------------------------------- events */

  document.querySelectorAll('.tab').forEach((button) => {
    button.addEventListener('click', () => setTab(button.dataset.tab))
  })

  $('browseBtn').addEventListener('click', () => setTab('discover'))

  let searchTimer = 0
  $('searchInput').addEventListener('input', (event) => {
    state.search = event.target.value
    window.clearTimeout(searchTimer)
    searchTimer = window.setTimeout(() => {
      if (state.live) loadWallhaven({ query: state.search.trim(), batch: 1 })
      else renderDiscover()
    }, 350)
  })

  // Lazy load the next 50 wallpapers as the Discover feed scrolls near the bottom.
  $('view-discover').addEventListener('scroll', (event) => {
    const view = event.currentTarget
    if (!state.live || state.loading || state.batch >= state.lastPage) return
    if (Date.now() < state.retryAfter) return
    if (view.scrollTop + view.clientHeight >= view.scrollHeight - 120) {
      loadWallhaven({ query: state.query, batch: state.batch + 1, append: true })
    }
  })

  // Subscribe / unsubscribe: a subscription installs the wallpaper (image
  // saved in IndexedDB, list synced to the cloud) and it shows in Installed.
  $('subscribeBtn').addEventListener('click', async () => {
    const item = activeItem()
    if (!item) return
    const button = $('subscribeBtn')
    if (button.disabled) return
    button.disabled = true
    try {
      if (isInstalled(item.id)) {
        const result = await bridge.uninstall(item.id)
        if (result && result.ok === false) {
          toast(result.error || 'Could not remove this wallpaper.')
          return
        }
        if (!host) applyHostState(await bridge.loadState())
        refreshSelection()
        renderDetails()
        updateDetailbar()
        toast('Unsubscribed from ' + item.title + '.')
      } else {
        const result = await bridge.install(refOf(item))
        if (!result || result.ok === false) {
          toast((result && result.error) || 'Could not install this wallpaper.')
          return
        }
        if (!host) applyHostState(await bridge.loadState())
        refreshSelection()
        updateSubscribe()
        updateDetailbar()
        toast('Subscribed to ' + item.title + '. It is now in Installed.')
      }
    } finally {
      button.disabled = false
    }
  })

  $('okBtn').addEventListener('click', async () => {
    // Wallpapers can only be set from the Installed tab.
    if (state.tab !== 'installed') return
    const item = activeItem()
    if (!item || !isInstalled(item.id)) { toast('Nothing selected.'); return }
    const button = $('okBtn')
    if (button.disabled) return
    button.disabled = true
    try {
      const result = await bridge.use(refOf(item))
      if (!result || result.ok === false) {
        toast((result && result.error) || 'Could not set this wallpaper.')
        return
      }
      toast('Set "' + item.title + '" as the wallpaper and theme.')
    } finally {
      button.disabled = false
    }
  })

  $('cancelBtn').addEventListener('click', () => {
    toast('Closed without changes.')
  })

  // "Use theme" (right of the Discover tab): turn the Wallpaper Engine
  // wallpaper off and go back to the Plutonium colour scheme.
  $('useThemeBtn').addEventListener('click', async () => {
    const button = $('useThemeBtn')
    if (button.disabled) return
    button.disabled = true
    try {
      const result = await bridge.disable()
      if (!result || result.ok === false) {
        toast((result && result.error) || 'Could not disable the wallpaper.')
        return
      }
      if (!host) applyHostState(await bridge.loadState())
      toast('Wallpaper Engine wallpaper disabled. Using your theme.')
    } finally {
      button.disabled = false
    }
  })

  /* --------------------------------------------------------------- boot */

  async function boot() {
    if (!host) toast('Open Wallpaper Engine inside Plutonium to save wallpapers.')
    // The sidebar fade on the left of the background layer uses the sidebar colour.
    try {
      if (host) {
        const sidebarBg = getComputedStyle(window.parent.document.documentElement).getPropertyValue('--menu-bg').trim()
        if (sidebarBg) document.documentElement.style.setProperty('--sidebar-bg', sidebarBg)
      }
    } catch (error) { /* ignore */ }
    try {
      applyHostState(await bridge.loadState())
    } catch (error) {
      applyHostState({ installed: [], current: null })
    }
    if (host && typeof bridge.subscribe === 'function') {
      bridge.subscribe((next) => applyHostState(next))
    }
    setTab('installed')
    updateDetailbar()
    loadWallhaven({ query: '', batch: 1 })
  }

  boot()
  void renderViews
})()
