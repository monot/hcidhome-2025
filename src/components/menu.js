import { esc } from '../content.js'
import { pages, pagePath } from '../site.js'

export function menu(page, settings) {
  const items = pages.filter(item => !item.parent).map(({ id, title }) => {
    const active = id === (page.parent ?? page.id)
    const current = id === page.id ? ' aria-current="page"' : ''
    return `<li class="menu-item${active ? ' current' : ''}">
      <a class="menu-link" href="${pagePath(id)}"${current}><div>${esc(settings[id] || title)}</div></a>
    </li>`
  })
  return `<nav class="primary-menu" aria-label="Main">
    <ul class="menu-container">${items.join('\n')}</ul>
  </nav>`
}
