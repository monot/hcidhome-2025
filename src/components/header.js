import { esc } from '../content.js'
import { menu } from './menu.js'

export function header(page, settings) {
  return `<header id="header" class="card-header">
  <div id="header-wrap">
    <div class="container">
      <div class="header-row">
        <div id="logo">
          <a href="/">
            ${settings.logo ? `<img class="logo-default" src="${esc(settings.logo)}" alt="HCID Logo">` : `<img class="logo-default" srcset="images/logo.png, images/logo@2x.png 2x" src="images/logo@2x.png" alt="HCID Logo">
            <img class="logo-dark" srcset="images/logo-dark.png, images/logo-dark@2x.png 2x" src="images/logo-dark@2x.png" alt="HCID Logo">`}
          </a>
        </div>
        <div class="primary-menu-trigger">
          <button class="cnvs-hamburger" type="button" title="Open Mobile Menu">
            <span class="cnvs-hamburger-box"><span class="cnvs-hamburger-inner"></span></span>
          </button>
        </div>
        ${menu(page, settings)}
      </div>
    </div>
  </div>
  <div class="header-wrap-clone"></div>
</header>`
}
