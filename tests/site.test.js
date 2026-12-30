import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { Duplex } from 'node:stream'
import { once } from 'node:events'
import { createHandler } from '../src/app.js'
import { openDatabase } from '../src/database.js'
import { pages, defaultAddress, pagePath } from '../src/site.js'
import { render } from '../src/render.js'

// Feed HTTP through Node's parser without binding a TCP port.
async function request(server, path, method = 'GET') {
  const chunks = []
  const socket = new Duplex({
    read() {},
    write(chunk, _, done) { chunks.push(chunk); done() }
  })
  const finished = once(socket, 'finish')
  server.emit('connection', socket)
  socket.push(`${method} ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
  await finished
  socket.destroy()
  const raw = Buffer.concat(chunks)
  const split = raw.indexOf('\r\n\r\n')
  const headers = raw.toString('utf8', 0, split)
  return { status: Number(headers.split(' ')[1]), headers, bytes: raw.subarray(split + 4), body: raw.subarray(split + 4).toString() }
}

test('shared layout and legacy URLs', async () => {
  const server = createServer(createHandler({ address: () => defaultAddress }))
  for (const page of pages) {
    const expected = render(page, defaultAddress)
    const path = pagePath(page.id)
    const response = await request(server, path + '?test=1')
    assert.equal(response.status, 200)
    assert.equal(response.body, expected)
    assert.doesNotMatch(expected, /href="(?!https?:)[^"]*\.html"/)
    for (const alias of ['/' + page.id + '.html', '/' + page.id + '/', ...(page.id==='index'?['/index']:[])]) {
      const moved = await request(server, alias + '?test=1')
      assert.equal(moved.status, 308)
      assert.ok(moved.headers.includes('Location: ' + path + '?test=1'))
    }
    for (const tag of ['<header ', '<nav class="primary-menu"', '<footer ']) {
      assert.equal(expected.split(tag).length, 2)
    }
    assert.match(expected, new RegExp('class="menu-item current">\\s*<a class="menu-link" href="' + pagePath(page.parent ?? page.id) + '"'))
    assert.equal(expected.includes('css/swiper.css'), page.id === 'index')
  }
  assert.equal((await request(server, '/')).body, render(pages[0], defaultAddress))
})

test('assets, HEAD and non-public files', async () => {
  const server = createServer(createHandler({ address: () => defaultAddress }))
  for (const path of ['/css/home.css', '/images/logo@2x.png', '/js/functions.bundle.js', '/style.css']) {
    const response = await request(server, path, 'HEAD')
    assert.equal(response.status, 200)
    assert.equal(response.body, '')
    assert.match(response.headers, /Content-Length: [1-9]/)
  }
  for (const path of ['/.env', '/data/hcid.sqlite', '/src/server.js', '/unknown', '/images/../package.json']) {
    assert.equal((await request(server, path)).status, 404)
  }
  assert.equal((await request(server, '/%', 'GET')).status, 400)
  assert.equal((await request(server, '/', 'POST')).status, 405)
})

test('SQLite settings survive restart and render as plain text', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hcid-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const initial = openDatabase(dir)
  assert.deepEqual(initial.address(), defaultAddress)
  initial.close()
  const writer = new DatabaseSync(join(dir, 'hcid.sqlite'))
  writer.prepare("UPDATE site_settings SET value = ? WHERE key = 'address'").run('Lab & SNU\n<test>')
  writer.close()
  const db = openDatabase(dir)
  try {
    const server = createServer(createHandler(db))
    assert.deepEqual(JSON.parse((await request(server, '/api/health')).body), { status: 'ok' })
    assert.match((await request(server, '/people')).body, /Lab &amp; SNU<br>&lt;test&gt;/)
  } finally {
    db.close()
  }
})

test('local HTML and CSS references resolve, including fonts and high-DPI logos', async () => {
  const server = createServer(createHandler({ address: () => defaultAddress }))
  const paths = new Set(pages.map(page => pagePath(page.id)))
  for (const path of paths) {
    const { status, body, headers } = await request(server, path)
    assert.equal(status, 200, path)
    if (!/Content-Type: text\/(html|css)/i.test(headers)) continue
    const source = body.replace(/<!--[\s\S]*?-->/g, '')
    const refs = Array.from(source.matchAll(/(?:\b(?:src|href|poster)=["']|url\(\s*["']?)([^"')]+)/g), m => m[1])
    for (const [, list] of source.matchAll(/srcset="([^"]+)"/g)) {
      refs.push(...list.split(',').map(item => item.trim().split(/\s+/)[0]))
    }
    for (const ref of refs) {
      const url = new URL(ref, 'http://localhost' + path)
      if (url.origin === 'http://localhost') paths.add(url.pathname)
    }
  }
})

test('homepage requests the original hero photo as a high-priority JPEG', async () => {
  const server = createServer(createHandler({ address: () => defaultAddress }))
  const { body } = await request(server, '/')
  const hero = body.match(/<img class="home-hero" src="([^"]+)"[^>]*fetchpriority="high"/)
  assert.ok(hero)
  const response = await request(server, '/' + hero[1])
  assert.equal(response.status, 200)
  assert.match(response.headers, /Content-Type: image\/jpeg/)
  assert.deepEqual(response.bytes, readFileSync('public/images/slider/swiper/home_bg.jpg'))
})

test('admin serves CSS for the dashboard, member lists and login controls', async () => {
  const server = createServer(createHandler({}))
  const response = await request(server, '/admin/style.css')
  assert.equal(response.status, 200)
  assert.match(response.headers, /Content-Type: text\/css/)
  assert.doesNotMatch(response.body, /^\s*(?:import|export|const)\s/m)
  assert.match(response.body, /body\s*\{[^}]*grid-template-columns:/)
  assert.match(response.body, /\.grid\s*\{[^}]*display:\s*grid/)
  assert.match(response.body, /\.records\s+\.row\s*\{/)
  assert.match(response.body, /\.login\s+\.remember\s*\{/)
})
