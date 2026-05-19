/* ---------- DOM / state ---------- */
const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => [...r.querySelectorAll(s)]
const state = { data: { settings: {}, engines: [], links: [], navCategories: [], navSites: [] }, csrf: '', lang: 'zh', section: 'links', order: { links: [], engines: [] } }

/* ---------- i18n ---------- */
const I18N = {
  zh: {
    navLinks: '快捷导航', engines: '搜索引擎', navPage: '导航页', settings: '站点设置', security: '账号安全', data: '导入导出',
    saveOrder: '保存排序', export: '导出配置', addLink: '添加导航链接', linkList: '导航列表',
    addEngine: '添加搜索引擎', engineList: '搜索引擎列表',
    navCategories: '分类', openNav: '打开导航页', addNavSite: '添加站点', navSiteList: '站点列表',
    navCategory: '分类', navDescription: '描述', pinned: '常用', allCategories: '全部', uncategorized: '未分类',
    name: '名称', slug: '标识', searchUrl: '搜索 URL 模板', svgOptional: 'SVG 图标',
    enabled: '已启用', disabled: '已隐藏', edit: '编辑', delete: '删除', add: '添加', save: '保存', confirmTitle: '确认删除', cancel: '取消',
    siteSettings: '站点设置', title: '标题', subtitle: '搜索提示', language: '默认语言', loginPath: '登录地址', publicUrl: '公开地址（可选）',
    verifyPassword: '当前管理员密码', footer: '页脚文字', footerUrl: '页脚链接',
    showClock: '显示时钟', showQuote: '显示一言',
    changeAccount: '修改管理员账号', username: '用户名', currentPassword: '当前密码', newPassword: '新密码（留空则不修改）',
    bgDay: '日间背景', bgNight: '夜间背景', uploadImage: '上传图片', resetDefault: '恢复默认', bgTooLarge: '图片不能超过 12MB',
    exportImport: '导出与导入', import: '导入配置 JSON',
    saved: '已保存', failed: '操作失败', confirmDelete: '确认删除？', orderSaved: '排序已保存', imported: '导入成功',
    loginUpdateOk: '登录地址已更新，请重新登录', loginUpdateFail: '密码错误，登录地址未修改',
    logout: '退出', backHome: '返回首页', loading: '正在加载后台…'
  },
  en: {
    navLinks: 'Quick Links', engines: 'Search Engines', navPage: 'Nav Page', settings: 'Site Settings', security: 'Account Security', data: 'Data',
    saveOrder: 'Save Order', export: 'Export', addLink: 'Add Navigation Link', linkList: 'Navigation Links',
    addEngine: 'Add Search Engine', engineList: 'Search Engines',
    navCategories: 'Categories', openNav: 'Open Nav', addNavSite: 'Add Site', navSiteList: 'Sites',
    navCategory: 'Category', navDescription: 'Description', pinned: 'Pinned', allCategories: 'All', uncategorized: 'Uncategorized',
    name: 'Name', slug: 'Slug', searchUrl: 'Search URL Template', svgOptional: 'SVG Icon',
    enabled: 'Enabled', disabled: 'Hidden', edit: 'Edit', delete: 'Delete', add: 'Add', save: 'Save', confirmTitle: 'Confirm deletion', cancel: 'Cancel',
    siteSettings: 'Site Settings', title: 'Title', subtitle: 'Search Placeholder', language: 'Default Language', loginPath: 'Login Path', publicUrl: 'Public URL (optional)',
    verifyPassword: 'Current Admin Password', footer: 'Footer Text', footerUrl: 'Footer URL',
    showClock: 'Show Clock', showQuote: 'Show Quote',
    changeAccount: 'Change Admin Account', username: 'Username', currentPassword: 'Current Password', newPassword: 'New Password (leave blank to keep)',
    bgDay: 'Day Background', bgNight: 'Night Background', uploadImage: 'Upload Image', resetDefault: 'Reset Default', bgTooLarge: 'Image must be under 12MB',
    exportImport: 'Export & Import', import: 'Import JSON',
    saved: 'Saved', failed: 'Operation failed', confirmDelete: 'Delete this item?', orderSaved: 'Order saved', imported: 'Imported',
    loginUpdateOk: 'Login path updated, please sign in again', loginUpdateFail: 'Wrong password, login path not changed',
    logout: 'Sign out', backHome: 'Back to start page', loading: 'Loading admin…'
  }
}

/* ---------- 主题 / 背景 ---------- */
function applyTheme() {
  const hour = new Date().getHours()
  document.documentElement.dataset.theme = hour >= 6 && hour < 18 ? 'day' : 'night'
}

function setBgPreview(id, url) {
  const el = document.getElementById(id)
  if (!el) return
  el.style.backgroundImage = url ? `url(${JSON.stringify(url)})` : 'none'
}
// 背景图来自站点设置，默认回退到压缩后的内置图。
function applyBackgrounds(settings) {
  const day = settings.bgDay || '/img/bg-day.jpg'
  const night = settings.bgNight || '/img/bg-night.jpg'
  document.documentElement.style.setProperty('--bg-day', `url(${JSON.stringify(day)})`)
  document.documentElement.style.setProperty('--bg-night', `url(${JSON.stringify(night)})`)
  setBgPreview('bgDayPreview', day)
  setBgPreview('bgNightPreview', night)
}

function renderIconPreview(spanId, iconSvg, iconUrl) {
  const el = document.getElementById(spanId)
  if (!el) return
  if (iconSvg && String(iconSvg).trim().toLowerCase().startsWith('<svg')) {
    el.innerHTML = `<img src="${svgDataUrl(iconSvg)}" alt="" />`
  } else if (iconUrl) {
    el.innerHTML = `<img src="${esc(iconUrl)}" alt="" />`
  } else {
    el.innerHTML = ''
  }
}
function bindIconPreview(form, spanId) {
  const update = () => renderIconPreview(spanId, form.elements.iconSvg.value, form.elements.iconUrl.value.trim())
  form.elements.iconSvg.addEventListener('input', update)
  form.elements.iconUrl.addEventListener('input', update)
  update()
}

function t(key) { return I18N[state.lang][key] || key }
function applyI18n() {
  $$('[data-i18n]').forEach(el => el.textContent = t(el.dataset.i18n))
  document.documentElement.lang = state.lang
}
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2400) }

function confirmAction(message) {
  return new Promise((resolve) => {
    const layer = $('#confirmLayer')
    const ok = $('#confirmOk')
    const cancel = $('#confirmCancel')
    $('#confirmText').textContent = message
    layer.classList.remove('hidden')
    const close = (value) => {
      layer.classList.add('hidden')
      ok.removeEventListener('click', onOk)
      cancel.removeEventListener('click', onCancel)
      layer.removeEventListener('click', onBackdrop)
      document.removeEventListener('keydown', onKey)
      resolve(value)
    }
    const onOk = () => close(true)
    const onCancel = () => close(false)
    const onBackdrop = (event) => { if (event.target === layer) close(false) }
    const onKey = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); close(false) }
      if (event.key === 'Enter') { event.preventDefault(); close(true) }
    }
    ok.addEventListener('click', onOk)
    cancel.addEventListener('click', onCancel)
    layer.addEventListener('click', onBackdrop)
    document.addEventListener('keydown', onKey)
    cancel.focus()
  })
}
function loginUrl() {
  return state.data.settings.loginPath || '/'
}
async function api(url, opts = {}) {
  const res = await fetch(url, { ...opts, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': state.csrf, ...(opts.headers || {}) } })
  if (res.status === 401) { location.replace(loginUrl()); throw Object.assign(new Error('unauthorized'), { status: 401 }) }
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(json.error || `HTTP ${res.status}`), { status: res.status })
  return json
}
function randomToken() {
  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`
}
async function ensureCsrf() {
  await fetch('/api/health', { credentials: 'same-origin' })
  let token = document.cookie.match(/(?:^|; )maplestart_csrf=([^;]+)/)?.[1] || ''
  if (!token) {
    token = randomToken()
    document.cookie = `maplestart_csrf=${token}; path=/; SameSite=Lax`
  }
  state.csrf = token
}
async function load() {
  await ensureCsrf()
  state.data = await api('/api/admin/state')
  state.lang = state.data.settings.language === 'en' ? 'en' : 'zh'
  $$('.lang-toggle button').forEach(b => b.classList.toggle('active', b.dataset.lang === state.lang))
  fillSettings(); applyBackgrounds(state.data.settings); renderList('links'); renderList('engines'); renderNavAdmin(); applyI18n(); showSection(state.section)
  $('#loadError')?.classList.add('hidden')
  $('#adminLoading')?.classList.add('hidden')
}
function iconHtml(item) {
  if (item.iconSvg) return `<img src="${svgDataUrl(item.iconSvg)}" alt="" />`
  if (item.iconUrl) return `<img src="${esc(item.iconUrl)}" alt="" />`
  return '🔗'
}
function svgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(svg || ''))}`
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])) }
/* ---------- 列表 ---------- */
function bindDragItem(list, node, onDrop) {
  node.addEventListener('dragstart', (event) => {
    event.dataTransfer?.setData('text/plain', node.dataset.id || '')
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
    node.classList.add('dragging')
  })
  node.addEventListener('dragend', () => {
    node.classList.remove('dragging')
    $$('.item', list).forEach((item) => item.classList.remove('dragover', 'drop-before', 'drop-after'))
  })
  node.addEventListener('dragover', (event) => {
    event.preventDefault()
    const rect = node.getBoundingClientRect()
    const after = event.clientY > rect.top + rect.height / 2
    node.classList.add('dragover')
    node.classList.toggle('drop-after', after)
    node.classList.toggle('drop-before', !after)
  })
  node.addEventListener('dragleave', () => {
    node.classList.remove('dragover', 'drop-before', 'drop-after')
  })
  node.addEventListener('drop', async (event) => {
    event.preventDefault()
    const dragged = $('.dragging', list)
    const after = node.classList.contains('drop-after')
    node.classList.remove('dragover', 'drop-before', 'drop-after')
    if (!dragged || dragged === node) return
    if (after) node.after(dragged)
    else node.before(dragged)
    await onDrop()
  })
}

function renderList(type) {
  const items = state.data[type] || []
  const el = $(type === 'links' ? '#linksList' : '#enginesList')
  if (!el) { console.error('missing list container:', type); return }
  state.order[type] = items.map(i => i.id)
  el.innerHTML = items.map(item => `
    <div class="item" draggable="true" data-id="${item.id}">
      <span class="handle" title="drag">⋮⋮</span>
      <span class="thumb">${iconHtml(item)}</span>
      <div class="meta"><div class="name">${esc(item.name)} <span class="badge ${item.isEnabled ? '' : 'off'}">${item.isEnabled ? t('enabled') : t('disabled')}</span></div><div class="url">${esc(type === 'links' ? item.url : item.urlTemplate)}</div></div>
      <div class="actions"><button class="btn small" data-act="edit">${t('edit')}</button><button class="btn small danger" data-act="delete">${t('delete')}</button></div>
    </div>`).join('')
  $$('.item', el).forEach(node => {
    bindDragItem(el, node, () => {
      state.order[type] = [...el.children].map(n => Number(n.dataset.id))
    })
    node.querySelector('[data-act="edit"]').addEventListener('click', () => editItem(type, itemFrom(type, node.dataset.id)))
    node.querySelector('[data-act="delete"]').addEventListener('click', async () => {
      if (!(await confirmAction(t('confirmDelete')))) return
      try { await api(`/api/admin/${type}/${node.dataset.id}`, { method: 'DELETE' }); await load(); toast(t('saved')) } catch { toast(t('failed')) }
    })
  })
}
function itemFrom(type, id) { return state.data[type].find(x => String(x.id) === String(id)) }
function fillForm(form, item, type) {
  form.elements.name.value = item.name || ''
  if (type === 'links') { form.elements.url.value = item.url || ''; form.elements.iconUrl.value = item.iconUrl || '' }
  else { form.elements.slug.value = item.slug || ''; form.elements.urlTemplate.value = item.urlTemplate || ''; form.elements.iconUrl.value = item.iconUrl || '' }
  form.elements.iconSvg.value = item.iconSvg || ''
  form.elements.isEnabled.checked = item.isEnabled !== false
  form.elements.iconUrl.dispatchEvent(new Event('input', { bubbles: true }))
  form.elements.iconSvg.dispatchEvent(new Event('input', { bubbles: true }))
  form.dataset.editId = item.id
  form.querySelector('button[type="submit"]').textContent = t('edit')
}
function editItem(type, item) {
  const section = type === 'links' ? 'links' : 'engines'
  showSection(section)
  fillForm($(`#${section === 'links' ? 'link' : 'engine'}Form`), item, type)
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
function clearForm(form) {
  form.reset()
  delete form.dataset.editId
  form.querySelector('button[type="submit"]').textContent = t('add')
  form.elements.iconUrl.dispatchEvent(new Event('input', { bubbles: true }))
  form.elements.iconSvg.dispatchEvent(new Event('input', { bubbles: true }))
}
/* ---------- 导航页 ---------- */
function navCategoryName(id) {
  if (!id) return t('uncategorized')
  const category = (state.data.navCategories || []).find((c) => String(c.id) === String(id))
  return category ? category.name : t('uncategorized')
}

function renderNavCategoryOptions(select, selected, includeAll) {
  if (!select) return
  const options = []
  if (includeAll) options.push(`<option value="all">${esc(t('allCategories'))}</option>`)
  options.push(`<option value="${includeAll ? 'none' : ''}">${esc(t('uncategorized'))}</option>`)
  for (const category of state.data.navCategories || []) {
    options.push(`<option value="${category.id}">${esc(category.name)}</option>`)
  }
  select.innerHTML = options.join('')
  select.value = selected || (includeAll ? 'all' : '')
}

function renderNavAdmin() {
  const filter = $('#navSiteFilter')
  const form = $('#navSiteForm')
  let previousFilter = filter?.value || 'all'
  const categoryIds = (state.data.navCategories || []).map((category) => String(category.id))
  if (!['all', 'none'].includes(previousFilter) && !categoryIds.includes(previousFilter)) previousFilter = 'all'
  const previousCategory = form?.elements.categoryId.value || ''
  renderNavCategoryOptions(filter, previousFilter, true)
  renderNavCategoryOptions(form?.elements.categoryId, previousCategory, false)
  renderCategories()
  renderNavSites()
}

function renderCategories() {
  const list = $('#categoryList')
  if (!list) return
  list.innerHTML = (state.data.navCategories || []).map((category) => `
    <div class="category-row" data-id="${category.id}">
      <input class="cat-name" value="${esc(category.name)}" data-id="${category.id}" data-original="${esc(category.name)}" />
      <button class="btn small danger" type="button" data-act="delete">${t('delete')}</button>
    </div>`).join('')
  $$('.category-row', list).forEach((row) => {
    const input = row.querySelector('.cat-name')
    const save = async () => {
      const name = input.value.trim()
      const original = input.dataset.original
      if (!name) { input.value = original; return }
      if (name === original) return
      try {
        await api(`/api/admin/nav/categories/${row.dataset.id}`, { method: 'PUT', body: JSON.stringify({ name }) })
        input.dataset.original = name
        const cached = (state.data.navCategories || []).find((c) => String(c.id) === row.dataset.id)
        if (cached) cached.name = name
        renderNavAdmin()
        toast(t('saved'))
      } catch {
        input.value = original
        toast(t('failed'))
      }
    }
    input.addEventListener('blur', save)
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); input.blur() }
    })
    row.querySelector('[data-act="delete"]').addEventListener('click', async () => {
      if (!(await confirmAction(t('confirmDelete')))) return
      try {
        await api(`/api/admin/nav/categories/${row.dataset.id}`, { method: 'DELETE' })
        await load()
        toast(t('saved'))
      } catch { toast(t('failed')) }
    })
  })
}

function renderNavSites() {
  const list = $('#navSiteList')
  if (!list) return
  const filter = $('#navSiteFilter')?.value || 'all'
  const query = ($('#navSiteSearch')?.value || '').trim().toLowerCase()
  const sites = (state.data.navSites || []).filter((site) => {
    if (filter !== 'all') {
      if (filter === 'none' || filter === '') {
        if (site.categoryId) return false
      } else if (String(site.categoryId) !== filter) {
        return false
      }
    }
    if (!query) return true
    return [site.name, site.url, site.description]
      .some((value) => String(value || '').toLowerCase().includes(query))
  })
  list.innerHTML = sites.map((site) => `
    <div class="item" draggable="true" data-id="${site.id}">
      <span class="handle">⋮⋮</span>
      <span class="thumb">${iconHtml(site)}</span>
      <div class="meta">
        <div class="name">${esc(site.name)}
          ${site.isEnabled ? '' : `<span class="badge off">${t('disabled')}</span>`}
        </div>
        <div class="url">${esc(navCategoryName(site.categoryId))} · ${esc(site.description || site.url)}</div>
      </div>
      <div class="actions">
        <button class="star ${site.isPinned ? 'on' : ''}" data-act="pin" title="${t('pinned')}">${site.isPinned ? '★' : '☆'}</button>
        <button class="btn small" data-act="edit">${t('edit')}</button>
        <button class="btn small danger" data-act="delete">${t('delete')}</button>
      </div>
    </div>`).join('')
  $$('.item', list).forEach((node) => {
    bindDragItem(list, node, async () => {
      const ids = [...list.children].map((child) => Number(child.dataset.id))
      try {
        await api('/api/admin/reorder', { method: 'POST', body: JSON.stringify({ type: 'navSites', ids }) })
        await load()
        toast(t('orderSaved'))
      } catch {
        toast(t('failed'))
        await load()
      }
    })
    node.querySelector('[data-act="pin"]').addEventListener('click', async () => {
      const site = (state.data.navSites || []).find((s) => String(s.id) === node.dataset.id)
      if (!site) return
      try {
        const isPinned = !site.isPinned
        await api(`/api/admin/nav/sites/${node.dataset.id}/pin`, { method: 'POST', body: JSON.stringify({ isPinned }) })
        site.isPinned = isPinned
        renderNavSites()
        toast(t('saved'))
      } catch { toast(t('failed')) }
    })
    node.querySelector('[data-act="edit"]').addEventListener('click', () => {
      const site = (state.data.navSites || []).find((s) => String(s.id) === node.dataset.id)
      if (site) fillNavSiteForm(site)
    })
    node.querySelector('[data-act="delete"]').addEventListener('click', async () => {
      if (!(await confirmAction(t('confirmDelete')))) return
      try {
        await api(`/api/admin/nav/sites/${node.dataset.id}`, { method: 'DELETE' })
        await load()
        toast(t('saved'))
      } catch { toast(t('failed')) }
    })
  })
}

function fillNavSiteForm(site) {
  const form = $('#navSiteForm')
  if (!form) return
  form.elements.name.value = site.name || ''
  form.elements.url.value = site.url || ''
  form.elements.categoryId.value = site.categoryId ? String(site.categoryId) : ''
  form.elements.description.value = site.description || ''
  form.elements.iconSvg.value = site.iconSvg || ''
  form.elements.iconUrl.value = site.iconUrl || ''
  form.elements.isEnabled.checked = site.isEnabled !== false
  form.dataset.editId = site.id
  form.querySelector('button[type="submit"]').textContent = t('edit')
  form.elements.iconUrl.dispatchEvent(new Event('input', { bubbles: true }))
  form.elements.iconSvg.dispatchEvent(new Event('input', { bubbles: true }))
  form.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
}

function clearNavSiteForm(form) {
  form.reset()
  delete form.dataset.editId
  form.querySelector('button[type="submit"]').textContent = t('add')
  form.elements.iconUrl.dispatchEvent(new Event('input', { bubbles: true }))
  form.elements.iconSvg.dispatchEvent(new Event('input', { bubbles: true }))
}

function showSection(name) {
  state.section = name
  $$('.section').forEach(s => s.classList.toggle('active', s.id === `sec-${name}`))
  $$('.nav button').forEach(b => b.classList.toggle('active', b.dataset.section === name))
  const titles = { links: 'navLinks', engines: 'engines', nav: 'navPage', settings: 'siteSettings', account: 'security', data: 'data' }
  $('#pageTitle').textContent = t(titles[name])
}
function fillSettings() {
  const f = $('#settingsForm'); const s = state.data.settings
  f.elements.title.value = s.title || ''; f.elements.subtitle.value = s.subtitle || ''
  f.elements.language.value = s.language || 'zh'; f.elements.loginPath.value = s.loginPath || '/login'
  f.elements.publicUrl.value = s.publicUrl || ''
  f.elements.footer.value = s.footer || ''; f.elements.footerUrl.value = s.footerUrl || ''
  f.elements.bgDay.value = s.bgDay || '/img/bg-day.jpg'
  f.elements.bgNight.value = s.bgNight || '/img/bg-night.jpg'
  f.elements.showClock.checked = s.showClock !== false; f.elements.showQuote.checked = s.showQuote !== false
  $('#accountForm').elements.username.value = state.data.me?.username || ''
}

$('#linkForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target
  await autoIcon(f, 'links')
  const payload = { name: f.elements.name.value, url: f.elements.url.value, iconSvg: f.elements.iconSvg.value, iconUrl: f.elements.iconUrl.value, isEnabled: f.elements.isEnabled.checked }
  try {
    if (f.dataset.editId) await api(`/api/admin/links/${f.dataset.editId}`, { method:'PUT', body: JSON.stringify(payload) })
    else await api('/api/admin/links', { method:'POST', body: JSON.stringify(payload) })
    clearForm(f); await load(); toast(t('saved'))
  } catch { toast(t('failed')) }
})
$('#engineForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target
  await autoIcon(f, 'engines')
  const payload = { slug: f.elements.slug.value, name: f.elements.name.value, urlTemplate: f.elements.urlTemplate.value, iconSvg: f.elements.iconSvg.value, iconUrl: f.elements.iconUrl.value, isEnabled: f.elements.isEnabled.checked }
  try {
    if (f.dataset.editId) await api(`/api/admin/engines/${f.dataset.editId}`, { method:'PUT', body: JSON.stringify(payload) })
    else await api('/api/admin/engines', { method:'POST', body: JSON.stringify(payload) })
    clearForm(f); await load(); toast(t('saved'))
  } catch (err) { toast(err.message === 'duplicate_slug' ? 'slug 已存在' : t('failed')) }
})
$('#settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target
  const payload = { title:f.elements.title.value, subtitle:f.elements.subtitle.value, language:f.elements.language.value, footer:f.elements.footer.value, footerUrl:f.elements.footerUrl.value, bgDay:f.elements.bgDay.value.trim(), bgNight:f.elements.bgNight.value.trim(), publicUrl:f.elements.publicUrl.value.trim(), showClock:f.elements.showClock.checked, showQuote:f.elements.showQuote.checked }
  const oldPath = state.data.settings.loginPath || '/login'
  const nextPath = f.elements.loginPath.value.startsWith('/') ? f.elements.loginPath.value : `/${f.elements.loginPath.value}`
  f.elements.loginPath.value = nextPath
  if (nextPath !== oldPath) { payload.loginPath = nextPath; payload.password = f.elements.confirmPassword.value }
  const oldPublicUrl = state.data.settings.publicUrl || ''
  const nextPublicUrl = payload.publicUrl
  try {
    await api('/api/admin/settings', { method:'PUT', body: JSON.stringify(payload) })
    if (payload.loginPath) { toast(t('loginUpdateOk')); setTimeout(() => location.href = payload.loginPath, 900); return }
    if (nextPublicUrl !== oldPublicUrl) {
      toast(t('saved'))
      const target = nextPublicUrl || window.location.origin
      setTimeout(() => {
        try { location.href = new URL('/admin', target).href } catch { location.href = '/admin' }
      }, 900)
      return
    }
    toast(t('saved')); await load()
  } catch (err) { toast(err.message === 'password_required' ? t('loginUpdateFail') : t('failed')) }
})
$('#accountForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target
  try {
    const res = await api('/api/admin/account', { method:'PUT', body: JSON.stringify({ username:f.elements.username.value, currentPassword:f.elements.currentPassword.value, newPassword:f.elements.newPassword.value }) })
    f.elements.currentPassword.value = ''; f.elements.newPassword.value = ''
    if (res.sessionsCleared) { toast('密码已修改，请重新登录'); setTimeout(() => location.href = loginUrl(), 900); return }
    toast(t('saved'))
  } catch { toast(t('failed')) }
})
$('#saveOrder').addEventListener('click', async () => {
  try { await api('/api/admin/reorder', { method:'POST', body: JSON.stringify({ type:'links', ids: state.order.links }) }); await api('/api/admin/reorder', { method:'POST', body: JSON.stringify({ type:'engines', ids: state.order.engines }) }); toast(t('orderSaved')) } catch { toast(t('failed')) }
})
/* ---------- 图标与上传 ---------- */
// 只取图标 URL 填进隐藏字段，保存时不会下载图标文件。
async function fetchIcon(form, url) {
  if (!url) return null
  try {
    const res = await api('/api/admin/fetch-icon', { method: 'POST', body: JSON.stringify({ url }) })
    form.elements.iconUrl.value = res.iconUrl
    form.elements.iconUrl.dispatchEvent(new Event('input', { bubbles: true }))
    return res.iconUrl
  } catch { return null }
}
function originOf(input) {
  try { return new URL(String(input).replace('{query}', '')).origin } catch { return String(input || '') }
}
async function autoIcon(form, kind) {
  if (form.elements.iconSvg.value.trim()) return
  if (form.elements.iconUrl.value.trim()) return
  const url = kind === 'links'
    ? form.elements.url.value.trim()
    : originOf(form.elements.urlTemplate.value.trim())
  if (!url) return
  await fetchIcon(form, url)
}

async function autoIconFor(form, url) {
  if (!url || form.elements.iconSvg.value.trim() || form.elements.iconUrl.value.trim()) return
  await fetchIcon(form, url)
}
const linkForm = $('#linkForm')
const engineForm = $('#engineForm')
linkForm.elements.url.addEventListener('blur', () => autoIcon(linkForm, 'links'))
engineForm.elements.urlTemplate.addEventListener('blur', () => autoIcon(engineForm, 'engines'))
linkForm.elements.url.addEventListener('input', () => {
  linkForm.elements.iconUrl.value = ''
  linkForm.elements.iconUrl.dispatchEvent(new Event('input', { bubbles: true }))
})
engineForm.elements.urlTemplate.addEventListener('input', () => {
  engineForm.elements.iconUrl.value = ''
  engineForm.elements.iconUrl.dispatchEvent(new Event('input', { bubbles: true }))
})
bindIconPreview(linkForm, 'previewLink')
bindIconPreview(engineForm, 'previewEngine')
$$('.nav button').forEach(b => b.addEventListener('click', () => showSection(b.dataset.section)))
$$('.lang-toggle button').forEach(b => b.addEventListener('click', async () => {
  state.lang = b.dataset.lang
  $$('.lang-toggle button').forEach(x => x.classList.toggle('active', x === b))
  applyI18n(); renderList('links'); renderList('engines'); showSection(state.section)
  try { await api('/api/admin/settings', { method:'PUT', body: JSON.stringify({ language: state.lang }) }) } catch { toast(t('failed')) }
}))
$('#logout').addEventListener('click', async (e) => { e.preventDefault(); await api('/api/auth/logout', { method:'POST' }); location.href = loginUrl() })
$('#importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return
  try { const json = JSON.parse(await file.text()); await api('/api/admin/import', { method:'POST', body: JSON.stringify(json) }); toast(t('imported')); await load() } catch { toast(t('failed')) }
})
async function persistBackground(key, value) {
  await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ [key]: value }) })
  state.data.settings[key] = value
}
async function uploadBackground(kind) {
  const input = kind === 'day' ? $('#bgDayFile') : $('#bgNightFile')
  const file = input?.files?.[0]
  if (!file) return
  const form = $('#settingsForm')
  const key = kind === 'day' ? 'bgDay' : 'bgNight'
  const fd = new FormData()
  fd.append('file', file)
  try {
    const res = await fetch('/api/admin/upload', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-CSRF-Token': state.csrf },
      body: fd
    })
    if (res.status === 401) { location.replace(loginUrl()); return }
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.error || 'upload_failed')
    form.elements[key].value = json.url
    await persistBackground(key, json.url)
    applyBackgrounds({ bgDay: form.elements.bgDay.value, bgNight: form.elements.bgNight.value })
    toast(t('saved'))
  } catch (err) {
    toast(err.message === 'file_too_large' ? t('bgTooLarge') : t('failed'))
  } finally {
    if (input) input.value = ''
  }
}
$('#bgDayFile').addEventListener('change', () => uploadBackground('day'))
$('#bgNightFile').addEventListener('change', () => uploadBackground('night'))
$('#bgDayReset').addEventListener('click', async () => {
  const form = $('#settingsForm')
  form.elements.bgDay.value = '/img/bg-day.jpg'
  try { await persistBackground('bgDay', '/img/bg-day.jpg'); applyBackgrounds({ bgDay: form.elements.bgDay.value, bgNight: form.elements.bgNight.value }); toast(t('saved')) } catch { toast(t('failed')) }
})
$('#bgNightReset').addEventListener('click', async () => {
  const form = $('#settingsForm')
  form.elements.bgNight.value = '/img/bg-night.jpg'
  try { await persistBackground('bgNight', '/img/bg-night.jpg'); applyBackgrounds({ bgDay: form.elements.bgDay.value, bgNight: form.elements.bgNight.value }); toast(t('saved')) } catch { toast(t('failed')) }
})

$('#categoryForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const name = form.elements.name.value.trim()
  if (!name) return
  try {
    await api('/api/admin/nav/categories', { method: 'POST', body: JSON.stringify({ name }) })
    form.reset()
    await load()
    toast(t('saved'))
  } catch { toast(t('failed')) }
})

$('#navSiteForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  const url = form.elements.url.value.trim()
  if (!form.elements.iconSvg.value.trim() && !form.elements.iconUrl.value.trim() && url) {
    await fetchIcon(form, url)
  }
  const payload = {
    name: form.elements.name.value.trim(),
    url,
    categoryId: form.elements.categoryId.value || null,
    description: form.elements.description.value.trim(),
    iconSvg: form.elements.iconSvg.value,
    iconUrl: form.elements.iconUrl.value,
    isEnabled: form.elements.isEnabled.checked
  }
  try {
    if (form.dataset.editId) {
      await api(`/api/admin/nav/sites/${form.dataset.editId}`, { method: 'PUT', body: JSON.stringify(payload) })
    } else {
      await api('/api/admin/nav/sites', { method: 'POST', body: JSON.stringify(payload) })
    }
    clearNavSiteForm(form)
    await load()
    toast(t('saved'))
  } catch { toast(t('failed')) }
})

const navSiteForm = $('#navSiteForm')
navSiteForm.elements.url.addEventListener('blur', () => {
  const url = navSiteForm.elements.url.value.trim()
  if (url) autoIconFor(navSiteForm, url)
})
navSiteForm.elements.url.addEventListener('input', () => {
  navSiteForm.elements.iconUrl.value = ''
  navSiteForm.elements.iconUrl.dispatchEvent(new Event('input', { bubbles: true }))
})
$('#navSiteFilter').addEventListener('change', renderNavSites)
$('#navSiteSearch').addEventListener('input', renderNavSites)
bindIconPreview(navSiteForm, 'previewNavSite')

applyTheme()
setInterval(applyTheme, 60000)

/* ---------- boot ---------- */
load().catch((err) => {
  $('#adminLoading')?.classList.add('hidden')
  if (err?.status === 401) return
  const message = err?.message || 'unknown error'
  const banner = $('#loadError')
  if (banner) { banner.textContent = `后台加载失败：${message}`; banner.classList.remove('hidden') }
  toast(`加载失败：${message}`)
})
