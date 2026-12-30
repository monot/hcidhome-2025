import { readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const types = new Map(Object.entries({
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2'
}))

const root = fileURLToPath(new URL('../public/', import.meta.url))
export const assets = new Map()
for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
  const type = types.get(extname(entry.name).toLowerCase())
  if (!entry.isFile() || !type) continue
  const file = join(entry.parentPath, entry.name)
  const path = file.slice(root.length).normalize('NFC').replaceAll('\\', '/')
  if (!path.startsWith('.') && !path.includes('/.')) assets.set('/' + path, { file, type })
}
