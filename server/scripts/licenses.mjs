import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
const allowed = new Set([
  'MIT', 'MIT-0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0',
  '0BSD', 'CC0-1.0', 'Unlicense', 'BlueOak-1.0.0', 'Python-2.0', 'PostgreSQL'
])
const allowedExceptions = new Set(['LLVM-exception'])

// 支持 "MIT OR Apache-2.0" 这类 SPDX 表达式；表达式里的每个协议都必须在允许列表。
function isAllowedLicense(expression) {
  const value = String(expression || '').trim()
  if (!value || value === 'UNKNOWN') return false
  const stripped = value
    .replace(/[()]/g, ' ')
    .replace(/\bWITH\b/gi, ' ')
    .replace(/\b(AND|OR)\b/gi, ' ')
  return stripped.split(/\s+/).filter(Boolean).every((part) => allowed.has(part) || allowedExceptions.has(part))
}

const packages = new Map()
for (const [pkgPath, meta] of Object.entries(lock.packages || {})) {
  if (!pkgPath || meta.dev) continue
  const file = path.join(root, pkgPath, 'package.json')
  if (!fs.existsSync(file)) continue
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
  const raw = pkg.license || (Array.isArray(pkg.licenses) ? pkg.licenses.map((item) => item.type).join(' OR ') : null)
  const license = typeof raw === 'string' ? raw : raw?.type || 'UNKNOWN'
  packages.set(pkg.name, { name: pkg.name, version: pkg.version, license })
}

const list = [...packages.values()].sort((a, b) => a.name.localeCompare(b.name))
for (const pkg of list) console.log(`${pkg.name}@${pkg.version}\t${pkg.license}`)

const unknown = list.filter((pkg) => !pkg.license || pkg.license === 'UNKNOWN')
const disallowed = list.filter((pkg) => pkg.license !== 'UNKNOWN' && !isAllowedLicense(pkg.license))
console.log(`\n${list.length} packages checked`)
if (unknown.length || disallowed.length) {
  if (unknown.length) console.error('UNKNOWN:', unknown.map((pkg) => pkg.name).join(', '))
  if (disallowed.length) console.error('DISALLOWED:', disallowed.map((pkg) => `${pkg.name}:${pkg.license}`).join(', '))
  process.exitCode = 1
} else {
  console.log('All licenses are in the allowlist.')
}
