import { fill } from './content.js'
import { readFileSync } from 'node:fs'
import { pages } from './site.js'
import { header } from './components/header.js'
import { footer } from './components/footer.js'

const bodies = new Map(pages.map(({ id }) => [
  id, readFileSync(new URL(`./pages/${id}.html`, import.meta.url), 'utf8')
]))

export function render(page, address, rows, settings = {}) {
  const home = page.id === 'index'
  return `<!DOCTYPE html>
<html dir="ltr" lang="en-US">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Human-Computer Interaction + Design Lab., Seoul National University">
  <title>${page.title} | Human-Computer Interaction+Design Lab.</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Playfair+Display:ital@0;1&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="style.css">
  <link rel="stylesheet" href="css/font-icons.css">
  ${home ? '<link rel="stylesheet" href="css/swiper.css">' : ''}
  <link rel="stylesheet" href="css/custom.css">
  ${home ? '<link rel="stylesheet" href="css/home.css">' : ''}
</head>
<body class="stretched">
  <div id="wrapper">
    ${header(page, settings)}
    ${fill(bodies.get(page.id), page.id, rows, settings)}
    ${footer(address, rows !== undefined)}
  </div>
  <div id="gotoTop" class="uil uil-angle-up"></div>
  <script src="js/plugins.min.js"></script>
  <script src="js/functions.bundle.js"></script>
</body>
</html>
`
}
