const $ = (selector) => document.querySelector(selector)
const RECENT_KEY = 'ms_nav_recent'
const PROJECT_URL = 'https://github.com/hwdpw/MapleStart'
const MAX_RECENT = 8

const state = {
  categories: [],
  sites: [],
  filter: 'all',
  query: '',
  recents: []
}

init()

async function init() {
  try {
    const [navResponse, configResponse] = await Promise.all([
      fetch('/api/nav'),
      fetch('/api/config')
    ])
    if (navResponse.ok) {
      const data = await navResponse.json()
      state.categories = data.categories || []
      state.sites = data.sites || []
    }
    if (configResponse.ok) {
      const config = await configResponse.json()
      applyBackgrounds(config.settings || {})
    }
  } catch {}

  state.recents = loadRecents()
  applyTheme()
  bind()
  renderChips()
  render()
  updateClock()
  setInterval(updateClock, 30000)
  setInterval(applyTheme, 60000)
  $('#loading').classList.add('hidden')
}

function bind() {
  $('#search').addEventListener('input', (event) => {
    state.query = event.target.value
    render()
  })
  $('#search').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.target.value = ''
      state.query = ''
      render()
      event.target.blur()
    }
    if (event.key === 'Enter' && state.query.trim()) {
      const first = $('#content .site')
      if (first) first.click()
    }
  })
  $('#chips').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-filter]')
    if (!button) return
    state.filter = button.dataset.filter
    state.query = ''
    $('#search').value = ''
    renderChips()
    render()
  })
  $('#go').addEventListener('click', openGo)
  $('#content').addEventListener('click', (event) => {
    const site = event.target.closest('.site')
    if (site) recordRecent(Number(site.dataset.id))
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) {
      event.preventDefault()
      $('#search').focus()
    }
  })
}

function renderChips() {
  const hasPinned = state.sites.some((site) => site.isPinned)
  const hasRecent = recentSites().length > 0
  if (state.filter === 'pinned' && !hasPinned) state.filter = 'all'
  if (state.filter === 'recent' && !hasRecent) state.filter = 'all'

  const chips = [`<button data-filter="all">全部</button>`]
  if (hasPinned) chips.push(`<button data-filter="pinned">常用</button>`)
  if (hasRecent) chips.push(`<button data-filter="recent">最近</button>`)
  for (const category of state.categories) {
    if (!sitesOfCategory(category.id).length) continue
    chips.push(`<button data-filter="${category.id}">${esc(category.name)}</button>`)
  }
  if (state.sites.some((site) => !site.categoryId)) {
    chips.push(`<button data-filter="none">未分类</button>`)
  }
  $('#chips').innerHTML = chips.join('')
  for (const button of $('#chips').querySelectorAll('button')) {
    button.classList.toggle('active', button.dataset.filter === state.filter)
  }
}

function render() {
  const query = state.query.trim().toLowerCase()
  let html = ''

  if (query) {
    const matches = state.sites.filter((site) => matchesQuery(site, query))
    html = group('结果', matches)
  } else if (state.filter === 'pinned') {
    html = group('常用', state.sites.filter((site) => site.isPinned))
  } else if (state.filter === 'recent') {
    html = group('最近', recentSites())
  } else if (state.filter === 'none') {
    html = group('未分类', state.sites.filter((site) => !site.categoryId))
  } else if (state.filter !== 'all') {
    const category = state.categories.find((item) => String(item.id) === state.filter)
    html = group(category ? category.name : '未分类', sitesOfCategory(state.filter))
  } else {
    const pinned = state.sites.filter((site) => site.isPinned)
    const recent = recentSites()
    html = group('常用', pinned) + group('最近', recent)
    for (const category of state.categories) {
      html += group(category.name, sitesOfCategory(category.id))
    }
    html += group('未分类', state.sites.filter((site) => !site.categoryId))
  }

  $('#content').innerHTML = html
  $('#empty').hidden = Boolean(html)
  bindIconFallbacks()
}

function group(title, sites) {
  if (!sites.length) return ''
  return `
    <section class="group">
      <h2>${esc(title)}<span>${sites.length}</span></h2>
      <div class="sites">${sites.map(tile).join('')}</div>
    </section>`
}

function tile(site) {
  return `
    <a class="site" href="${esc(site.url)}" target="_blank" rel="noopener" data-id="${site.id}">
      <span class="site-icon" data-name="${esc(site.name)}">${iconHtml(site)}</span>
      <span class="site-body">
        <span class="site-name">${esc(site.name)}${site.isPinned ? '<span class="pin">★</span>' : ''}</span>
        <span class="site-desc">${esc(site.description || hostOf(site.url))}</span>
      </span>
      <span class="site-arrow">↗</span>
    </a>`
}

function iconHtml(site) {
  if (site.iconSvg) return `<img src="${svgDataUrl(site.iconSvg)}" alt="" loading="lazy" />`
  if (site.iconUrl) return `<img src="${esc(site.iconUrl)}" alt="" loading="lazy" />`
  return letterHtml(site.name)
}

function letterHtml(name) {
  const letter = String(name || '?').trim().slice(0, 1).toUpperCase()
  let hash = 0
  for (let i = 0; i < String(name).length; i++) hash = (hash * 31 + String(name).charCodeAt(i)) % 360
  return `<span class="letter" style="--h:${hash}">${esc(letter)}</span>`
}

function bindIconFallbacks() {
  for (const image of document.querySelectorAll('.site-icon img')) {
    image.addEventListener('error', () => {
      image.parentElement.innerHTML = letterHtml(image.parentElement.dataset.name || '?')
    }, { once: true })
  }
}

function sitesOfCategory(id) {
  return state.sites.filter((site) => String(site.categoryId) === String(id))
}

function matchesQuery(site, query) {
  return [site.name, site.description, site.url, hostOf(site.url)]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(query))
}

function recentSites() {
  return state.recents
    .map((id) => state.sites.find((site) => site.id === id))
    .filter(Boolean)
}

function loadRecents() {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(value) ? value.filter(Number.isInteger).slice(0, MAX_RECENT) : []
  } catch {
    return []
  }
}

function recordRecent(id) {
  if (!Number.isInteger(id)) return
  state.recents = [id, ...state.recents.filter((item) => item !== id)].slice(0, MAX_RECENT)
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(state.recents)) } catch {}
}

function openGo() {
  // 没有输入时前往项目地址；有搜索时打开第一个结果。
  if (!state.query.trim()) {
    window.open(PROJECT_URL, '_blank', 'noopener,noreferrer')
    return
  }
  const first = $('#content .site')
  if (!first) {
    window.open(PROJECT_URL, '_blank', 'noopener,noreferrer')
    return
  }
  recordRecent(Number(first.dataset.id))
  window.open(first.href, '_blank', 'noopener,noreferrer')
}

function applyBackgrounds(settings) {
  const day = settings.bgDay || '/img/bg-day.jpg'
  const night = settings.bgNight || '/img/bg-night.jpg'
  document.documentElement.style.setProperty('--bg-day', `url(${JSON.stringify(day)})`)
  document.documentElement.style.setProperty('--bg-night', `url(${JSON.stringify(night)})`)
}

function applyTheme() {
  const hour = new Date().getHours()
  document.documentElement.dataset.theme = hour >= 6 && hour < 18 ? 'day' : 'night'
}

function updateClock() {
  $('#clock').textContent = new Intl.DateTimeFormat('zh-CN', {
    month: 'short', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit'
  }).format(new Date())
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url }
}

function svgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(svg || ''))}`
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]))
}
