import { roles } from './auth.js'
import { memberKinds, memberGroups } from './groups.js'
import { grouped, memberKey, orderedRows } from './order.js'
import { defaultPortrait, legacyPortrait, esc } from '../content.js'
import { sections, labels, longFields, required, imageFields, layoutKeys, imagePaths } from './model.js'

const nav = { dashboard:'대시보드', ...Object.fromEntries(Object.entries(sections).map(([k,v])=>[k,v[0]])),settings:'사이트 설정',accounts:'계정 관리' }
const preview = path => (path.startsWith('media/') ? '/admin/' : '/') + esc(path)
const csrf = user => `<input type="hidden" name="csrf" value="${user.csrf}">`
const button = label => `<button class="primary">${label}</button>`
const credentials = setup => `<label>이메일<input type="email" name="email" required autocomplete="username"></label>
<label>비밀번호${setup?' (12자 이상)':''}<input type="password" name="password" required maxlength="256" autocomplete="${setup?'new':'current'}-password"></label>`

export function screen(user,section,body,action='',saved=false,personal=false) {
  const title=nav[section] || section
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${esc(title)} · HCI+D Lab</title><link rel="stylesheet" href="/admin/style.css"></head>
    <body class="${user?'':'login'}">${user?`<aside><strong>hci+d <span>lab.</span></strong>
      ${Object.entries(nav).filter(([k])=>user.role==='admin'||!['settings','accounts'].includes(k)).map(([key,label])=>
        `<a class="${key===section?'active':''}" href="/admin/${key}">${label}</a>`).join('')}
      <a href="/" target="_blank" rel="noopener">홈페이지 보기 ↗</a><small>${esc(user.email)}</small>
      <a class="${section==='비밀번호 변경'?'active':''}" href="/admin/password">비밀번호 변경</a>
      <form method="post" action="/admin/logout">${csrf(user)}<button>로그아웃</button></form></aside>`:''}
    <main><header><div><b class="kicker">HCI+D LAB &nbsp; / &nbsp; ${personal?'ACCOUNT':'ADMIN'}</b><h1>${esc(title)}</h1></div>${action}</header>
    ${saved?'<p class="notice">저장했습니다.</p>':''}${body}</main></body></html>`
}

const personalScreen=(title,body)=>screen(null,title,body+'<a class="muted" href="/">← 홈페이지로 돌아가기</a>','',false,true)

export function accountLogin(register,changed,error='') {
  const title=register?'회원가입':'사용자 로그인'
  return personalScreen(title,`<form class="panel" method="post" action="/account/${register?'register':'login'}">
    ${error?`<p role="alert">${esc(error)}</p>`:''}
    ${changed?'<p class="notice">비밀번호를 변경했습니다. 다시 로그인해 주세요.</p>':''}
    ${credentials(register)}
    ${register?'<label>비밀번호 확인<input required type="password" name="confirmPassword" maxlength="256" autocomplete="new-password"></label>':''}
    ${button(register?'가입하기':'로그인')}</form>
    <p><a href="/account/${register?'login':'register'}">${register?'이미 계정이 있으신가요? 로그인':'계정이 없으신가요? 회원가입'}</a></p>`)
}

export function accountHome(user) {
  return personalScreen('내 계정',`<section class="panel account">
    <span class="status">${roles[user.role]}</span><h2>${esc(user.email)}</h2>
    <p><a class="btn primary" href="/account/password">비밀번호 변경</a></p>
    ${user.role==='user'?'':'<p><a href="/admin">관리자 페이지로 이동 ↗</a></p>'}
    <form method="post" action="/account/logout">${csrf(user)}<button>로그아웃</button></form></section>`)
}

export function passwordForm(user,base,error='') {
  const body=`<form class="panel password" method="post" action="${base}/password">
    ${csrf(user)}<input type="hidden" name="email" autocomplete="username" value="${esc(user.email)}">
    <p>${esc(user.email)}</p>
    ${error?`<p role="alert">${esc(error)}</p>`:''}
    <label>현재 비밀번호<input type="password" name="currentPassword" autocomplete="current-password" required maxlength="256"></label>
    <label>새 비밀번호 (12~256자)<input type="password" name="newPassword" autocomplete="new-password" required minlength="12" maxlength="256"></label>
    <label>새 비밀번호 확인<input type="password" name="confirmPassword" autocomplete="new-password" required minlength="12" maxlength="256"></label>
    <p>변경하면 이 기기를 포함한 모든 기기에서 로그아웃됩니다.</p>
    ${button('비밀번호 변경')} <a href="${base}">취소</a></form>`
  return base==='/account'?personalScreen('비밀번호 변경',body):screen(user,'비밀번호 변경',body)
}

export function login(setup,changed=false) {
  return screen(null,setup?'첫 관리자 등록':'관리자 로그인',`<form class="panel" method="post" action="/admin/${setup?'setup':'login'}">
    ${setup?'<label>일회용 설정 코드<input required name="code" autocomplete="off"></label><p class="muted">서버 데이터 폴더의 initial-admin-setup.txt에서 확인하세요.</p><br>':''}
    ${changed&&!setup?'<p class="notice" role="status">비밀번호를 변경했습니다. 새 비밀번호로 로그인해 주세요.</p>':''}
    ${credentials(setup)}
    <label class="remember"><input type="checkbox" name="remember" aria-describedby="remember-help"> 로그인 상태 유지 (30일)</label>
    <p id="remember-help" class="muted">개인 기기에서만 선택하세요.</p>
    ${button(setup?'관리자 등록 후 로그인':'로그인')}</form>
    ${setup?'':'<p><a href="/account">사용자 로그인</a> · <a href="/account/register">회원가입</a></p>'}
    <a class="muted" href="/">← 홈페이지로 돌아가기</a>`)
}

export function dashboard(db,user) {
  const counts=db.prepare('SELECT kind,count(*) AS total,sum(visible) AS live FROM content WHERE archived=0 GROUP BY kind').all()
  return screen(user,'dashboard',`<p>공개 설정한 항목과 전체 등록 건수입니다.</p><div class="grid">
    ${Object.keys(sections).map(kind=>{
      const c=counts.find(row=>row.kind===kind)
      return `<a href="/admin/${kind}">${nav[kind]}<strong>${c?.live||0}</strong><small>전체 ${c?.total||0}건</small></a>`
    }).join('')}</div><p class="muted">공개 항목을 저장하면 홈페이지에 바로 반영됩니다. 졸업생의 People 표시 여부는 전체 구성원에서 변경합니다.</p>`)
}

export function groupEditor(db,user,kind,saved) {
  const groups=memberGroups(db,kind)
  const rows=groups.map(g=>`<form method="post" class="row group-row" data-key="${g.id}:${g.version}">
    ${csrf(user)}<input type="hidden" name="id" value="${g.id}"><input type="hidden" name="version" value="${g.version}">
    ${groups.length>1?`<button type="button" class="grip" aria-label="${esc(g.name)} 순서 변경">⠿</button>`:''}
    <input class="group-name" aria-label="그룹명" name="name" value="${esc(g.name)}" maxlength="80" required>
    <small>${g.active}명${g.total>g.active?' · 보관 '+(g.total-g.active)+'명':''}</small>
    <button name="action" value="rename">이름 저장</button>
    ${g.total?'':'<button name="action" value="remove" formnovalidate>삭제</button>'}
  </form>`).join('')
  return screen(user,kind,`<h2>그룹 관리</h2>
    <form method="post" class="panel tools">${csrf(user)}
      <input class="group-name" name="name" aria-label="새 그룹명" placeholder="새 그룹명" maxlength="80" required>
      <button class="primary" name="action" value="add">+ 그룹 추가</button>
    </form>
    <p class="muted">⠿를 끌면 그룹 순서가 저장됩니다. 공개된 사람이 없는 그룹은 홈페이지에 표시되지 않습니다.</p>
    <div id="order-message" role="status" aria-live="polite"></div><script defer src="/admin/sort.js"></script>
    ${rows?`<div class="panel sortable group-list">${rows}</div>`:''}
    <p class="muted">이름을 바꾸면 보관 중인 항목도 함께 변경됩니다. 소속된 사람이 없는 그룹만 삭제할 수 있습니다.</p>`,
    `<a class="btn" href="/admin/${kind}">목록으로</a>`,saved)
}

function membershipControls(db,selected) {
  const groups=memberGroups(db,'people')
  return `<fieldset class="memberships"><legend>소속 그룹 *</legend>
    <p class="muted">여러 그룹을 선택할 수 있습니다. 예를 들어 석사 졸업 후 박사과정에 진학했다면 현 구성원 Ph.D.와 졸업생 Masters를 선택하세요.</p>
    ${['현 구성원','졸업생'].map((label,index)=>`<div><strong>${label}</strong>
      ${groups.map(g=>{
        const key=index+':'+g.id
        return `<label><input type="checkbox" name="membership" value="${key}" ${selected.has(key)?'checked':''}> ${esc(g.name)}</label>`
      }).join('')}</div>`).join('')}</fieldset>`
}

export function listing(db,user,kind,query) {
  const q=(query.get('q')||'').trim().toLowerCase()
  const archived=query.get('archived')==='1'
  const groups=memberKinds.has(kind) ? memberGroups(db,kind) : null
  const status=groups && ['current','alumni','featured'].includes(query.get('status')) ? query.get('status') : ''
  const selected=groups?.find(g=>g.id===Number(query.get('group')))
  const sortable=!q && !archived && status!=='featured'
  const rows=orderedRows(db,kind,archived).filter(({f,visible})=>{
    if (selected && f.group!==selected.name) return false
    if ((status==='current' && f.graduate) || (status==='alumni' && !f.graduate)) return false
    if (status==='featured' && !(visible && f.graduate)) return false
    return Object.values(f).join(' ').toLowerCase().includes(q)
  })
  const base='/admin/'+kind
  const buckets=new Map(grouped(kind,rows))
  const sectionsInOrder=groups ? [false,true].flatMap(graduate=>groups.map(g=>[
    (graduate?'졸업생':'현 구성원')+' · '+g.name,
    buckets.get(memberKey({graduate,group:g.name}))||[],g.id,graduate
  ])) : [...buckets]
  const list=sectionsInOrder.map(([label,items,groupId,graduate])=>{
    if (!items.length) return ''
    const movable=sortable && items.length>1
    const content=items.map(({id,f,version,visible})=>{
      const title=esc(f.name||f.title||f.citation||f.authors)
      const hint=esc((graduate && (f.profileRole||f.bio))||f.role||f.venue||f.slug||'')
      const image=f.image || (groups && defaultPortrait)
      return `<div class="row" data-key="${id}:${version}">
        ${movable?`<button type="button" class="grip" aria-label="${title} 순서 변경" title="드래그하거나 위아래 방향키로 이동">⠿</button>`:''}
        ${image?`<img class="thumb" src="${preview(image)}" alt="">`:''}
        <a class="summary" href="${base}/${id}">${hint?`<small>${hint}</small>`:''}<strong>${title}</strong></a>
        ${archived?'<span class="status off">보관</span>':groups?
          `<label class="visibility"><input type="checkbox" data-visible aria-label="${title} People 공개" ${visible?'checked':''}> People 공개</label>`:
          visible?'<span class="status">공개</span>':'<span class="status off">비공개</span>'}
        <a class="btn" href="${base}/${id}">편집</a></div>`
    }).join('')
    const add=groupId && sortable ? `<a class="group-add" href="${base}/new?group=${groupId}${graduate?'&amp;status=alumni':''}">+ 이 그룹에 추가</a>` : ''
    return `<section class="${groups?'member-section':'panel records'}">${label?`<h2>${esc(label)} <small>${items.length}건</small>${add}</h2>`:''}
      <div ${groupId?`data-membership="${Number(graduate)}:${groupId}"`:''} ${movable?'class="sortable"':''}>${content}</div></section>`
  }).join('')
  const preset=new URLSearchParams()
  if (selected) preset.set('group',selected.id)
  if (status) preset.set('status',status)
  return screen(user,kind,`<form class="tools">${archived?'<input type="hidden" name="archived" value="1">':''}
    ${groups?`<select name="status" aria-label="구성원 구분">
      ${Object.entries({'':'전체',current:'현 구성원',alumni:'졸업생',featured:'People 소개 졸업생'}).map(([k,v])=>`<option value="${k}" ${status===k?'selected':''}>${v}</option>`).join('')}</select>
      <select name="group" aria-label="그룹"><option value="">모든 그룹</option>${groups.map(g=>`<option value="${g.id}" ${selected===g?'selected':''}>${esc(g.name)}</option>`).join('')}</select>`:''}
    <input type="search" name="q" value="${esc(q)}" placeholder="${groups?'이름, 소속, 전공 검색':'이름, 제목, 연도 검색'}"><button>검색</button>
    ${kind==='areas'?'':`<a href="${base}${archived?'':'?archived=1'}">${archived?'목록':'보관함'}</a>`}</form>
    ${groups && !archived?'<p class="order-hint">People 공개를 체크하면 프로필에서 선택한 모든 그룹에 표시됩니다. 공개 여부는 즉시 저장되며 순서는 그룹별로 조정할 수 있습니다.</p>':''}
    <p class="order-hint">${groups?new Set(rows.map(r=>r.id)).size+'명':rows.length+'건'} &nbsp; ${sortable?'왼쪽 ⠿를 끌거나 선택한 뒤 ↑ ↓ 키로 옮기면 자동 저장됩니다.':!archived?`<a href="${base}">전체 목록에서 순서 변경 →</a>`:''}</p>
    ${sortable || (groups && !archived)?`<div id="order-message" role="status" aria-live="polite"></div><script defer src="/admin/sort.js"></script>`:''}
    ${groups && list?`<div class="panel records members">${list}</div>`:list || '<p class="muted">해당 항목이 없습니다.</p>'}`,`<div class="tools">${groups?`<a class="btn" href="${base}/groups">그룹 관리</a>`:''}
    ${groups?.length===0?'':`<a class="btn primary" href="${base}/new${preset.size?'?'+esc(preset):''}">+ 새 항목</a>`}</div>`,query.has('saved'))
}

function field(db,key,value='',locked=false,kind) {
  if (key==='memberships') return membershipControls(db,value)
  const attrs=`name="${key}" ${required.includes(key)?'required':''}`
  let control=`<input ${attrs} value="${esc(value)}" ${locked?'readonly':''}>`
  if(longFields.includes(key)) control=`<textarea ${attrs} rows="6">${esc(value)}</textarea>`
  if(key==='area'){
    const areas=db.prepare("SELECT fields FROM content WHERE kind='areas' ORDER BY position").all().map(r=>JSON.parse(r.fields))
    control=`<select ${attrs}>${areas.map(a=>`<option value="${esc(a.slug)}" ${a.slug===value?'selected':''}>${esc(a.title)}</option>`).join('')}</select>`
  }
  if(imageFields.includes(key)){
    const choices=[...imagePaths,...db.prepare('SELECT id FROM images ORDER BY created_at DESC').all().map(r=>'media/'+r.id)]
    const portrait=value || (kind==='people' && defaultPortrait)
    control=`${portrait?`<img class="preview" src="${preview(portrait)}" alt="">`:''}<select ${attrs}><option value="">기본값 사용</option>
      ${choices.filter(path=>kind!=='people' || path!==legacyPortrait).map(path=>`<option ${path===value?'selected':''}>${esc(path)}</option>`).join('')}</select></label>
      <label>새 이미지 업로드 (JPEG, PNG · 최대 5MB)<input type="file" name="${key}File" accept="image/jpeg,image/png">`
  }
  return `<label>${labels[key]}${required.includes(key)?' *':''}${control}</label>`
}

function bibtexPanel(existing) {
  return `<details class="bibtex" ${existing?'':'open'}>
    <summary>BibTeX 붙여넣기</summary>
    <p class="muted">논문 한 건을 붙여넣으면 APA 형식으로 변환합니다. 아래에 직접 입력해도 됩니다.</p>
    <textarea id="bibtex" rows="5" aria-label="BibTeX 원문" spellcheck="false" maxlength="50000"
      placeholder="@article{lee2025, …}"></textarea>
    <div class="bibtex-actions"><button type="button" id="bibtex-fill">자동 채우기</button>
      <button type="button" id="bibtex-undo" hidden>되돌리기</button>
      <span id="bibtex-status" role="status"></span></div>
  </details><script defer src="/admin/bibtex-form.js"></script>`
}

export function edit(store,user,kind,row,query) {
  const settings=kind==='settings'
  const values=settings?{...store.settings(),address:store.address().join('\n')}:JSON.parse(row?.fields||'{}')
  const saved=query.has('saved')
  const groupId=Number(query.get('group'))
  if(memberKinds.has(kind)){
    values.memberships=new Set(row ? store.db.prepare('SELECT graduate,group_id FROM member_assignments WHERE member_id=?')
      .all(row.id).map(a=>a.graduate+':'+a.group_id) : [])
    if (!row && groupId) values.memberships.add((['alumni','featured'].includes(query.get('status'))?'1:':'0:')+groupId)
  }
  const keys=settings?layoutKeys:sections[kind][1].split(' ')
  const hidden=`${csrf(user)}<input type="hidden" name="version" value="${row?.version||0}">`
  return screen(user,kind,`<form class="panel" method="post" enctype="multipart/form-data">
    ${hidden}${kind==='publications'?bibtexPanel(row):''}${keys.map(k=>field(store.db,k,values[k],k==='slug'&&row,kind)).join('')}
    ${settings?'':`<label><input type="checkbox" name="visible" ${row?.visible?'checked':''} ${row?.archived?'disabled':''}> ${kind==='people'?'People 공개 (선택한 모든 그룹)':'홈페이지 공개'}</label>`}
    <div class="tools">${button('저장')}<a href="/admin/${kind}">취소</a></div></form>
    ${row && kind!=='areas'?`<form method="post">${hidden}<button name="archive" value="${row.archived?0:1}">${row.archived?'비공개로 복원':'보관함으로 이동'}</button></form>`:''}`,
    settings?'':`<a href="/admin/${kind}">목록으로</a>`,saved)
}

const roleOptions = selected => Object.entries(roles).map(([role,label])=>
  `<option value="${role}"${role===selected?' selected':''}>${label}</option>`).join('')

export function accounts(db,user,saved) {
  const rows=db.prepare('SELECT id,email,role,enabled FROM users ORDER BY id').all()
  return screen(user,'accounts',`<div class="panel">
    <p>회원가입 시 이메일 소유 여부를 확인하지 않습니다. 권한을 부여하기 전에 본인임을 확인해 주세요.</p>
    <p class="muted">편집자는 콘텐츠를, 관리자는 콘텐츠와 사이트 설정, 계정을 관리합니다. 권한을 변경하면 해당 계정은 로그아웃됩니다.</p>
    ${rows.map(r=>`<form method="post" class="row">${csrf(user)}
      <span class="summary">${esc(r.email)} · ${roles[r.role]}${r.enabled?'':' · 중지됨'}</span>
      ${r.id===user.id?'내 계정':`<input type="hidden" name="previousRole" value="${r.role}">
        <select aria-label="${esc(r.email)} 권한" name="role">${roleOptions(r.role)}</select>
        <button name="changeRole" value="${r.id}">권한 변경</button>
        <button name="toggle" value="${r.id}">${r.enabled?'사용 중지':'다시 활성화'}</button>`}</form>`).join('')}</div>
    <form method="post" class="panel">${csrf(user)}<h2>계정 추가</h2>${credentials(true)}
    <label>권한<select name="role">${roleOptions('user')}</select></label>
    ${button('계정 추가')}</form>`,'',saved)
}
