const $ = (id) => document.getElementById(id)
const state = { config: null, currentEngine: null }

const fallbackEngineIcon = '<svg viewBox="0 0 24 24" fill="#fff"><path d="M10 2a8 8 0 016.32 12.91l5.39 5.38a1 1 0 01-1.42 1.42l-5.38-5.39A8 8 0 1110 2zm0 2a6 6 0 100 12 6 6 0 000-12z"/></svg>'

// 起始页：读取配置 → 渲染搜索/导航 → 绑定交互。
init()

async function init() {
  try {
    const res = await fetch('/api/config')
    state.config = await res.json()
  } catch {
    state.config = { settings: {}, engines: [], links: [] }
  }
  const s = state.config.settings

  applyBackgrounds(s)
  applyTheme()
  document.documentElement.lang = s.language === 'en' ? 'en' : 'zh-CN'
  if (s.title) $('title').textContent = s.title
  if (s.subtitle) $('searchInput').placeholder = s.subtitle
  if (s.footer) $('footerLink').textContent = s.footer
  if (s.footerUrl) $('footerLink').href = s.footerUrl
  if (s.showQuote === false) $('quote').style.display = 'none'

  if (s.showClock === false) {
    $('clock').style.display = 'none'
    $('title').style.display = 'block'
    $('title').style.animation = 'none'
    $('title').style.opacity = '1'
  } else {
    setTimeout(() => {
      $('title').style.display = 'none'
      $('clock').style.display = 'block'
    }, 600)
  }

  renderEngines()
  renderNav()
  bindEvents()
  updateClock()
  setInterval(updateClock, 1000)
  setInterval(applyTheme, 60000)

  if (s.showQuote !== false) {
    try {
      const data = await (await fetch('https://v1.hitokoto.cn')).json()
      $('quote').textContent = `${data.hitokoto} —— ${data.from}`
    } catch { $('quote').textContent = '' }
  }
}

function engineIcon(e) {
  if (e.iconSvg) return `<img class="engine-icon" src="${escapeHtml(svgDataUrl(e.iconSvg))}" alt="">`
  if (e.iconUrl) return `<img class="engine-icon" src="${escapeHtml(e.iconUrl)}" alt="">`
  return fallbackEngineIcon
}

function renderEngines() {
  const engines = state.config.engines || []
  if (!engines.length) return
  state.currentEngine = engines[0].slug
  $('engineMenu').innerHTML = engines.map(e => `<div class="engine-option" data-engine="${escapeHtml(e.slug)}">${escapeHtml(e.name)}</div>`).join('')
  updateEngineIcon()
}

function updateEngineIcon() {
  const e = (state.config.engines || []).find(x => x.slug === state.currentEngine)
  $('engineToggle').innerHTML = e ? engineIcon(e) : fallbackEngineIcon
}

function renderNav() {
  $('navButtons').innerHTML = (state.config.links || []).map(link => {
    const icon = link.iconSvg ? `<span class="icon-svg"><img class="nav-icon" src="${escapeHtml(svgDataUrl(link.iconSvg))}" alt=""></span>` : link.iconUrl ? `<img class="nav-icon" src="${escapeHtml(link.iconUrl)}" alt="">` : '🔗'
    return `<button class="nav-button" data-url="${escapeHtml(link.url)}" title="${escapeHtml(link.name)}">${icon}</button>`
  }).join('')
  $('navButtons').addEventListener('click', (ev) => {
    const btn = ev.target.closest('.nav-button')
    if (btn) window.open(btn.dataset.url, '_blank', 'noopener,noreferrer')
  })
  // 图标加载失败时回退到站点自身的 favicon
  document.querySelectorAll('#navButtons img').forEach((img) => {
    img.addEventListener('error', () => {
      if (img.dataset.fallback) { img.style.display = 'none'; return }
      img.dataset.fallback = '1'
      try {
        const btn = img.closest('.nav-button')
        img.src = `${new URL(btn.dataset.url).origin}/favicon.ico`
      } catch {}
    })
  })
}

function performSearch() {
  const query = encodeURIComponent($('searchInput').value.trim())
  if (!query) return
  const e = (state.config.engines || []).find(x => x.slug === state.currentEngine)
  if (!e) return
  window.open(e.urlTemplate.replace('{query}', query), '_blank', 'noopener,noreferrer')
  $('searchInput').blur()
}

function bindEvents() {
  $('searchButton').addEventListener('click', performSearch)
  $('searchInput').addEventListener('focus', () => { $('backgroundOverlay').style.opacity = '1' })
  $('searchInput').addEventListener('blur', () => { $('backgroundOverlay').style.opacity = '0' })
  $('searchInput').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if ($('searchInput').value.trim()) {
      performSearch()
      return
    }
    $('searchInput').blur()
    setTimeout(() => {
      if (document.activeElement === $('searchInput')) $('searchInput').blur()
    }, 0)
  })
  $('engineToggle').addEventListener('click', () => {
    const el = $('engineMenu'); el.style.display = el.style.display === 'block' ? 'none' : 'block'
  })
  $('engineMenu').addEventListener('click', (e) => {
    const opt = e.target.closest('.engine-option')
    if (opt) { state.currentEngine = opt.dataset.engine; updateEngineIcon(); $('engineMenu').style.display = 'none' }
  })
  document.addEventListener('click', (e) => {
    if (!$('engineToggle').contains(e.target) && !$('engineMenu').contains(e.target)) $('engineMenu').style.display = 'none'
  })
  document.addEventListener('keydown', (e) => {
    const engines = state.config.engines || []
    if (e.altKey && /^[0-9]$/.test(e.key)) {
      const i = e.key === '0' ? 9 : Number(e.key) - 1
      if (engines[i]) { state.currentEngine = engines[i].slug; updateEngineIcon() }
    }
    if (e.key === 'Enter' && document.activeElement !== $('searchInput')) { e.preventDefault(); $('searchInput').focus() }
  })
}

function applyBackgrounds(settings) {
  const day = settings.bgDay || 'img/bg-day.jpg'
  const night = settings.bgNight || 'img/bg-night.jpg'
  document.documentElement.style.setProperty('--bg-day', `url(${JSON.stringify(day)})`)
  document.documentElement.style.setProperty('--bg-night', `url(${JSON.stringify(night)})`)
}

// 日/夜背景按时间自动切换（6:00–18:00 日间）。
function applyTheme() {
  const hour = new Date().getHours()
  document.documentElement.dataset.theme = hour >= 6 && hour < 18 ? 'day' : 'night'
}

function updateClock() { $('clock').textContent = new Date().toTimeString().slice(0, 8) }
function svgDataUrl(svg) { return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(svg || ''))}` }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])) }
