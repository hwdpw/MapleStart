import express from 'express'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import crypto from 'node:crypto'
import dns from 'node:dns/promises'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import multer from 'multer'
import { fileURLToPath } from 'node:url'
import { pool, init, verifyPassword, hashPassword } from './db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()
const PORT = Number(process.env.PORT || 3210)
const SESSION_COOKIE = 'maplestart_session'
const CSRF_COOKIE = 'maplestart_csrf'
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'))
const ADMIN_DIR = path.join(__dirname, '..', 'admin')
let canonicalBase = ''
fs.mkdirSync(UPLOAD_DIR, { recursive: true })

const trustProxy = Number(process.env.TRUST_PROXY || 1)
app.set('trust proxy', Number.isInteger(trustProxy) && trustProxy >= 0 ? trustProxy : 1)
app.disable('x-powered-by')
app.use(helmet({
  // 页面使用少量内联脚本/样式，脚本源仍限制在同源；禁用 object/iframe 嵌入。
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'http:', 'https:'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'", 'https://v1.hitokoto.cn'],
      objectSrc: ["'none'"],
      frameSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      manifestSrc: ["'self'"],
      workerSrc: ["'self'"]
    }
  },
  crossOriginResourcePolicy: { policy: 'same-origin' },
  referrerPolicy: { policy: 'no-referrer' }
}))
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  next()
})
app.use(express.json({ limit: '1mb' }))
app.use(cookieParser())
// 可选：后台设置公开地址后，其他 Host 的请求统一 308 到该地址。
app.use((req, res, next) => {
  if (!canonicalBase || req.path === '/api/health') return next()
  let target
  try { target = new URL(canonicalBase) } catch { return next() }
  const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim()
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim()
  if (host.toLowerCase() === target.host.toLowerCase() && proto === target.protocol.replace(':', '')) return next()
  res.redirect(308, target.origin + req.originalUrl)
})
app.use(express.static(path.join(__dirname, '..', 'public'), {
  index: false,
  redirect: false,
  setHeaders(res, filePath) {
    if (filePath.includes(`${path.sep}img${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=604800')
    else res.setHeader('Cache-Control', 'no-cache')
  }
}))
app.use('/uploads', express.static(UPLOAD_DIR, {
  maxAge: '7d',
  immutable: true,
  fallthrough: true
}))

const captchaLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'too_many_requests' } })
const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false })
const pageLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false, message: 'too_many_requests' })

async function getSetting(key) {
  const { rows } = await pool.query('SELECT value FROM settings WHERE key=$1', [key])
  return rows[0]?.value
}

async function getLoginPath() {
  return (await getSetting('loginPath')) || '/login'
}

const RESERVED_PATHS = ['/api', '/admin', '/img', '/css', '/js', '/nav', '/uploads', '/healthz', '/favicon.ico', '/robots.txt']
function validLoginPath(value) {
  const candidate = String(value || '')
  if (!/^\/[a-zA-Z0-9_-]{1,40}$/.test(candidate)) return false
  return !RESERVED_PATHS.some((reserved) => candidate === reserved || candidate.startsWith(`${reserved}/`))
}

function cleanText(value, max = 80) {
  const text = String(value ?? '').trim()
  return text && text.length <= max ? text : null
}

function authMiddleware(req, res, next) {
  const token = req.cookies[SESSION_COOKIE]
  if (!token) return res.status(401).json({ error: 'unauthorized' })
  pool.query('DELETE FROM sessions WHERE expires_at < now()').catch(() => {})
  pool.query(
    `SELECT s.token, s.expires_at, a.id, a.username FROM sessions s
     JOIN admins a ON a.id=s.admin_id WHERE s.token=$1 AND s.expires_at > now()`,
    [sessionHash(token)]
  ).then(({ rows }) => {
    if (!rows[0]) return res.status(401).json({ error: 'unauthorized' })
    req.admin = rows[0]
    next()
  }).catch(next)
}

// 未登录时后台入口直接 404，不暴露登录地址；只有已登录会话才能看到后台。
function sessionValid(req) {
  const token = req.cookies[SESSION_COOKIE]
  if (!token) return Promise.resolve(false)
  return pool.query('SELECT 1 FROM sessions WHERE token=$1 AND expires_at > now()', [sessionHash(token)])
    .then(({ rowCount }) => rowCount > 0)
}

function pageAuth(req, res, next) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  sessionValid(req)
    .then((valid) => valid ? next() : res.status(404).type('text').send('Not Found'))
    .catch(next)
}

function csrfMiddleware(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next()
  const header = req.headers['x-csrf-token']
  const cookie = req.cookies[CSRF_COOKIE]
  if (!header || !cookie || header !== cookie) return res.status(403).json({ error: 'invalid_csrf' })
  next()
}

const SESSION_SECRET = process.env.SESSION_SECRET || 'dev-only-change-me'
if (process.env.NODE_ENV === 'production' && SESSION_SECRET.length < 32) {
  console.error('SESSION_SECRET must be at least 32 characters')
  process.exit(1)
}
if (process.env.NODE_ENV === 'production' && process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length < 8) {
  console.error('ADMIN_PASSWORD must be at least 8 characters')
  process.exit(1)
}
function sessionHash(token) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(token).digest('hex')
}
function isHttps(req) {
  const proto = req.get('x-forwarded-proto')
  const first = proto ? proto.split(',')[0].trim() : ''
  return Boolean(req.secure || first === 'https')
}
function issueSession(req, res, adminId) {
  const token = crypto.randomBytes(32).toString('hex')
  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: isHttps(req), path: '/', expires })
  return pool.query('INSERT INTO sessions (token, admin_id, expires_at) VALUES ($1,$2,$3)', [sessionHash(token), adminId, expires])
}

// 登录失败一次后要求验证码；不设硬锁定，正确密码 + 验证码仍可登录。
const CAPTCHA_TTL = 5 * 60 * 1000
const LOGIN_FAILURE_TTL = 15 * 60 * 1000
const captchaStore = new Map()
const loginFailureStore = new Map()
const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function loginKey(req) {
  return req.ip || req.socket.remoteAddress || 'unknown'
}

function hashCaptcha(value) {
  return crypto.createHash('sha256').update(String(value).toUpperCase()).digest('hex')
}

function cleanupCaptcha() {
  const now = Date.now()
  for (const [id, item] of captchaStore) {
    if (item.expiresAt <= now) captchaStore.delete(id)
  }
  while (captchaStore.size >= 500) captchaStore.delete(captchaStore.keys().next().value)
}

function createCaptcha() {
  cleanupCaptcha()
  const code = Array.from({ length: 4 }, () => CAPTCHA_CHARS[crypto.randomInt(CAPTCHA_CHARS.length)]).join('')
  const id = crypto.randomBytes(16).toString('hex')
  captchaStore.set(id, { hash: hashCaptcha(code), expiresAt: Date.now() + CAPTCHA_TTL })

  const colors = ['#dfe8ff', '#f4d8ff', '#b8f0e0', '#ffe3b8']
  const glyphs = [...code].map((char, index) => {
    const x = 18 + index * 27 + crypto.randomInt(-2, 3)
    const y = 33 + crypto.randomInt(-4, 5)
    const rotate = crypto.randomInt(-18, 19)
    return `<text x="${x}" y="${y}" transform="rotate(${rotate} ${x} ${y})" font-family="monospace" font-size="27" font-weight="700" fill="${colors[index % colors.length]}">${char}</text>`
  }).join('')
  const lines = Array.from({ length: 4 }, () => {
    const x1 = crypto.randomInt(0, 130), y1 = crypto.randomInt(0, 48)
    const x2 = crypto.randomInt(0, 130), y2 = crypto.randomInt(0, 48)
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#aab4ff" stroke-opacity=".24" stroke-width="1"/>`
  }).join('')
  const dots = Array.from({ length: 18 }, () => `<circle cx="${crypto.randomInt(4, 126)}" cy="${crypto.randomInt(4, 44)}" r="1" fill="#8fa2ff" fill-opacity=".35"/>`).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 130 48" width="130" height="48"><rect width="130" height="48" rx="10" fill="#111a30"/>${lines}${dots}${glyphs}</svg>`
  return { id, image: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` }
}

function verifyCaptcha(id, value) {
  const key = String(id || '')
  const entry = captchaStore.get(key)
  captchaStore.delete(key)
  if (!entry || entry.expiresAt < Date.now()) return false
  const candidate = Buffer.from(hashCaptcha(value), 'hex')
  const expected = Buffer.from(entry.hash, 'hex')
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)
}

function failureCount(req) {
  const key = loginKey(req)
  const item = loginFailureStore.get(key)
  if (!item) return 0
  if (item.expiresAt <= Date.now()) {
    loginFailureStore.delete(key)
    return 0
  }
  return item.count
}

function recordFailure(req) {
  const key = loginKey(req)
  const now = Date.now()
  const item = loginFailureStore.get(key)
  const count = item && item.expiresAt > now ? item.count + 1 : 1
  loginFailureStore.set(key, { count, expiresAt: now + LOGIN_FAILURE_TTL })
  while (loginFailureStore.size > 1000) loginFailureStore.delete(loginFailureStore.keys().next().value)
  return count
}

function clearFailures(req) {
  loginFailureStore.delete(loginKey(req))
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// SVG 图标只保留常见的图形标签与属性；渲染端再用 <img data:...> 隔离，
// 即使将来有遗漏，也不会把 SVG 当成页面内联 DOM 执行脚本。
const SVG_TAGS = new Map([
  ['svg', 'svg'], ['g', 'g'], ['path', 'path'], ['circle', 'circle'], ['ellipse', 'ellipse'],
  ['rect', 'rect'], ['line', 'line'], ['polyline', 'polyline'], ['polygon', 'polygon'],
  ['defs', 'defs'], ['lineargradient', 'linearGradient'], ['radialgradient', 'radialGradient'],
  ['stop', 'stop'], ['clippath', 'clipPath'], ['mask', 'mask'], ['symbol', 'symbol'],
  ['title', 'title'], ['desc', 'desc'], ['text', 'text'], ['tspan', 'tspan']
])
const SVG_ATTRS = new Map([
  ['viewbox', 'viewBox'], ['xmlns', 'xmlns'], ['width', 'width'], ['height', 'height'],
  ['fill', 'fill'], ['stroke', 'stroke'], ['stroke-width', 'stroke-width'],
  ['stroke-linecap', 'stroke-linecap'], ['stroke-linejoin', 'stroke-linejoin'],
  ['stroke-miterlimit', 'stroke-miterlimit'], ['fill-rule', 'fill-rule'], ['clip-rule', 'clip-rule'],
  ['d', 'd'], ['cx', 'cx'], ['cy', 'cy'], ['r', 'r'], ['rx', 'rx'], ['ry', 'ry'],
  ['x', 'x'], ['y', 'y'], ['x1', 'x1'], ['y1', 'y1'], ['x2', 'x2'], ['y2', 'y2'],
  ['points', 'points'], ['transform', 'transform'], ['gradienttransform', 'gradientTransform'],
  ['gradientunits', 'gradientUnits'], ['offset', 'offset'], ['stop-color', 'stop-color'],
  ['stop-opacity', 'stop-opacity'], ['opacity', 'opacity'], ['fill-opacity', 'fill-opacity'],
  ['stroke-opacity', 'stroke-opacity'], ['clip-path', 'clip-path'], ['mask', 'mask'],
  ['id', 'id'], ['preserveaspectratio', 'preserveAspectRatio'], ['version', 'version'],
  ['aria-hidden', 'aria-hidden'], ['role', 'role'], ['focusable', 'focusable'],
  ['vector-effect', 'vector-effect']
])
const SVG_NUMERIC = /^[0-9.%+\-\s]+$/
const SVG_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+\-eE]+$/
const SVG_TRANSFORM = /^[a-zA-Z0-9(),.\s+\-eE]+$/
const SVG_LOCAL_URL = /^url\(#[A-Za-z][\w-]{0,40}\)$/
const SVG_PAINT = /^(none|currentColor|transparent|inherit|#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,%+\s-]+\)|url\(#[A-Za-z][\w-]{0,40}\)|[a-z]{3,20})$/i

function cleanSvgAttrs(attrs) {
  const selfClosing = /\/\s*$/.test(attrs)
  const body = attrs.replace(/\/\s*$/, '')
  let out = ''
  body.replace(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g, (_match, rawName, doubleQuoted, singleQuoted, bare) => {
    const key = String(rawName).toLowerCase()
    const name = SVG_ATTRS.get(key)
    if (!name) return
    const value = String(doubleQuoted ?? singleQuoted ?? bare ?? '').trim()
    if (!value || value.length > 2000) return

    if (name === 'xmlns' && value !== 'http://www.w3.org/2000/svg') return
    if (name === 'id' && !/^[A-Za-z][\w-]{0,40}$/.test(value)) return
    if (['fill', 'stroke', 'stop-color', 'color'].includes(name) && !SVG_PAINT.test(value)) return
    if (['clip-path', 'mask'].includes(name) && value !== 'none' && !SVG_LOCAL_URL.test(value)) return
    if (['d', 'points', 'viewBox'].includes(name) && !SVG_PATH.test(value) && !SVG_NUMERIC.test(value)) return
    if (['gradientTransform', 'transform'].includes(name) && !SVG_TRANSFORM.test(value)) return
    if (['width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'offset', 'opacity', 'fill-opacity', 'stroke-opacity', 'stop-opacity', 'stroke-width', 'stroke-miterlimit'].includes(name) && !SVG_NUMERIC.test(value)) return
    if (name === 'fill-rule' || name === 'clip-rule') {
      if (!/^(nonzero|evenodd|inherit)$/i.test(value)) return
    }
    if (name === 'stroke-linecap' && !/^(butt|round|square|inherit)$/i.test(value)) return
    if (name === 'stroke-linejoin' && !/^(miter|round|bevel|inherit)$/i.test(value)) return
    if (name === 'vector-effect' && value !== 'non-scaling-stroke') return
    out += ` ${name}="${value.replace(/"/g, '&quot;')}"`
  })
  return { out, selfClosing }
}

function sanitizeSvg(input) {
  if (!input) return null
  let value = String(input).trim()
  if (value.length > 256 * 1024) return null
  if (!/^<svg[\s>]/i.test(value)) return null

  value = value
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/gi, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')

  const dangerous = 'script|style|foreignObject|iframe|object|embed|link|meta|audio|video|canvas|image|use|a'
  value = value
    .replace(new RegExp(`<(${dangerous})\\b[\\s\\S]*?<\\/\\1\\s*>`, 'gi'), '')
    .replace(new RegExp(`<(${dangerous})\\b[^>]*\\/?>`, 'gi'), '')

  value = value.replace(/<(\/?)([a-zA-Z][\w:-]*)([^>]*)>/g, (_match, slash, rawTag, attrs) => {
    const tag = SVG_TAGS.get(String(rawTag).toLowerCase())
    if (!tag) return ''
    if (slash) return `</${tag}>`
    const { out, selfClosing } = cleanSvgAttrs(attrs)
    return `<${tag}${out}${selfClosing ? ' />' : '>'}`.replace(/\s{2,}/g, ' ')
  })

  return value.toLowerCase().startsWith('<svg') ? value : null
}

function safeHttpUrl(input) {
  try {
    const url = new URL(String(input))
    if (!['http:', 'https:'].includes(url.protocol)) return null
    if (url.username || url.password) return null
    return url.toString()
  } catch {
    return null
  }
}

function safeTemplate(input) {
  const value = String(input ?? '').trim()
  if (!/^https?:\/\//i.test(value) || value.length > 1000 || !value.includes('{query}')) return null
  try {
    const probe = new URL(value.replaceAll('{query}', 'maplestart'))
    if (probe.username || probe.password) return null
  } catch {
    return null
  }
  return value
}

// 图标 URL：允许 http(s)，也兼容旧版本存下的内嵌图片。
const IMAGE_DATA_RE = /^data:image\/(png|jpe?g|gif|webp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/i

// 公开地址只保留 origin；用于可选的 Host 规范化跳转，不负责 DNS/TLS。
function safePublicUrl(input) {
  const value = String(input ?? '').trim()
  if (!value) return ''
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return url.origin
  } catch {
    return null
  }
}

function safeIconUrl(input) {
  const value = String(input ?? '').trim()
  if (!value) return null
  if (IMAGE_DATA_RE.test(value)) return value.length <= 3 * 1024 * 1024 ? value : null
  return safeHttpUrl(value)
}

// 背景图：只允许本地 /img、/uploads 或 http(s) 地址。
function safeBgUrl(input) {
  const value = String(input ?? '').trim()
  if (!value) return ''
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(value)) return value
  if (/^\/img\/[A-Za-z0-9._-]+$/.test(value)) return value
  return safeHttpUrl(value)
}

async function fetchWithTimeout(url, options = {}, timeout = 6000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    return await fetch(url, { redirect: 'follow', ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function isPrivateIp(address) {
  const ip = String(address || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return a === 0 || a === 10 || a === 127
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 198 && (b === 18 || b === 19))
      || a >= 224
  }
  if (net.isIPv6(ip)) {
    return ip === '::' || ip === '::1'
      || ip.startsWith('::ffff:')
      || ip.startsWith('fc') || ip.startsWith('fd')
      || ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')
      || ip.startsWith('ff')
      || ip.startsWith('2001:db8')
  }
  return false
}

// 图标抓取会访问用户输入的地址，禁止落到内网、回环、链路本地和云元数据地址。
async function assertPublicUrl(value) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('invalid_url')
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) {
    throw new Error('private_url')
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('private_url')
    return
  }
  const records = await dns.lookup(host, { all: true, verbatim: true })
  if (!records.length || records.some((record) => isPrivateIp(record.address))) throw new Error('private_url')
}

async function fetchPublic(url, options = {}, timeout = 6000) {
  let current = safeHttpUrl(url)
  if (!current) throw new Error('invalid_url')
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicUrl(current)
    const res = await fetchWithTimeout(current, { ...options, redirect: 'manual' }, timeout)
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location')
      if (!location) throw new Error('invalid_redirect')
      current = safeHttpUrl(new URL(location, current).toString())
      if (!current) throw new Error('invalid_redirect')
      continue
    }
    return res
  }
  throw new Error('too_many_redirects')
}

function sniffImage(buffer) {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png'
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (buffer.length >= 6 && buffer.toString('ascii', 0, 3) === 'GIF') return 'image/gif'
  if (buffer.length >= 4 && buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1 && buffer[3] === 0) return 'image/x-icon'
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

function extractIconCandidates(html, origin) {
  const found = []
  const tags = html.match(/<link\b[^>]*>/gi) || []
  for (const tag of tags) {
    if (!/\brel\s*=\s*["']?[^"'>]*\bicon\b/i.test(tag)) continue
    const href = tag.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i)
    const raw = href && (href[1] || href[2] || href[3])
    if (!raw) continue
    try {
      const url = new URL(raw, origin)
      if (url.protocol === 'http:' || url.protocol === 'https:') found.push(url.toString())
    } catch {}
  }
  return found
}

// 只解析出图标 URL 并验证内容，不下载、不落盘；保存的是 URL。
async function fetchFavicon(url) {
  const target = safeHttpUrl(url) || safeHttpUrl(`https://${String(url || '').trim()}`)
  if (!target) throw new Error('invalid_url')
  const { hostname, origin } = new URL(target)
  const candidates = []

  try {
    const res = await fetchPublic(target, {
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; MapleStart/1.0; +https://github.com/hwdpw/MapleStart)',
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    })
    if (res.ok) {
      const html = (await res.text()).slice(0, 300000)
      candidates.push(...extractIconCandidates(html, target))
    }
  } catch {}

  candidates.push(`${origin}/favicon.ico`)
  candidates.push(`https://icons.duckduckgo.com/ip3/${hostname}.ico`)
  candidates.push(`https://www.google.com/s2/favicons?domain=${hostname}&sz=64`)

  const seen = new Set()
  let tries = 0
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue
    seen.add(candidate)
    if (++tries > 8) break
    try {
      const res = await fetchPublic(candidate, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; MapleStart/1.0)' }
      })
      if (!res.ok) continue
      const declared = Number(res.headers.get('content-length') || 0)
      if (declared > 2 * 1024 * 1024) continue
      const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
      const buffer = Buffer.from(await res.arrayBuffer())
      if (!buffer.length || buffer.length > 2 * 1024 * 1024) continue
      const mime = sniffImage(buffer) || (type.startsWith('image/') ? type : null)
      if (!mime || mime === 'image/svg+xml') continue
      // 只返回图标的 URL，不下载/保存文件；后台仅用它做预览，保存的也是这个 URL
      return res.url || candidate
    } catch {}
  }

  throw new Error('favicon_not_found')
}

// 背景图上传：限制图片类型与 12MB 大小，文件保存在 uploads 卷。
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif'
      }[file.mimetype]
      cb(null, `bg-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`)
    }
  }),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype)) return cb(new Error('invalid_image'))
    cb(null, true)
  }
})

app.get('/api/config', async (_req, res, next) => {
  try {
    const [settings, engines, links] = await Promise.all([
      pool.query('SELECT key, value FROM settings'),
      pool.query('SELECT * FROM search_engines WHERE is_enabled=true ORDER BY position, id'),
      pool.query('SELECT * FROM nav_links WHERE is_enabled=true ORDER BY position, id')
    ])
    const cfg = Object.fromEntries(settings.rows.map((r) => [r.key, r.value]))
    delete cfg.loginPath
    delete cfg.adminPath
    delete cfg.seeded
    delete cfg.navSeeded
    delete cfg.navSeedVersion
    delete cfg.engineSeedVersion
    res.json({
      settings: cfg,
      engines: engines.rows.map((e) => ({ id: e.id, slug: e.slug, name: e.name, urlTemplate: e.url_template, iconSvg: e.icon_svg, iconUrl: e.icon_url })),
      links: links.rows.map((l) => ({ id: l.id, name: l.name, url: l.url, iconSvg: l.icon_svg, iconUrl: l.icon_url }))
    })
  } catch (err) { next(err) }
})

app.get('/api/nav', async (_req, res, next) => {
  try {
    const [categories, sites] = await Promise.all([
      pool.query('SELECT id, name, position FROM nav_categories ORDER BY position, id'),
      pool.query('SELECT id, category_id, name, url, description, icon_svg, icon_url, is_pinned, position FROM nav_sites WHERE is_enabled = true ORDER BY position, id')
    ])
    res.json({
      categories: categories.rows,
      sites: sites.rows.map((s) => ({
        id: s.id,
        categoryId: s.category_id,
        name: s.name,
        url: s.url,
        description: s.description,
        iconSvg: s.icon_svg,
        iconUrl: s.icon_url,
        isPinned: s.is_pinned,
        position: s.position
      }))
    })
  } catch (err) { next(err) }
})

app.get('/api/health', (req, res) => {
  if (!req.cookies[CSRF_COOKIE]) {
    res.cookie(CSRF_COOKIE, crypto.randomBytes(24).toString('hex'), { httpOnly: false, sameSite: 'lax', secure: isHttps(req), path: '/' })
  }
  res.json({ ok: true })
})

app.post('/api/auth/captcha', captchaLimiter, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.json(createCaptcha())
})

app.post('/api/auth/login', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store')
    const attempts = failureCount(req)
    const captchaValue = String(req.body?.captcha || '').slice(0, 20)
    if (attempts > 0 && !verifyCaptcha(req.body?.captchaId, captchaValue)) {
      await wait(250)
      return res.status(401).json({ error: 'captcha_required', captchaRequired: true })
    }

    const { username, password } = req.body || {}
    const name = String(username || '').trim()
    const pass = String(password || '')
    const { rows } = await pool.query('SELECT id, username, password_hash FROM admins WHERE username=$1', [name])
    if (!name || name.length > 80 || !pass || pass.length > 200 || !rows[0] || !verifyPassword(pass, rows[0].password_hash)) {
      const count = recordFailure(req)
      await wait(Math.min(1500, 150 + count * 150))
      return res.status(401).json({ error: 'invalid_credentials', captchaRequired: true })
    }

    clearFailures(req)
    await issueSession(req, res, rows[0].id)
    if (!req.cookies[CSRF_COOKIE]) {
      res.cookie(CSRF_COOKIE, crypto.randomBytes(24).toString('hex'), { httpOnly: false, sameSite: 'lax', secure: isHttps(req), path: '/' })
    }
    res.json({ ok: true, username: rows[0].username })
  } catch (err) { next(err) }
})

app.post('/api/auth/logout', authMiddleware, csrfMiddleware, async (req, res, next) => {
  try { await pool.query('DELETE FROM sessions WHERE token=$1', [sessionHash(req.cookies[SESSION_COOKIE])]); res.clearCookie(SESSION_COOKIE, { path: '/', secure: isHttps(req), sameSite: 'lax' }); res.json({ ok: true }) } catch (err) { next(err) }
})

app.use('/api', apiLimiter)
app.use('/api/admin', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next() })
app.use('/api/admin', authMiddleware)
app.use('/api/admin', csrfMiddleware)

app.get('/api/admin/me', (req, res) => res.json({ username: req.admin.username }))

app.get('/api/admin/state', async (req, res, next) => {
  try {
    const [settings, engines, links, navCategories, navSites] = await Promise.all([
      pool.query('SELECT key, value FROM settings'),
      pool.query('SELECT * FROM search_engines ORDER BY position, id'),
      pool.query('SELECT * FROM nav_links ORDER BY position, id'),
      pool.query('SELECT * FROM nav_categories ORDER BY position, id'),
      pool.query('SELECT * FROM nav_sites ORDER BY position, id')
    ])
    const cfg = Object.fromEntries(settings.rows.map((r) => [r.key, r.value]))
    delete cfg.adminPath
    delete cfg.seeded
    delete cfg.navSeeded
    delete cfg.navSeedVersion
    delete cfg.engineSeedVersion
    res.json({
      settings: cfg,
      me: { username: req.admin?.username },
      engines: engines.rows.map((e) => ({ id: e.id, slug: e.slug, name: e.name, urlTemplate: e.url_template, iconSvg: e.icon_svg, iconUrl: e.icon_url, isEnabled: e.is_enabled, position: e.position })),
      links: links.rows.map((l) => ({ id: l.id, name: l.name, url: l.url, iconSvg: l.icon_svg, iconUrl: l.icon_url, isEnabled: l.is_enabled, position: l.position })),
      navCategories: navCategories.rows,
      navSites: navSites.rows.map((s) => ({
        id: s.id,
        categoryId: s.category_id,
        name: s.name,
        url: s.url,
        description: s.description,
        iconSvg: s.icon_svg,
        iconUrl: s.icon_url,
        isPinned: s.is_pinned,
        isEnabled: s.is_enabled,
        position: s.position
      }))
    })
  } catch (err) { next(err) }
})

app.post('/api/admin/verify-password', async (req, res, next) => {
  try {
    const password = String(req.body?.password || '')
    if (password.length > 200) return res.json({ ok: false })
    const { rows } = await pool.query('SELECT password_hash FROM admins WHERE id=$1', [req.admin.id])
    res.json({ ok: verifyPassword(password, rows[0].password_hash) })
  } catch (err) { next(err) }
})

app.post('/api/admin/upload', (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const code = err.code === 'LIMIT_FILE_SIZE' ? 'file_too_large' : 'invalid_image'
      return res.status(400).json({ error: code })
    }
    if (!req.file) return res.status(400).json({ error: 'no_file' })
    try {
      const fd = fs.openSync(req.file.path, 'r')
      const head = Buffer.alloc(16)
      const bytesRead = fs.readSync(fd, head, 0, 16, 0)
      fs.closeSync(fd)
      const mime = sniffImage(head.subarray(0, bytesRead))
      if (!mime) {
        fs.unlinkSync(req.file.path)
        return res.status(400).json({ error: 'invalid_image' })
      }
      // 以真实文件头为准修正扩展名，避免客户端 MIME 与实际内容不一致。
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/x-icon': 'ico' }[mime]
      if (ext && !req.file.filename.endsWith(`.${ext}`)) {
        const next = req.file.filename.replace(/\.[^.]+$/, `.${ext}`)
        fs.renameSync(req.file.path, path.join(UPLOAD_DIR, next))
        req.file.filename = next
      }
    } catch {
      try { fs.unlinkSync(req.file.path) } catch {}
      return res.status(400).json({ error: 'invalid_image' })
    }
    res.json({ ok: true, url: `/uploads/${req.file.filename}` })
  })
})

app.put('/api/admin/settings', async (req, res, next) => {
  try {
    const allowed = ['title', 'subtitle', 'language', 'showQuote', 'showClock', 'loginPath', 'publicUrl', 'footer', 'footerUrl', 'bgDay', 'bgNight']
    if (req.body.loginPath !== undefined) {
      const p = String(req.body.loginPath)
      if (!validLoginPath(p)) return res.status(400).json({ error: 'invalid_login_path' })
      const { rows } = await pool.query("SELECT value FROM settings WHERE key='loginPath'")
      const old = rows[0]?.value
      if (old !== p) {
        const password = String(req.body.password || '')
        const { rows: admins } = await pool.query('SELECT password_hash FROM admins WHERE id=$1', [req.admin.id])
        if (password.length > 200 || !verifyPassword(password, admins[0].password_hash)) return res.status(403).json({ error: 'password_required' })
      }
    }
    if (req.body.footerUrl !== undefined && String(req.body.footerUrl).trim() !== '' && !safeHttpUrl(req.body.footerUrl)) {
      return res.status(400).json({ error: 'invalid_footer_url' })
    }
    for (const key of ['bgDay', 'bgNight']) {
      if (req.body[key] !== undefined && safeBgUrl(req.body[key]) === null) return res.status(400).json({ error: 'invalid_background' })
    }
    if (req.body.publicUrl !== undefined && safePublicUrl(req.body.publicUrl) === null) {
      return res.status(400).json({ error: 'invalid_public_url' })
    }
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        if (key === 'loginPath' && !validLoginPath(req.body[key])) return res.status(400).json({ error: 'invalid_login_path' })
        const value = key === 'bgDay' || key === 'bgNight'
          ? safeBgUrl(req.body[key])
          : key === 'publicUrl' ? safePublicUrl(req.body[key]) : req.body[key]
        await pool.query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value', [key, JSON.stringify(value)])
      }
    }
    if (req.body.publicUrl !== undefined) canonicalBase = safePublicUrl(req.body.publicUrl) || ''
    res.json({ ok: true })
  } catch (err) { next(err) }
})

app.put('/api/admin/account', async (req, res, next) => {
  try {
    const { username, currentPassword, newPassword } = req.body || {}
    const current = String(currentPassword || '')
    if (current.length > 200) return res.status(403).json({ error: 'invalid_password' })
    const { rows } = await pool.query('SELECT username, password_hash FROM admins WHERE id=$1', [req.admin.id])
    if (!verifyPassword(current, rows[0].password_hash)) return res.status(403).json({ error: 'invalid_password' })
    const nextPassword = String(newPassword || '')
    if (nextPassword && (nextPassword.length < 8 || nextPassword.length > 200)) return res.status(400).json({ error: 'password_too_short' })
    const nextUsername = username && String(username).trim() ? String(username).trim() : rows[0].username
    if (!nextUsername || nextUsername.length > 80) return res.status(400).json({ error: 'invalid_username' })
    const newHash = nextPassword ? hashPassword(nextPassword) : rows[0].password_hash
    await pool.query('UPDATE admins SET username=$1, password_hash=$2 WHERE id=$3', [nextUsername, newHash, req.admin.id])
    if (nextPassword) await pool.query('DELETE FROM sessions WHERE admin_id=$1', [req.admin.id])
    res.json({ ok: true, username: nextUsername, sessionsCleared: !!nextPassword })
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'duplicate_username' })
    next(err)
  }
})

app.post('/api/admin/engines', async (req, res, next) => {
  try {
    const { slug, name, urlTemplate, iconSvg, iconUrl, isEnabled = true } = req.body || {}
    const nextSlug = cleanText(slug, 40)
    const nextName = cleanText(name, 80)
    const template = safeTemplate(urlTemplate)
    if (!nextSlug || !/^[a-zA-Z0-9_-]+$/.test(nextSlug) || !nextName || !template) return res.status(400).json({ error: 'invalid_fields' })
    const { rows: pos } = await pool.query('SELECT COALESCE(MAX(position)+1,0) AS p FROM search_engines')
    const { rows } = await pool.query(
      'INSERT INTO search_engines (slug, name, url_template, icon_svg, icon_url, is_enabled, position) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [nextSlug, nextName, template, sanitizeSvg(iconSvg), safeIconUrl(iconUrl) || null, !!isEnabled, pos[0].p]
    )
    res.json({ ok: true, item: rows[0] })
  } catch (err) { if (err.code === '23505') return res.status(400).json({ error: 'duplicate_slug' }); next(err) }
})

app.put('/api/admin/engines/:id', async (req, res, next) => {
  try {
    const { slug, name, urlTemplate, iconSvg, iconUrl, isEnabled } = req.body || {}
    const nextSlug = cleanText(slug, 40)
    const nextName = cleanText(name, 80)
    const template = safeTemplate(urlTemplate)
    if (!nextSlug || !/^[a-zA-Z0-9_-]+$/.test(nextSlug) || !nextName || !template) return res.status(400).json({ error: 'invalid_fields' })
    const { rows } = await pool.query(
      'UPDATE search_engines SET slug=$1,name=$2,url_template=$3,icon_svg=COALESCE($4,icon_svg),icon_url=COALESCE($5,icon_url),is_enabled=COALESCE($6,is_enabled) WHERE id=$7 RETURNING *',
      [nextSlug, nextName, template, sanitizeSvg(iconSvg), iconUrl === undefined ? null : (safeIconUrl(iconUrl) || null), isEnabled === undefined ? null : !!isEnabled, req.params.id]
    )
    res.json({ ok: true, item: rows[0] })
  } catch (err) { if (err.code === '23505') return res.status(400).json({ error: 'duplicate_slug' }); next(err) }
})

app.post('/api/admin/links', async (req, res, next) => {
  try {
    const { name, url, iconSvg, iconUrl, isEnabled = true } = req.body || {}
    const nextName = cleanText(name, 80)
    const safeUrl = safeHttpUrl(url)
    if (!nextName || !safeUrl) return res.status(400).json({ error: 'invalid_fields' })
    const { rows: pos } = await pool.query('SELECT COALESCE(MAX(position)+1,0) AS p FROM nav_links')
    const { rows } = await pool.query(
      'INSERT INTO nav_links (name,url,icon_svg,icon_url,is_enabled,position) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [nextName, safeUrl, sanitizeSvg(iconSvg), safeIconUrl(iconUrl) || null, !!isEnabled, pos[0].p]
    )
    res.json({ ok: true, item: rows[0] })
  } catch (err) { next(err) }
})

app.put('/api/admin/links/:id', async (req, res, next) => {
  try {
    const { name, url, iconSvg, iconUrl, isEnabled } = req.body || {}
    const nextName = cleanText(name, 80)
    const safeUrl = safeHttpUrl(url)
    if (!nextName || !safeUrl) return res.status(400).json({ error: 'invalid_fields' })
    const { rows } = await pool.query(
      'UPDATE nav_links SET name=$1,url=$2,icon_svg=COALESCE($3,icon_svg),icon_url=COALESCE($4,icon_url),is_enabled=COALESCE($5,is_enabled) WHERE id=$6 RETURNING *',
      [nextName, safeUrl, sanitizeSvg(iconSvg), iconUrl === undefined ? null : (safeIconUrl(iconUrl) || null), isEnabled === undefined ? null : !!isEnabled, req.params.id]
    )
    res.json({ ok: true, item: rows[0] })
  } catch (err) { next(err) }
})

async function resolveNavCategoryId(value) {
  if (value === undefined || value === null || value === '') return null
  const id = Number(value)
  if (!Number.isInteger(id)) return null
  const { rowCount } = await pool.query('SELECT 1 FROM nav_categories WHERE id = $1', [id])
  return rowCount ? id : null
}

app.post('/api/admin/nav/categories', async (req, res, next) => {
  try {
    const name = cleanText(req.body?.name, 80)
    if (!name) return res.status(400).json({ error: 'missing_name' })
    const { rows: pos } = await pool.query('SELECT COALESCE(MAX(position) + 1, 0) AS p FROM nav_categories')
    const { rows } = await pool.query(
      'INSERT INTO nav_categories (name, position) VALUES ($1, $2) RETURNING *',
      [name, pos[0].p]
    )
    res.json({ ok: true, item: rows[0] })
  } catch (err) { next(err) }
})

app.put('/api/admin/nav/categories/:id', async (req, res, next) => {
  try {
    const name = cleanText(req.body?.name, 80)
    if (!name) return res.status(400).json({ error: 'missing_name' })
    await pool.query('UPDATE nav_categories SET name = $1 WHERE id = $2', [name, req.params.id])
    res.json({ ok: true })
  } catch (err) { next(err) }
})

app.delete('/api/admin/nav/categories/:id', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM nav_categories WHERE id = $1', [req.params.id])
    res.json({ ok: true })
  } catch (err) { next(err) }
})

app.post('/api/admin/nav/sites', async (req, res, next) => {
  try {
    const name = cleanText(req.body?.name, 80)
    const url = safeHttpUrl(req.body?.url)
    if (!name || !url) return res.status(400).json({ error: 'invalid_fields' })
    const categoryId = await resolveNavCategoryId(req.body?.categoryId)
    const { rows: pos } = await pool.query('SELECT COALESCE(MAX(position) + 1, 0) AS p FROM nav_sites')
    const { rows } = await pool.query(
      `INSERT INTO nav_sites (category_id, name, url, description, icon_svg, icon_url, is_pinned, is_enabled, position)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        categoryId,
        name,
        url,
        String(req.body?.description || '').slice(0, 240),
        sanitizeSvg(req.body?.iconSvg),
        safeIconUrl(req.body?.iconUrl),
        !!req.body?.isPinned,
        req.body?.isEnabled === undefined ? true : !!req.body.isEnabled,
        pos[0].p
      ]
    )
    res.json({ ok: true, item: rows[0] })
  } catch (err) { next(err) }
})

app.put('/api/admin/nav/sites/:id', async (req, res, next) => {
  try {
    const name = cleanText(req.body?.name, 80)
    const url = safeHttpUrl(req.body?.url)
    if (!name || !url) return res.status(400).json({ error: 'invalid_fields' })
    const categoryId = await resolveNavCategoryId(req.body?.categoryId)
    await pool.query(
      `UPDATE nav_sites SET category_id = $1, name = $2, url = $3, description = $4,
         icon_svg = $5, icon_url = $6, is_enabled = $7 WHERE id = $8`,
      [
        categoryId,
        name,
        url,
        String(req.body?.description || '').slice(0, 240),
        sanitizeSvg(req.body?.iconSvg),
        safeIconUrl(req.body?.iconUrl),
        req.body?.isEnabled === undefined ? true : !!req.body.isEnabled,
        req.params.id
      ]
    )
    res.json({ ok: true })
  } catch (err) { next(err) }
})

app.post('/api/admin/nav/sites/:id/pin', async (req, res, next) => {
  try {
    const isPinned = !!req.body?.isPinned
    await pool.query('UPDATE nav_sites SET is_pinned = $1 WHERE id = $2', [isPinned, req.params.id])
    res.json({ ok: true, isPinned })
  } catch (err) { next(err) }
})

app.delete('/api/admin/nav/sites/:id', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM nav_sites WHERE id = $1', [req.params.id])
    res.json({ ok: true })
  } catch (err) { next(err) }
})

app.post('/api/admin/fetch-icon', async (req, res, next) => {
  try {
    const iconUrl = await fetchFavicon(req.body?.url)
    res.json({ iconUrl })
  } catch (err) { res.status(400).json({ error: err.message || 'fetch_failed' }) }
})

app.post('/api/admin/reorder', async (req, res, next) => {
  try {
    const { type, ids } = req.body || {}
    const table = type === 'engines' ? 'search_engines'
      : type === 'links' ? 'nav_links'
      : type === 'navCategories' ? 'nav_categories'
      : type === 'navSites' ? 'nav_sites'
      : null
    if (!table || !Array.isArray(ids)) return res.status(400).json({ error: 'invalid_fields' })
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      for (let i = 0; i < ids.length; i++) await client.query(`UPDATE ${table} SET position=$1 WHERE id=$2`, [i, ids[i]])
      await client.query('COMMIT')
    } catch (e) { await client.query('ROLLBACK'); throw e } finally { client.release() }
    res.json({ ok: true })
  } catch (err) { next(err) }
})

app.delete('/api/admin/:type/:id', async (req, res, next) => {
  try {
    const table = req.params.type === 'engines' ? 'search_engines' : req.params.type === 'links' ? 'nav_links' : null
    if (!table) return res.status(400).json({ error: 'invalid_type' })
    await pool.query(`DELETE FROM ${table} WHERE id=$1`, [req.params.id])
    res.json({ ok: true })
  } catch (err) { next(err) }
})

app.get('/api/admin/export', async (_req, res, next) => {
  try {
    const [settings, engines, links, navCategories, navSites] = await Promise.all([
      pool.query('SELECT key, value FROM settings'),
      pool.query('SELECT * FROM search_engines ORDER BY position, id'),
      pool.query('SELECT * FROM nav_links ORDER BY position, id'),
      pool.query('SELECT * FROM nav_categories ORDER BY position, id'),
      pool.query('SELECT * FROM nav_sites ORDER BY position, id')
    ])
    res.setHeader('Content-Disposition', 'attachment; filename="maplestart-config.json"')
    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: Object.fromEntries(settings.rows.map((row) => [row.key, row.value])),
      engines: engines.rows,
      links: links.rows,
      navCategories: navCategories.rows,
      navSites: navSites.rows
    })
  } catch (err) { next(err) }
})

app.post('/api/admin/import', async (req, res, next) => {
  try {
    const { settings: s, engines: e, links: l, navCategories: nc, navSites: ns } = req.body || {}
    if (!s || !Array.isArray(e) || !Array.isArray(l)) return res.status(400).json({ error: 'invalid_file' })
    const client = await pool.connect()
    const importableSettings = new Set(['title', 'subtitle', 'language', 'showQuote', 'showClock', 'publicUrl', 'footer', 'footerUrl', 'bgDay', 'bgNight'])
    try {
      await client.query('BEGIN')
      for (const [key, value] of Object.entries(s)) {
        // 登录入口涉及隐藏后台，导入配置不允许静默修改；只能在站点设置里带密码修改。
        if (!importableSettings.has(key)) continue
        if ((key === 'bgDay' || key === 'bgNight') && safeBgUrl(value) === null) continue
        if (key === 'publicUrl' && safePublicUrl(value) === null) continue
        const normalized = key === 'publicUrl' ? safePublicUrl(value) : value
        await client.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value', [key, JSON.stringify(normalized)])
      }
      await client.query('DELETE FROM search_engines')
      await client.query('DELETE FROM nav_links')
      for (const item of e) {
        const slug = cleanText(item.slug, 40)
        const name = cleanText(item.name, 80)
        const template = safeTemplate(item.url_template || item.urlTemplate)
        if (!slug || !/^[a-zA-Z0-9_-]+$/.test(slug) || !name || !template) continue
        await client.query('INSERT INTO search_engines (slug,name,url_template,icon_svg,icon_url,is_enabled,position) VALUES ($1,$2,$3,$4,$5,$6,$7)', [slug, name, template, sanitizeSvg(item.icon_svg || item.iconSvg), safeIconUrl(item.icon_url || item.iconUrl) || null, item.is_enabled ?? item.isEnabled ?? true, item.position ?? 0])
      }
      for (const item of l) {
        const name = cleanText(item.name, 80)
        const safeUrl = safeHttpUrl(item.url)
        if (!name || !safeUrl) continue
        await client.query('INSERT INTO nav_links (name,url,icon_svg,icon_url,is_enabled,position) VALUES ($1,$2,$3,$4,$5,$6)', [name, safeUrl, sanitizeSvg(item.icon_svg || item.iconSvg), safeIconUrl(item.icon_url || item.iconUrl) || null, item.is_enabled ?? item.isEnabled ?? true, item.position ?? 0])
      }
      if (Array.isArray(nc) && Array.isArray(ns)) {
        await client.query('DELETE FROM nav_sites')
        await client.query('DELETE FROM nav_categories')
        const categoryMap = new Map()
        for (let i = 0; i < nc.length; i++) {
          const name = cleanText(nc[i].name, 80)
          if (!name) continue
          const { rows } = await client.query(
            'INSERT INTO nav_categories (name, position) VALUES ($1, $2) RETURNING id',
            [name, nc[i].position ?? i]
          )
          categoryMap.set(String(nc[i].id), rows[0].id)
        }
        for (let i = 0; i < ns.length; i++) {
          const item = ns[i]
          const name = cleanText(item.name, 80)
          const safeUrl = safeHttpUrl(item.url)
          if (!name || !safeUrl) continue
          const oldCategory = item.category_id ?? item.categoryId
          await client.query(
            `INSERT INTO nav_sites (category_id, name, url, description, icon_svg, icon_url, is_pinned, is_enabled, position)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              oldCategory ? categoryMap.get(String(oldCategory)) || null : null,
              name,
              safeUrl,
              String(item.description || '').slice(0, 240),
              sanitizeSvg(item.icon_svg || item.iconSvg),
              safeIconUrl(item.icon_url || item.iconUrl) || null,
              item.is_pinned ?? item.isPinned ?? false,
              item.is_enabled ?? item.isEnabled ?? true,
              item.position ?? i
            ]
          )
        }
      }
      await client.query('COMMIT')
    } catch (err) { await client.query('ROLLBACK'); throw err } finally { client.release() }
    canonicalBase = (await getSetting('publicUrl')) || ''
    res.json({ ok: true })
  } catch (err) { next(err) }
})

// 后台入口与资源统一保护；server/admin 不在 public 下，匿名请求只看到 404。
app.get(['/admin', '/admin/'], pageLimiter, pageAuth, (_req, res) => {
  res.sendFile(path.join(ADMIN_DIR, 'index.html'))
})
app.use('/admin', pageLimiter, pageAuth, express.static(ADMIN_DIR, {
  index: false,
  redirect: false,
  setHeaders(res) { res.setHeader('Cache-Control', 'no-store') }
}))

function hiddenNotFound(res) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  return res.status(404).type('text').send('Not Found')
}

async function sendLoginPage(req, res, next) {
  try {
    if (await sessionValid(req)) return res.redirect(302, '/admin')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    res.sendFile(path.join(__dirname, '..', 'public', 'login.html'))
  } catch (err) { next(err) }
}

app.get('/', async (_req, res, next) => {
  try { res.sendFile(path.join(__dirname, '..', 'public', 'index.html')) } catch (err) { next(err) }
})
app.get('/nav', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'nav.html')))
app.get('/login', pageLimiter, async (req, res, next) => {
  try {
    // 自定义登录地址后，旧 /login 直接 404，避免把隐藏入口暴露给扫描器。
    if ((await getLoginPath()) !== '/login') {
      if (await sessionValid(req)) return res.redirect(302, '/admin')
      return hiddenNotFound(res)
    }
    return sendLoginPage(req, res, next)
  } catch (err) { next(err) }
})
app.get('/:customLogin', pageLimiter, async (req, res, next) => {
  try {
    const candidate = `/${req.params.customLogin}`
    if (candidate === await getLoginPath()) return sendLoginPage(req, res, next)
    next()
  } catch (err) { next(err) }
})

app.use((_req, res) => hiddenNotFound(res))

app.use((err, _req, res, _next) => {
  console.error(err)
  res.status(500).json({ error: 'internal_error' })
})

init().then(async () => {
  canonicalBase = (await getSetting('publicUrl')) || ''
  app.listen(PORT, '0.0.0.0', () => console.log(`MapleStart listening on :${PORT}`))
}).catch((err) => { console.error('DB init failed:', err); process.exit(1) })
