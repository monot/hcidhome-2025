import { adminHandler } from './admin/routes.js'
import { readFile } from 'node:fs/promises'
import { assets } from './assets.js'
import { pages, pagePath } from './site.js'
import { render } from './render.js'

const routes = new Map()
const redirects = new Map(['/alumni','/alumni/','/alumni.html'].map(path=>[path,'/people']))
for (const page of pages) {
  const path = pagePath(page.id)
  routes.set(path, page)
  for (const alias of ['/' + page.id, '/' + page.id + '.html', '/' + page.id + '/']) {
    if (alias !== path) redirects.set(alias, path)
  }
}

export function createHandler(db) {
  const admin = adminHandler(db)
  return async (req, res) => {
    function send(status, body, type = 'text/plain; charset=utf-8') {
      res.writeHead(status, {
        'Content-Type': type,
        'Content-Length': Buffer.byteLength(body),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': res.getHeader('Cache-Control') || 'no-cache'
      })
      res.end(req.method === 'HEAD' ? undefined : body)
    }
    try {
      const path = decodeURIComponent(req.url.split('?')[0]).normalize('NFC')
      if (path === '/admin' || path.startsWith('/admin/') || path === '/account' || path.startsWith('/account/')) {
        res.setHeader('Cache-Control','no-store')
        return await admin(req,res,send,path)
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD')
        return send(405, 'Method not allowed')
      }
      if (path.startsWith('/media/') && db.db) {
        const image = db.publicImage(path.slice(7))
        if (image) return send(200,image.bytes,image.mime)
      }
      if (path === '/api/health') {
        db.address()
        return send(200, JSON.stringify({ status: 'ok' }), 'application/json')
      }
      if (redirects.has(path)) {
        const query = req.url.indexOf('?')
        res.setHeader('Location', redirects.get(path) + (query < 0 ? '' : req.url.slice(query)))
        return send(308, '')
      }
      const page = routes.get(path)
      if (page) return send(200, render(page, db.address(), db.published?.(), db.settings?.()), 'text/html; charset=utf-8')
      const asset = assets.get(path)
      if (asset) return send(200, await readFile(asset.file), asset.type)
      return send(404, 'Not found')
    } catch (error) {
      if (error instanceof URIError) return send(400, 'Bad request')
      console.error(error)
      send(500, 'Internal server error')
    }
  }
}
