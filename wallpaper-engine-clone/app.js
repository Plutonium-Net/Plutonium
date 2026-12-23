/* Wallpaper Engine clone interactions: tabs, grids, discover rows, details bar.
   Wallpapers come live from the Wallhaven API through /api/wallhaven/search
   (proxied by server.py). If that fails, the example wallpapers in data.js
   are used instead so the UI still works. */
(function () {
  'use strict'

  const EXAMPLE_ITEMS = (window.WE_ITEMS || []).slice()
  const SIZES = ['2 MB', '4 MB', '9 MB', '14 MB', '32 MB', '51 MB', '138 MB', '204 MB', '405 MB']
  const ITEMS = []

  // Stable pseudo-random value per item, so reloads keep the same look.
  function hash(text) {
    let value = 2166136261
    for (let i = 0; i < text.length; i += 1) {
      value ^= text.charCodeAt(i)
      value = Math.imul(value, 16777619)
    }
    return Math.abs(value)
  }
  function decorate(item) {
    const h = hash(item.id)
    if (!item.rating) item.rating = 3 + (h % 3)
    if (!item.hue) item.hue = h % 360
    if (!item.size) item.size = SIZES[h % SIZES.length]
    if (!item.resolution) item.resolution = item.type === 'video' ? '1920 x 1080' : '3840 x 2160'
    if (!item.quality) item.quality = item.type === 'video' ? 'Full HD' : '4K UHD'
    return item
  }
  EXAMPLE_ITEMS.forEach(decorate)

  const $ = (id) => document.getElementById(id)

  const state = {
    tab: '',
    search: '',
    selectedId: null,
    subscribed: new Set(),
    rating: {},
    live: false,       // true when ITEMS come from Wallhaven
    query: '',         // search text sent to Wallhaven
    page: 1,
    lastPage: 1,
    loading: false,
  }

  function byId(id) {
    return ITEMS.find((item) => item.id === id) || null
  }
  function visibleItems() {
    if (state.live) return ITEMS.slice()
    const query = state.search.trim().toLowerCase()
    return EXAMPLE_ITEMS.filter((item) => {
      if (!query) return true
      return [item.title, item.type, (item.tags || []).join(' ')].join(' ').toLowerCase().includes(query)
    })
  }

  /* ------------------------------------------------------------- toast */

  let toastTimer = 0
  function toast(text) {
    const node = $('toast')
    node.textContent = text
    node.classList.add('is-on')
    window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => node.classList.remove('is-on'), 2200)
  }

  /* -------------------------------------------------------------- cards */

  function makeCard(item, options) {
    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'card' + (item.id === state.selectedId ? ' is-selected' : '')
    if (options && typeof options.index === 'number') card.style.setProperty('--i', String(Math.min(options.index, 11)))
    card.dataset.id = item.id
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
    badge.innerHTML = '<span class="msi">' + (item.type === 'video' ? 'movie' : 'auto_awesome') + '</span>'
    card.append(badge)

    const title = document.createElement('span')
    title.className = 'card__title'
    title.textContent = item.title
    card.append(title)

    card.addEventListener('click', () => select(item.id))
    return card
  }

  function renderGrid(containerId, list, append) {
    const container = $(containerId)
    const fragment = document.createDocumentFragment()
    list.forEach((item, index) => fragment.append(makeCard(item, { index })))
    if (append) container.append(fragment)
    else {
      container.textContent = ''
      container.append(fragment)
    }
  }

  const DISCOVER_ROWS = [
    { title: 'Recent Approved Wallpapers', icon: 'auto_awesome', items: (list) => list.slice(0, 8) },
    { title: 'Popular right now', icon: 'local_fire_department', items: (list) => list.slice(7, 15).concat(list.slice(0, 1)) },
    { title: 'Top Picks', icon: 'star', items: (list) => list.slice().reverse().slice(0, 8) },
  ]

  function renderDiscover() {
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
        more.addEventListener('click', () => setTab('installed'))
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
    if (!list.length && !state.loading) {
      const empty = document.createElement('p')
      empty.className = 'empty'
      empty.textContent = 'No wallpapers match your search.'
      wrap.append(empty)
    }
  }

  /* -------------------------------------------------------------- views */

  function renderViews() {
    const list = visibleItems()
    renderGrid('gridInstalled', list)
    renderDiscover()
    $('emptyInstalled').hidden = list.length > 0 || state.loading
  }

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

    if (!changed) return
    // Grand switch: blue sweep across the panel, then the new view slides in
    // while its cards rise one after another.
    const content = document.querySelector('.content')
    content.classList.remove('is-switching')
    void content.offsetWidth
    content.classList.add('is-switching')
    const incoming = tab === 'installed' ? $('view-installed') : $('view-discover')
    incoming.classList.remove('view-in')
    void incoming.offsetWidth
    incoming.classList.add('view-in')
  }

  function refreshSelection() {
    document.querySelectorAll('.card').forEach((card) => {
      card.classList.toggle('is-selected', card.dataset.id === state.selectedId)
    })
  }

  function select(id) {
    if (!byId(id)) return
    state.selectedId = id
    refreshSelection()
    renderDetails()
  }

  /* ------------------------------------------------------------ details */

  function renderDetails() {
    const item = byId(state.selectedId)
    if (!item) return
    const preview = $('detailPreview')
    preview.src = item.preview
    preview.alt = item.title
    $('detailTitle').textContent = item.title

    const meta = $('detailMeta')
    meta.textContent = ''
    ;[item.resolution, item.quality, item.size].forEach((text) => {
      const pill = document.createElement('span')
      pill.className = 'pill'
      pill.textContent = text
      meta.append(pill)
    })
    renderStars()
    updateSubscribe()
  }

  function renderStars() {
    const value = state.rating[state.selectedId] || 0
    $('stars').querySelectorAll('button').forEach((button) => {
      button.classList.toggle('is-on', Number(button.dataset.star) <= value)
    })
  }

  function updateSubscribe() {
    const on = state.subscribed.has(state.selectedId)
    $('subscribeLabel').textContent = on ? 'Subscribed' : 'Subscribe'
    const button = $('subscribeBtn')
    button.classList.toggle('is-off', !on)
    button.querySelector('.msi').textContent = on ? 'check' : 'add'
  }

  /* ----------------------------------------------------------- wallhaven */

  function mapWallhaven(item) {
    const mapped = decorate({
      id: 'wh-' + item.id,
      wallhavenId: item.id,
      title: item.title || 'Wallhaven #' + item.id,
      type: 'scene',
      tags: ['Wallhaven', item.category, item.purity],
      preview: item.preview,
      full: item.full,
      link: item.page,
      resolution: item.resolution,
      quality: item.quality,
      size: item.category,
    })
    return mapped
  }

  function showLoading() {
    state.loading = true
    const grid = $('gridInstalled')
    grid.textContent = ''
    const note = document.createElement('p')
    note.className = 'empty'
    note.style.gridColumn = '1 / -1'
    note.textContent = 'Loading wallpapers from Wallhaven…'
    grid.append(note)
    $('emptyInstalled').hidden = true
  }

  async function loadWallhaven(options) {
    const query = options && typeof options.query === 'string' ? options.query : state.query
    const page = options && options.page ? options.page : 1
    const append = Boolean(options && options.append)
    if (state.loading && !append) return
    if (!append) showLoading()
    state.loading = true
    try {
      const params = new URLSearchParams({ page: String(page) })
      if (query) params.set('q', query)
      const response = await fetch('/api/wallhaven/search?' + params.toString())
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const data = await response.json()
      const incoming = (data.items || []).map(mapWallhaven)
      if (!append) {
        ITEMS.length = 0
        state.subscribed.clear()
      }
      incoming.forEach((item) => {
        if (byId(item.id)) return
        ITEMS.push(item)
        state.subscribed.add(item.id)
        state.rating[item.id] = item.rating
      })
      state.live = true
      state.query = query
      state.page = data.page || page
      state.lastPage = data.lastPage || page
      if (!byId(state.selectedId)) {
        state.selectedId = ITEMS.length ? ITEMS[0].id : null
      }
      state.loading = false
      renderViews()
      if (append) refreshSelection()
      if (state.selectedId) renderDetails()
    } catch (error) {
      state.loading = false
      if (!state.live) {
        // Fall back to the bundled examples when Wallhaven is not reachable.
        ITEMS.length = 0
        EXAMPLE_ITEMS.forEach((item) => {
          ITEMS.push(item)
          state.rating[item.id] = item.rating
        })
        state.subscribed = new Set(ITEMS.map((item) => item.id))
        state.selectedId = ITEMS.length ? ITEMS[0].id : null
        renderViews()
        if (state.selectedId) renderDetails()
        toast('Wallhaven is not reachable. Showing example wallpapers.')
      } else {
        renderViews()
        toast('Could not load more wallpapers from Wallhaven.')
      }
    }
  }

  /* ------------------------------------------------------------- events */

  document.querySelectorAll('.tab').forEach((button) => {
    button.addEventListener('click', () => setTab(button.dataset.tab))
  })

  let searchTimer = 0
  $('searchInput').addEventListener('input', (event) => {
    state.search = event.target.value
    window.clearTimeout(searchTimer)
    searchTimer = window.setTimeout(() => {
      if (state.live) loadWallhaven({ query: state.search.trim(), page: 1 })
      else renderViews()
    }, 350)
  })

  // Load more wallpapers as the installed grid scrolls near the bottom.
  $('view-installed').addEventListener('scroll', (event) => {
    const view = event.currentTarget
    if (!state.live || state.loading || state.page >= state.lastPage) return
    if (view.scrollTop + view.clientHeight >= view.scrollHeight - 60) {
      loadWallhaven({ query: state.query, page: state.page + 1, append: true })
    }
  })

  $('stars').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-star]')
    if (!button) return
    state.rating[state.selectedId] = Number(button.dataset.star)
    renderStars()
  })

  $('subscribeBtn').addEventListener('click', () => {
    const id = state.selectedId
    if (!id) return
    if (state.subscribed.has(id)) state.subscribed.delete(id)
    else state.subscribed.add(id)
    updateSubscribe()
    toast(state.subscribed.has(id) ? 'Subscribed to ' + byId(id).title : 'Unsubscribed.')
  })

  $('okBtn').addEventListener('click', () => {
    const item = byId(state.selectedId)
    toast(item ? 'Applied "' + item.title + '".' : 'Nothing selected.')
  })

  $('cancelBtn').addEventListener('click', () => {
    toast('Closed without changes.')
  })

  /* --------------------------------------------------------------- boot */

  setTab('installed')
  loadWallhaven({ query: '', page: 1 })
})()
