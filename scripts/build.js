import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { assets } from '../src/assets.js'
import { pages, defaultAddress } from '../src/site.js'
import { render } from '../src/render.js'

rmSync('dist', { recursive: true, force: true })
mkdirSync('dist')
for (const [path, asset] of assets) {
  const output = join('dist', path)
  mkdirSync(dirname(output), { recursive: true })
  copyFileSync(asset.file, output)
}
// GitHub Pages can live under a repository prefix. Keep anchors local and
// resolve other internal links relative to each page's directory.
for (const page of pages) {
  const home = page.id === 'index'
  const root = home ? './' : '../'
  const dir = home ? 'dist' : join('dist', page.id)
  mkdirSync(dir, {recursive:true})
  const html = render(page, defaultAddress)
    .replace(/href="\/([^"]*)"/g, (_, path) => `href="${root}${path ? path + '/' : ''}"`)
    .replace(/(\b(?:href|src|srcset)="|, )(?=images\/|css\/|js\/|style\.css")/g, '$1' + root)
  writeFileSync(join(dir,'index.html'), html)
  if (!home) {
    writeFileSync(`dist/${page.id}.html`, `<!doctype html><meta charset="utf-8">
<meta http-equiv="refresh" content="0;url=./${page.id}/">
<title>${page.title}</title><a href="./${page.id}/">${page.title}</a>`)
  }
}
mkdirSync('dist/alumni',{recursive:true})
for (const [file,target] of [['alumni/index.html','../people/'],['alumni.html','./people/']]) {
  writeFileSync('dist/'+file,`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${target}"><a href="${target}">People</a>`)
}
console.log(`Built ${pages.length} pages and ${assets.size} assets`)
