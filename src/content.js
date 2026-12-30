import seed from './seed.json' with { type: 'json' }

export const defaults = seed.map(({kind, fields, position}, index) => ({
  kind, fields, seed_id: index + 1, position: position ?? (index + 1) * 10
})).sort((a,b)=>a.position-b.position)

export function esc(value = '') {
  return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
}

const heading = (label, id) => `<div class="fancy-title title-border mt-5"><h3${id ? ` id="${id}"` : ''}>${label}</h3></div>`
const link = (id, label) => `<li><a href="#${id}"><div>${label}</div></a></li>`
const lines = text => text.replaceAll('\n','<br>')

export const legacyPortrait = 'images/people/people_temp.jpg'
export const defaultPortrait = 'images/people/people_temp_f.jpg'

function person({name,role,bio,image,email,url,prof}) {
  image ||= defaultPortrait
  const contact = (href, icon) => `<a href="${href}" class="social-icon si-small bg-light rounded-circle h-bg-facebook"><i class="fa fa-${icon}"></i><i class="fa fa-${icon}"></i></a>`
  return `<div class="${prof ? 'col-lg-6' : 'col-lg-3 col-6'}">
    <div class="team${prof ? ' team-list row align-items-start' : ''}">
      <div class="team-image${prof ? ' col-sm-6' : ' team-image-student'}"><img src="${image}" alt="${name}" class="rounded-6"></div>
      <div class="team-desc${prof ? ' col-sm-6' : ''}">
        <div class="team-title"><h4>${name}</h4><span class="${prof ? '' : 'text-black'}">${role}</span>${prof ? '' : `<span>${lines(bio)}</span>`}</div>
        ${prof ? `<div class="team-content">${bio.split('\n\n').map(p=>`<p>${lines(p)}</p>`).join('')}</div>` : ''}
        <div class="d-flex justify-content-${prof?'left':'center'} mt-4">
          ${url ? contact(url,'house') : ''}${email ? contact('mailto:'+email,'envelope') : ''}
        </div>
      </div>
    </div>
  </div>`
}

function profile({name,image,role,bio}) {
  return `<div class="col-lg-6 mb-2"><div class="d-flex align-items-center p-3" style="background:#f8f9fa;border-radius:8px">
    <img src="${image || defaultPortrait}" alt="${name}" class="alumni-photo me-3">
    <div class="alumni-title"><h4>${name}</h4><span class="text-black">${role}</span><span>${bio}</span></div>
  </div></div>`
}

function video({image,venue,authors,url}) {
  return `<div class="portfolio-item">
    <div class="portfolio-image">
      <a href="${url}" data-lightbox="iframe" class="video-overlay-trigger"><img src="${image}" alt="${venue}"></a>
      <div class="bg-overlay">
        <div class="bg-overlay-content dark" data-hover-animate="fadeIn">
          <a href="${url}" class="overlay-trigger-icon bg-light text-dark" data-hover-animate="fadeInDownSmall" data-hover-animate-out="fadeOutUpSmall" data-hover-speed="350" data-lightbox="iframe"><i class="uil uil-play"></i></a>
        </div>
        <div class="bg-overlay-bg dark" data-hover-animate="fadeIn"></div>
      </div>
    </div>
    <div class="portfolio-desc"><span><strong>${venue}</strong><br>${authors}</span></div>
  </div>`
}

function citation(row) {
  // Only the trusted, unchanged Zotero export carries HTML and COinS metadata.
  const source = seed[row.seed_id - 1]
  if (source?.original && Object.entries(source.fields).every(([k,v]) => row.fields[k] === v)) return source.original
  const {citation,url} = row.fields
  return `<div class="csl-entry">${esc(citation)} ${url ? `<a href="${esc(url)}">${esc(url)}</a>` : ''}</div>`
}

function highlight({title,authors,description,award,url}) {
  return `<li><b>${title}</b>${authors ? ', '+authors : ''}<br>${lines(description)}
    ${award ? `<strong>${award}</strong>` : ''} ${url ? `[<a href="${url}">link</a>]` : ''}</li>`
}

export function fill(template, id, rows = defaults, settings = {}) {
  const list = kind => rows.filter(r=>r.kind===kind).map(r=>
    ({...Object.fromEntries(Object.entries(r.fields).map(([k,v])=>[k,esc(v)])),
      prof: r.professor ?? (kind === 'people' && r.fields.group === 'Professors')}))
  const slots = {}
  if (id === 'index') {
    slots.hero = esc(settings.hero || 'images/slider/swiper/home_bg.jpg')
    slots.topics = list('topics').map(t=>`<div class="col-sm-6 col-lg-4"><div class="feature-box fbox-border fbox-effect">
      <div class="fbox-icon"><a href="#"><i class="${t.icon} i-alt"></i></a></div>
      <div class="fbox-content"><h3>${t.title}</h3><p>${t.description}</p></div></div></div>`).join('')
    slots.recent = list('recent').map(r=>`<li><strong>${r.venue}</strong>, ${r.title}</li>`).join('')
    slots.videos = list('videos').map(video).join('')
  } else if (id === 'people') {
    const members = list('people')
    const currentLabel = group => group==='Ph.D.' ? 'Ph.D. Students' : group==='Masters' ? 'Masters Students' : group
    const roster = members.filter(m=>m.graduate!=='1').map(m=>({...m,group:currentLabel(m.group)}))
    const featured = members.filter(m=>m.graduate==='1')
      .map(m=>({...m,role:m.profileRole || m.bio,bio:m.profileBio || m.role}))
    const groups = Map.groupBy(roster, item=>item.group)
    slots.members = [...groups].map(([group,items])=>heading(group)+
      `<div class="row col-mb-50 mb-0">${items.map(person).join('')}</div>`).join('')
    if (featured.length) {
      slots.members += heading('Alumni') + [...Map.groupBy(featured,p=>p.group)].map(([group,items],index)=>
        `<h4${index ? ' class="mt-4"' : ''}>${group}</h4><div class="row col-mb-25 mb-0">${items.map(profile).join('')}</div>`).join('')
    }
  } else if (id === 'publications') {
    const groups = Map.groupBy(rows.filter(r=>r.kind===id),r=>r.fields.year)
    const years = [...groups.keys()].sort().reverse()
    slots.links = years.map(y=>link(esc(y),esc(y))).join('')
    slots.main = years.map(y=>heading(esc(y),esc(y))+
      `<div class="csl-bib-body" style="line-height:2;margin-left:2em;text-indent:-2em">${groups.get(y).map(citation).join('')}</div>`).join('')
  } else {
    const areas = list('areas')
    const projects = list('research')
    slots.links = areas.map(a=>link(a.slug,a.title)).join('')
    slots.main = areas.map(a=>heading(a.title,a.slug)+`<div class="panel-group"><div class="panel panel-default">
      <div class="panel-body"><p>${lines(a.description)}</p><h5>Research Highlights</h5>
      <div class="custom-panel"><ul>${projects.filter(p=>p.area===a.slug).map(highlight).join('<br>')}</ul></div>
      </div></div></div>`).join('')
  }
  return template.replace(/{{(\w+)}}/g, (_,key)=>slots[key])
}
