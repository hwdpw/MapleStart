import pg from 'pg'
import crypto from 'node:crypto'
import { DEFAULT_ENGINES } from './defaults.js'

const poolConfig = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL }
  : {
      host: process.env.PGHOST || 'db',
      port: Number(process.env.PGPORT || 5432),
      user: process.env.PGUSER || 'maplestart',
      password: process.env.PGPASSWORD || '',
      database: process.env.PGDATABASE || 'maplestart'
    }

const pool = new pg.Pool({
  ...poolConfig,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 5,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000
})

pool.on('error', (err) => console.error('Postgres pool error:', err.message))

// 密码使用 Node 内置 scrypt，格式为 salt:hash。
export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':')
  if (!salt || !/^[a-f0-9]{128}$/i.test(hash || '')) return false
  const candidate = crypto.scryptSync(String(password), salt, 64).toString('hex')
  const left = Buffer.from(candidate, 'hex')
  const right = Buffer.from(hash, 'hex')
  if (left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

// 默认导航页数据：只放常用、权威的站点，用户可在后台随时增删。
const DEFAULT_NAV_CATEGORIES = ['开发', 'AI']
const DEFAULT_NAV_SITES = [
  ['开发', 'GitHub', 'https://github.com', '代码托管与协作', 'https://github.com/favicon.ico', true],
  ['开发', 'MDN', 'https://developer.mozilla.org', 'Web 开发文档', 'https://developer.mozilla.org/favicon.ico', false],
  ['AI', 'DeepSeek', 'https://deepseek.com/', '深度求索', 'https://www.deepseek.com/favicon.ico', true],
  ['AI', 'Claude', 'https://claude.ai', 'Anthropic 助手', 'https://claude.ai/favicon.ico', false]
]

// 旧版示例数据，用于判断用户是否从未改动过，从而安全升级默认值。
const OLD_NAV_CATEGORIES = ['开发', 'AI', '工具']
const OLD_NAV_URLS = [
  'https://github.com',
  'https://developer.mozilla.org',
  'https://stackoverflow.com',
  'https://chat.deepseek.com',
  'https://claude.ai',
  'https://grok.com',
  'https://dash.cloudflare.com',
  'https://vercel.com',
  'https://www.npmjs.com'
]

async function seedDefaultNav() {
  const categoryIds = {}
  for (let i = 0; i < DEFAULT_NAV_CATEGORIES.length; i++) {
    const { rows } = await pool.query(
      'INSERT INTO nav_categories (name, position) VALUES ($1, $2) RETURNING id',
      [DEFAULT_NAV_CATEGORIES[i], i]
    )
    categoryIds[DEFAULT_NAV_CATEGORIES[i]] = rows[0].id
  }
  for (let i = 0; i < DEFAULT_NAV_SITES.length; i++) {
    const [category, name, url, description, iconUrl, pinned] = DEFAULT_NAV_SITES[i]
    await pool.query(
      'INSERT INTO nav_sites (category_id, name, url, description, icon_url, is_pinned, position) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [categoryIds[category], name, url, description, iconUrl || `${new URL(url).origin}/favicon.ico`, pinned, i]
    )
  }
}

// 启动时幂等建表 + 初始化默认数据。
async function initOnce() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admins (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS search_engines (
      id SERIAL PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      url_template TEXT NOT NULL,
      icon_svg TEXT,
      icon_url TEXT,
      is_enabled BOOLEAN NOT NULL DEFAULT true,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS nav_links (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      icon_svg TEXT,
      icon_url TEXT,
      is_enabled BOOLEAN NOT NULL DEFAULT true,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS nav_categories (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS nav_sites (
      id SERIAL PRIMARY KEY,
      category_id INTEGER REFERENCES nav_categories(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      description TEXT,
      icon_svg TEXT,
      icon_url TEXT,
      is_pinned BOOLEAN NOT NULL DEFAULT false,
      is_enabled BOOLEAN NOT NULL DEFAULT true,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_search_engines_position ON search_engines(position, id);
    CREATE INDEX IF NOT EXISTS idx_nav_links_position ON nav_links(position, id);
    CREATE INDEX IF NOT EXISTS idx_nav_categories_position ON nav_categories(position, id);
    CREATE INDEX IF NOT EXISTS idx_nav_sites_position ON nav_sites(position, id);
  `)

  const username = String(process.env.ADMIN_USERNAME || 'admin').trim()
  if (!username || username.length > 80) throw new Error('ADMIN_USERNAME must be between 1 and 80 characters')
  const exists = await pool.query('SELECT id FROM admins LIMIT 1')
  if (exists.rowCount === 0) {
    const password = String(process.env.ADMIN_PASSWORD || '')
    if (password.length < 8) throw new Error('ADMIN_PASSWORD must be at least 8 characters for first initialization')
    await pool.query('INSERT INTO admins (username, password_hash) VALUES ($1, $2)', [username, hashPassword(password)])
    console.log(`Initialized admin: ${username}`)
  }

  const seeded = await pool.query("SELECT value FROM settings WHERE key = 'seeded'")
  if (seeded.rowCount === 0) {
    for (let i = 0; i < DEFAULT_ENGINES.length; i++) {
      const engine = DEFAULT_ENGINES[i]
      await pool.query(
        'INSERT INTO search_engines (slug, name, url_template, icon_svg, position) VALUES ($1,$2,$3,$4,$5)',
        [engine.slug, engine.name, engine.urlTemplate, engine.iconSvg, i]
      )
    }
    await pool.query("INSERT INTO settings (key, value) VALUES ('engineSeedVersion', '4'::jsonb) ON CONFLICT (key) DO NOTHING")
    const links = [
      ['GitHub', 'https://github.com', 'https://github.com/favicon.ico'],
      ['个人世界', 'https://hwd.pw/', 'https://hwd.pw/wp-content/uploads/2025/05/cropped-logo-32x32.png'],
      ['DeepSeek', 'https://deepseek.com/', 'https://www.deepseek.com/favicon.ico'],
      ['微信读书', 'https://weread.qq.com', 'https://weread.qq.com/favicon.ico']
    ]
    for (let i = 0; i < links.length; i++) {
      await pool.query(
        'INSERT INTO nav_links (name, url, icon_url, position) VALUES ($1,$2,$3,$4)',
        [links[i][0], links[i][1], links[i][2], i]
      )
    }
    const defaults = {
      title: '落枫起始页',
      subtitle: '开启你的旅程...',
      language: 'zh',
      showQuote: true,
      showClock: true,
      loginPath: '/login',
      bgDay: '/img/bg-day.jpg',
      bgNight: '/img/bg-night.jpg',
      footer: '© 落枫贰〇贰伍',
      footerUrl: 'https://github.com/hwdpw/MapleStart'
    }
    for (const [key, value] of Object.entries(defaults)) {
      await pool.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, JSON.stringify(value)])
    }
    await pool.query("INSERT INTO settings (key, value) VALUES ('seeded', 'true'::jsonb)")
  }

  // 引擎默认数据迁移：确保静态版的 10 个默认引擎都存在。
  // 只补缺失的 slug，不覆盖用户自己改过的同名项；v4 会修复旧版本只迁移了一部分的情况。
  const engineVersionRow = await pool.query("SELECT value FROM settings WHERE key='engineSeedVersion'")
  const engineVersion = Number(engineVersionRow.rows[0]?.value || 0)
  if (engineVersion < 4) {
    const oldMusicUrl = 'https://y.qq.com/n/ryqq_v2/search?w={query}&t=song'
    const { rows: music } = await pool.query(
      'SELECT id FROM search_engines WHERE slug=$1 AND name=$2 AND url_template=$3',
      ['music', 'Music', oldMusicUrl]
    )
    const spotify = DEFAULT_ENGINES.find((engine) => engine.slug === 'spotify')
    if (music[0] && spotify) {
      await pool.query(
        'UPDATE search_engines SET slug=$1, name=$2, url_template=$3, icon_svg=$4 WHERE id=$5',
        [spotify.slug, spotify.name, spotify.urlTemplate, spotify.iconSvg, music[0].id]
      )
    }

    const { rows: currentEngines } = await pool.query('SELECT slug FROM search_engines')
    const existingSlugs = new Set(currentEngines.map((row) => row.slug))
    for (const engine of DEFAULT_ENGINES) {
      if (existingSlugs.has(engine.slug)) continue
      const { rows: pos } = await pool.query('SELECT COALESCE(MAX(position)+1,0) AS p FROM search_engines')
      await pool.query(
        'INSERT INTO search_engines (slug, name, url_template, icon_svg, position) VALUES ($1,$2,$3,$4,$5)',
        [engine.slug, engine.name, engine.urlTemplate, engine.iconSvg, pos[0].p]
      )
      existingSlugs.add(engine.slug)
    }

    const defaultSlugs = new Set(DEFAULT_ENGINES.map((engine) => engine.slug))
    const { rows: finalEngines } = await pool.query('SELECT slug FROM search_engines')
    if (finalEngines.every((row) => defaultSlugs.has(row.slug))) {
      for (let i = 0; i < DEFAULT_ENGINES.length; i++) {
        await pool.query('UPDATE search_engines SET position=$1 WHERE slug=$2', [i, DEFAULT_ENGINES[i].slug])
      }
    }

    await pool.query("INSERT INTO settings (key, value) VALUES ('engineSeedVersion', '4'::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value")
  }

  // 已有数据库补齐背景配置；旧默认大图迁移到压缩版。
  for (const [key, value] of Object.entries({ bgDay: '/img/bg-day.jpg', bgNight: '/img/bg-night.jpg' })) {
    await pool.query(
      'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING',
      [key, JSON.stringify(value)]
    )
  }

  // 旧默认大图迁移到压缩版；主题固定为按时间自动，不再单独存设置
  await pool.query("UPDATE settings SET value='\"/img/bg-day.jpg\"' WHERE key='bgDay' AND value='\"/img/bglyxz.png\"'")
  await pool.query("UPDATE settings SET value='\"/img/bg-night.jpg\"' WHERE key='bgNight' AND value='\"/img/bghsseyewj.jpg\"'")
  await pool.query("DELETE FROM settings WHERE key='themeMode'")
  // 旧实验版本可能留下 adminPath；后台入口固定为 /admin，不再读取该设置。
  await pool.query("DELETE FROM settings WHERE key='adminPath'")

  // 导航页默认数据：只初始化一次，之后完全由后台管理。
  const navSeeded = await pool.query("SELECT value FROM settings WHERE key='navSeeded'")
  if (navSeeded.rowCount === 0) {
    await seedDefaultNav()
    await pool.query("INSERT INTO settings (key, value) VALUES ('navSeeded', 'true'::jsonb)")
    await pool.query("INSERT INTO settings (key, value) VALUES ('navSeedVersion', '2'::jsonb)")
  }

  // 从未改过旧示例数据时，安全升级为新的精选默认导航。
  const navVersion = await pool.query("SELECT value FROM settings WHERE key='navSeedVersion'")
  if (navVersion.rowCount === 0) {
    const [{ rows: sites }, { rows: categories }] = await Promise.all([
      pool.query('SELECT url FROM nav_sites'),
      pool.query('SELECT name FROM nav_categories ORDER BY position, id')
    ])
    const normalize = (url) => String(url).replace(/\/$/, '')
    const currentUrls = sites.map((site) => normalize(site.url)).sort()
    const expectedUrls = OLD_NAV_URLS.map(normalize).sort()
    const untouched = currentUrls.length === expectedUrls.length
      && currentUrls.every((url, index) => url === expectedUrls[index])
      && categories.map((category) => category.name).join('|') === OLD_NAV_CATEGORIES.join('|')
    if (untouched) {
      await pool.query('DELETE FROM nav_sites')
      await pool.query('DELETE FROM nav_categories')
      await seedDefaultNav()
    }
    await pool.query("INSERT INTO settings (key, value) VALUES ('navSeedVersion', '2'::jsonb)")
  }
}

// 数据库可能比应用晚就绪，失败时重试；Docker 下依赖 db healthy。
async function init() {
  const maxAttempts = Number(process.env.DB_INIT_RETRIES || 30)
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await initOnce()
      return
    } catch (err) {
      console.error(`DB init attempt ${attempt}/${maxAttempts} failed: ${err.message}`)
      if (attempt === maxAttempts) throw err
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
  }
}

export { pool, init }
