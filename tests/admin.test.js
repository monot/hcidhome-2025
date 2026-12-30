import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { openDatabase } from '../src/database.js'
import { createHandler } from '../src/app.js'
import { sections } from '../src/admin/model.js'

test('admin setup, publishing, uploads, access control and persistence', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'hcid-admin-'))
  let store=openDatabase(dir)
  const server=createServer(createHandler(store))
  t.after(()=>{server.close();store.close();rmSync(dir,{recursive:true,force:true})})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  let cookie=''
  async function run(url,fields,origin=base) {
    const form=new FormData()
    for(const [key,value] of Object.entries(fields||{})) {
      for (const item of [value].flat()) form.append(key,item)
    }
    const res=await fetch(base+url,{redirect:'manual',method:fields?'POST':'GET',
      headers:{origin,cookie},body:fields?form:undefined})
    if(res.headers.has('set-cookie')) cookie=res.headers.get('set-cookie').split(';')[0]
    const bytes=Buffer.from(await res.arrayBuffer())
    return {status:res.status,body:bytes.toString(),bytes}
  }
  const admin={email:'test@example.org',password:'test-password-for-local-test'}
  assert.equal(store.published().length,162)
  const published=store.published()
  assert.equal(published.filter(r=>r.kind==='publications').length,82)
  assert.equal(published.filter(r=>r.kind==='publications' && r.fields.year==='2026').length,9)
  assert.match((await run('/people')).body,/Eunji Kim/)
  assert.match((await run('/admin')).body,/첫 관리자/)
  assert.equal((await run('/admin/setup',{...admin,code:'bad'})).status,400)
  const code=readFileSync(store.setupFile,'utf8').trim()
  assert.equal((await run('/admin/setup',{...admin,code})).status,303)
  assert.ok(!existsSync(store.setupFile))
  const csrf=(await run('/admin')).body.match(/name="csrf" value="(\w+)"/)[1]
  const bibPath='/admin/publications/bibtex'
  const bibtex='@article{kim,author={Kim, Sora and Joonhwan Lee},title={A Study of {HCI}},journal={Lab Journal},year={2025},volume={4},number={2},pages={10--15},doi={https://doi.org/10.1234/test},url={https://example.org}}'
  assert.match((await run('/admin/publications/new')).body,/id="bibtex"/)
  assert.equal((await run('/admin/bibtex-form.js')).status,200)
  assert.equal((await run(bibPath,{bibtex})).status,403)
  const converted=await run(bibPath,{csrf,bibtex})
  assert.equal(converted.status,200)
  assert.deepEqual(JSON.parse(converted.body),{
    year:'2025',citation:'Kim, S., & Lee, J. (2025). A Study of HCI. Lab Journal, 4(2), 10–15.',url:'https://doi.org/10.1234/test'
  })
  for (const invalid of ['',bibtex.slice(0,-1),bibtex+'\n'+bibtex,'@misc{x,title={Missing fields}}',bibtex.replace(/doi=.*$/, 'url={javascript:bad}}')]) {
    const bad=await run(bibPath,{csrf,bibtex:invalid})
    assert.equal(bad.status,400)
    assert.ok(JSON.parse(bad.body).error)
  }
  const arxiv=await run(bibPath,{csrf,bibtex:'@misc{ar,year=2025,author={Joonhwan Lee},title={Research},eprint={2503.21191},archivePrefix={arXiv}}'})
  assert.equal(JSON.parse(arxiv.body).url,'https://arxiv.org/abs/2503.21191')
  const conference=await run(bibPath,{csrf,bibtex:'@inproceedings{chi,author={이준환},title={인간과 AI},booktitle={CHI},year=2026,pages={1--8},url={https://example.org/paper}}'})
  assert.deepEqual(JSON.parse(conference.body),{year:'2026',citation:'이준환. (2026). 인간과 AI. CHI, 1–8.',url:'https://example.org/paper'})
  assert.doesNotMatch((await run('/publications')).body,/A Study of HCI/)
  const faculty='0:'+store.db.prepare('SELECT id FROM member_groups WHERE professor=1').get().id
  for (const kind of Object.keys(sections)){
    assert.equal((await run('/admin/'+kind)).status,200)
    assert.equal((await run('/admin/'+kind+'/new')).status,200)
    const row=store.db.prepare('SELECT * FROM content WHERE kind=? LIMIT 1').get(kind)
    const edit='/admin/'+kind+'/'+row.id
    assert.equal((await run(edit)).status,200)
    assert.equal((await run(edit,{csrf,version:row.version,position:row.position,visible:'on',membership:faculty,...JSON.parse(row.fields)})).status,303,kind)
  }
  for (const [kind,field] of [['people','group'],['publications','year'],['research','area'],['videos',null]]) {
    const route='/admin/'+kind
    const list=(await run(route)).body
    assert.match(list,/class="grip"/)
    assert.doesNotMatch((await run(route+'?q=test')).body,/class="grip"/)
    assert.doesNotMatch((await run(route+'?archived=1')).body,/class="grip"/)
    const rows=store.db.prepare('SELECT * FROM content_placements WHERE kind=? ORDER BY position,id').all(kind)
    const group=rows.filter(r=>!field || JSON.parse(r.fields)[field]===JSON.parse(rows[0].fields)[field])
    const before=group.map(r=>r.id+':'+r.version)
    const id=group.map(r=>r.id).reverse()
    const order=route+'/order'
    assert.equal((await run(order,{membership:faculty,before,id})).status,403)
    assert.equal((await run(order,{membership:faculty,csrf,before,id:id.slice(1)})).status,409)
    assert.equal((await run(order,{membership:faculty,csrf,before,id:[id[1],...id.slice(1)]})).status,409)
    if(field) assert.equal((await run(order,{membership:faculty,csrf,before,id:[rows.at(-1).id,...id.slice(1)]})).status,409)
    const saved=await run(order,{membership:faculty,csrf,before,id})
    assert.equal(saved.status,200)
    assert.equal((await run(order,{membership:faculty,csrf,before,id})).status,409)
    const visible=store.published().filter(r=>r.kind===kind && (!field || r.fields[field]===JSON.parse(rows[0].fields)[field]))
    assert.deepEqual(visible.map(r=>r.seed_id),group.map(r=>r.seed_id).reverse())
    if(kind==='people'){
      const page=(await run('/people')).body
      assert.ok(page.indexOf('Hajin Lim') < page.indexOf('Joonhwan Lee'))
    }
    assert.equal((await run(order,{membership:faculty,csrf,before:JSON.parse(saved.body),id:id.reverse()})).status,200)
  }
  for (const kind of ['people','videos']) {
    const html=(await run('/admin/'+kind)).body
    const images=[...html.matchAll(/class="thumb" src="([^"]+)"/g)]
    assert.ok(images.length)
    for (const [,url] of images) {
      assert.match(url,/^\/images\//)
      assert.equal((await run(url)).status,200)
    }
    if (kind!=='videos') assert.match(html,/그룹 관리/)
  }
  const groups='/admin/people/groups'
  const getGroups=()=>store.db.prepare("SELECT * FROM member_groups WHERE kind='people' ORDER BY position").all()
  const phd=getGroups().find(g=>g.name==='Ph.D.')
  const masters=getGroups().find(g=>g.name==='Masters')
  for (const url of ['/admin/profiles','/admin/alumni']) assert.equal((await run(url)).status,303)
  const listing=async query=>(await run('/admin/people?'+query)).body
  assert.equal((await listing('')).match(/data-key=/g).length,101)
  assert.equal((await listing('')).match(/class="thumb"/g).length,101)
  assert.equal((await listing('')).match(/data-visible/g).length,101)
  assert.equal((await listing('status=current')).match(/data-key=/g).length,40)
  assert.equal((await listing('status=alumni')).match(/data-visible/g).length,61)
  assert.doesNotMatch(await listing('status=featured'),/data-visible/)
  assert.doesNotMatch(await listing(''),/Alumni 공개|data-scope/)
  assert.doesNotMatch((await run('/people')).body,/Taejae University, Professor/)
  for (const path of ['/alumni','/alumni/','/alumni.html']) assert.equal((await run(path)).status,308)
  assert.doesNotMatch((await run('/people')).body,/<h4>Masters<\/h4>/)
  assert.equal((await run(groups,{csrf,action:'remove',id:phd.id,version:phd.version})).status,400)
  assert.equal((await run(groups,{csrf,action:'add',name:'masters'})).status,400)
  assert.equal((await run(groups,{csrf,action:'add',name:'Visiting'})).status,303)
  const visiting=getGroups().at(-1)
  assert.equal((await run(groups,{csrf,action:'remove',id:visiting.id,version:visiting.version})).status,303)
  const member={csrf,name:'Example Graduate',membership:'0:'+phd.id,visible:'on'}
  for (const membership of [[],['1:9999']])
    assert.equal((await run('/admin/people/new',{...member,membership})).status,400)
  assert.equal((await run('/admin/people/new',member)).status,303)
  const idNew=store.db.prepare('SELECT max(id) AS id FROM content').get().id
  const editMember='/admin/people/'+idNew
  const visibility=editMember+'/visibility'
  assert.equal((await run(visibility,{csrf,scope:'alumni',version:1})).status,400)
  const preview=(await run(editMember)).body
  assert.ok(preview.includes('src="/images/people/people_temp_f.jpg"'))
  assert.ok(!preview.includes('images/people/people_temp.jpg'))
  assert.ok((await run('/people')).body.includes('src="images/people/people_temp_f.jpg" alt="Example Graduate"'))
  const portrait=readFileSync('public/images/people/people_temp_f.jpg')
  const membership=[member.membership,'1:'+masters.id]
  assert.equal((await run(editMember,{...member,membership,profileBio:'M.A. 2025',version:1,imageFile:new Blob([portrait])})).status,303)
  const src=JSON.parse(store.db.prepare('SELECT fields FROM content WHERE id=?').get(idNew).fields).image
  const profile=(await run(editMember)).body
  assert.equal(profile.match(/name="membership" value="[^"]+" checked/g).length,2)
  const both=(await run('/people')).body
  assert.match(both,/Ph.D. Students[\s\S]*Example Graduate[\s\S]*<h4>Masters<\/h4>[\s\S]*Example Graduate[\s\S]*M.A. 2025/)
  assert.equal((await listing('q=Example')).match(/data-visible/g).length,2)
  const setting={version:2,visible:'0'}
  assert.equal((await run(visibility,setting)).status,403)
  assert.equal((await run(visibility,{...setting,csrf})).status,200)
  assert.equal((await run(visibility,{...setting,csrf})).status,409)
  assert.equal((await run('/'+src)).status,404)
  assert.doesNotMatch((await run('/people')).body,/Example Graduate/)
  assert.equal((await run(visibility,{csrf,version:3,visible:'1'})).status,200)
  assert.equal((await run('/'+src)).status,200)
  const placements=graduate=>store.db.prepare(`SELECT id,version FROM content_placements WHERE group_id=? AND json_extract(fields,'$.graduate')=? ORDER BY position,id`)
    .all(graduate?masters.id:phd.id,graduate)
  const current=placements(0).map(r=>r.id)
  const grads=placements(1)
  const move={csrf,membership:membership[1],before:grads.map(r=>r.id+':'+r.version),id:grads.map(r=>r.id).reverse()}
  assert.equal((await run('/admin/people/order',move)).status,200)
  assert.deepEqual(placements(0).map(r=>r.id),current)
  assert.equal(placements(1)[0].id,idNew)
  assert.equal((await run('/admin/people/order',move)).status,409)
  const order={csrf,before:getGroups().map(g=>g.id+':'+g.version),id:[masters.id,...getGroups().filter(g=>g.id!==masters.id).map(g=>g.id)]}
  assert.equal((await run(groups+'/order',order)).status,200)
  assert.equal((await run(groups+'/order',order)).status,409)
  const rename={csrf,action:'rename',name:'M.A. & M.S.',id:masters.id,version:getGroups()[0].version}
  assert.equal((await run(groups,rename)).status,303)
  const people=(await run('/people')).body
  assert.match(people,/<h4>M.A. &amp; M.S.<\/h4>/)
  assert.equal(people.match(/<h4>Example Graduate<\/h4>/g).length,2)
  assert.equal((await run(editMember,{csrf,archive:1,version:6})).status,303)
  assert.equal((await run(groups,{csrf,action:'remove',id:masters.id,version:getGroups()[0].version})).status,400)
  assert.equal((await run('/admin/people/groups',{csrf,action:'rename',name:'Faculty',id:phd.id,version:1})).status,400)
  const entry={csrf,name:'Test <member>',membership:faculty,position:'1',visible:'on'}
  assert.equal((await run('/admin/people/new',{...entry,csrf:''})).status,403)
  assert.equal((await run('/admin/people/new',entry,'https://other.example')).status,403)
  assert.equal((await run('/admin/people/new',{...entry,url:'javascript:bad'})).status,400)
  assert.equal((await run('/admin/people/new',entry)).status,303)
  assert.match((await run('/people')).body,/Test &lt;member&gt;/)
  const id=store.db.prepare('SELECT max(id) AS id FROM content').get().id
  const path='/admin/people/'+id
  assert.equal((await run(path,{csrf,archive:'1',version:1})).status,303)
  assert.doesNotMatch((await run('/people')).body,/Test &lt;member&gt;/)
  assert.equal((await run(path,{...entry,version:1})).status,400)
  assert.equal((await run(path,{csrf,archive:'0',version:2})).status,303)
  assert.doesNotMatch((await run('/people')).body,/Test &lt;member&gt;/)
  const photo=readFileSync('public/images/slider/swiper/home_bg.jpg')
  assert.equal((await run('/admin/settings',{csrf,address:'New address',heroFile:new Blob([photo])})).status,303)
  assert.match((await run('/')).body,/New address/)
  assert.deepEqual((await run('/'+store.settings().hero)).bytes,photo)
  const media=store.settings().hero
  assert.equal((await run('/admin/settings',{csrf,address:'New address'})).status,303)
  assert.equal((await run('/'+media)).status,404)
  assert.deepEqual((await run('/admin/'+media)).bytes,photo)
  const editor={email:'editor@example.org',password:admin.password}
  assert.equal((await run('/admin/accounts',{...editor,csrf,role:'editor'})).status,303)
  assert.equal((await run('/admin/logout',{csrf})).status,303)
  assert.equal((await run('/admin/setup',{...admin,code})).status,403)
  assert.equal((await run('/admin/login',editor)).status,303)
  assert.equal((await run('/admin/accounts')).status,403)
  assert.equal((await run('/admin/settings')).status,403)
  store.close()
  store=openDatabase(dir)
  assert.equal(store.needsSetup(),false)
  assert.deepEqual(getGroups().map(g=>g.name),['M.A. & M.S.','Professors','Ph.D.','Ph.D candidate','Master candidate'])
  assert.equal(store.published().length,162)
  assert.equal(store.address()[0],'New address')
})

async function setupLogin(t){
  const dir=mkdtempSync(join(tmpdir(),'hcid-login-'))
  let store,server,base
  async function start(){
    store=openDatabase(dir)
    server=createServer(createHandler(store))
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    base='http://127.0.0.1:'+server.address().port
  }
  function stop(){server.close();store.close()}
  await start()
  t.after(()=>{stop();rmSync(dir,{recursive:true,force:true})})
  async function request(path,cookie='',fields){
    const url=path.startsWith('/account/') || path==='/'?path:'/admin'+path
    const res=await fetch(base+url,{redirect:'manual',headers:{cookie,origin:base},
      method:fields?'POST':'GET',body:fields?new URLSearchParams(fields):undefined})
    const body=await res.text()
    const header=res.headers.get('set-cookie')||''
    return {body,header,location:res.headers.get('location'),cookie:header.split(';')[0],status:res.status,csrf:body.match(/name="csrf" value="(\w+)"/)?.[1]}
  }
  assert.equal((await request('/account/register','',{email:'early@example.test',password:'before-setup',confirmPassword:'before-setup'})).status,403)
  assert.ok(store.needsSetup())
  const account={email:'demo@example.test',password:'test-account-only'}
  const code=readFileSync(store.setupFile,'utf8').trim()
  const normal=await request('/setup','',{...account,code})
  return {request,account,normal,restart:async()=>{stop();await start();return store},store}
}

test('password change requires current credentials and revokes only this account’s sessions', async t=>{
  const {request,account,normal,restart}=await setupLogin(t)
  const page=await request('/password',normal.cookie)
  assert.match(page.body,/name="currentPassword"/)
  const remembered=await request('/login','',{...account,remember:'on'})
  const editor={...account,email:'editor@example.test',role:'editor'}
  assert.equal((await request('/accounts',normal.cookie,{...editor,csrf:page.csrf})).status,303)
  const other=await request('/login','',editor)
  const password='new test password  '
  const form={csrf:page.csrf,currentPassword:account.password,newPassword:password,confirmPassword:password,email:editor.email}
  const change=overrides=>request('/password',normal.cookie,{...form,...overrides})
  assert.equal((await request('/password','',form)).status,403)
  assert.equal((await change({csrf:''})).status,403)
  for(const invalid of [{currentPassword:'wrong'},{confirmPassword:'different'},
    {newPassword:'short',confirmPassword:'short'},{newPassword:account.password,confirmPassword:account.password}]){
    const failed=await change(invalid)
    assert.equal(failed.status,400)
    assert.ok(!failed.body.includes(password) && !failed.body.includes(account.password))
  }
  const saved=await change({})
  assert.equal(saved.status,303)
  assert.match(saved.header,/Max-Age=0/)
  assert.match((await request(saved.location.slice('/admin'.length))).body,/새 비밀번호로 로그인/)
  for(const session of [normal,remembered]) assert.equal((await request('',session.cookie)).csrf,undefined)
  assert.ok((await request('',other.cookie)).csrf)
  await restart()
  assert.equal((await request('/login','',account)).status,400)
  assert.equal((await request('/login','',{...account,password})).status,303)
})

test('remembered login survives restart and ends on logout, expiry or account suspension', async t=>{
  const fixture=await setupLogin(t)
  const {request,account,normal}=fixture
  let store=fixture.store
  assert.match(normal.header,/Max-Age=28800$/)
  assert.ok((await request('',normal.cookie)).csrf)
  const login=await request('')
  assert.match(login.body,/name="remember"/)
  assert.doesNotMatch(login.body,/name="remember"[^>]*checked/)
  const remember=()=>request('/login','',{...account,remember:'on'})
  const first=await remember()
  assert.match(first.header,/HttpOnly; SameSite=Strict; Path=\/admin; Max-Age=2592000/)
  const hash=store.db.prepare('SELECT token_hash FROM remembered_sessions').get().token_hash
  assert.notEqual(hash,first.cookie.split('=')[1])
  store=await fixture.restart()
  assert.equal((await request('',normal.cookie)).csrf,undefined)
  const {csrf}=await request('',first.cookie)
  assert.ok(csrf)
  const other=await remember()
  assert.match((await request('/logout',first.cookie,{csrf})).header,/Max-Age=0/)
  assert.equal((await request('',first.cookie)).csrf,undefined)
  assert.ok((await request('',other.cookie)).csrf)
  store.db.exec('UPDATE remembered_sessions SET expires_at=0')
  assert.equal((await request('',other.cookie)).csrf,undefined)
  const admin=await remember()
  const token=(await request('',admin.cookie)).csrf
  const editor={...account,email:'edit@example.test',role:'editor'}
  assert.equal((await request('/accounts',admin.cookie,{...editor,csrf:token})).status,303)
  const editorSession=await request('/login','',{...editor,remember:'on'})
  assert.ok((await request('',editorSession.cookie)).csrf)
  const id=store.db.prepare('SELECT id FROM users WHERE email=?').get(editor.email).id
  for(let i=0;i<2;i++){
    assert.equal((await request('/accounts',admin.cookie,{csrf:token,toggle:id})).status,303)
    assert.equal((await request('',editorSession.cookie)).csrf,undefined)
  }
})

test('self-registration, personal password and admin-managed roles',async t=>{
  const {request,normal,store}=await setupLogin(t)
  const credentials={email:'member@example.test',password:'original-password'}
  const signup={...credentials,confirmPassword:credentials.password,role:'admin'}
  assert.match((await request('/')).body,/href="\/account\/register"/)
  assert.match((await request('/account/register')).body,/회원가입/)
  assert.equal((await request('/account/register','',{...signup,confirmPassword:'wrong'})).status,400)
  const member=await request('/account/register','',signup)
  assert.equal(member.location,'/account')
  assert.match(member.header,/Path=\/account;/)
  const profile=await request('/account/',member.cookie)
  assert.match(profile.body,/사용자/)
  assert.doesNotMatch(profile.body,/관리자 페이지/)
  const row=()=>store.db.prepare('SELECT id,role FROM users WHERE email=?').get(credentials.email)
  assert.equal(row().role,'user')
  assert.equal((await request('/account/register','',signup)).status,400)
  assert.equal((await request('/login','',credentials)).header,'')
  for(const path of ['','/people','/accounts','/media/test','/settings']){
    assert.equal((await request(path,member.cookie)).status,403)
  }
  const password='replacement-password'
  const change={currentPassword:credentials.password,newPassword:password,confirmPassword:password}
  assert.equal((await request('/account/password',member.cookie,change)).status,403)
  assert.equal((await request('/account/password',member.cookie,{...change,csrf:profile.csrf})).location,'/account/login?changed=1')
  assert.equal((await request('/account/',member.cookie)).csrf,undefined)
  credentials.password=password
  const session=await request('/account/login','',credentials)
  assert.ok(session.cookie)
  const admin=await request('/accounts',normal.cookie)
  assert.match(admin.body,/권한 변경/)
  const update=(previousRole,role,changeRole=row().id)=>request('/accounts',normal.cookie,{csrf:admin.csrf,changeRole,role,previousRole})
  assert.equal((await update('admin','user',1)).status,400)
  assert.equal((await update('user','unknown')).status,400)
  assert.equal((await update('user','editor')).status,303)
  assert.equal((await request('/account/',session.cookie)).csrf,undefined)
  const editor=await request('/login','',{...credentials,remember:'on'})
  assert.ok((await request('/people',editor.cookie)).csrf)
  assert.equal((await request('/accounts',editor.cookie)).status,403)
  assert.equal((await update('user','admin')).status,400)
  assert.equal((await update('editor','admin')).status,303)
  assert.equal((await request('',editor.cookie)).csrf,undefined)
  const promoted=await request('/login','',credentials)
  assert.ok((await request('/accounts',promoted.cookie)).csrf)
  assert.equal((await update('admin','user')).status,303)
  assert.equal((await request('',promoted.cookie)).csrf,undefined)
  assert.equal(row().role,'user')
})

test('v4 account migration preserves existing references and remembered sessions',async t=>{
  const {store,restart,request,account}=await setupLogin(t)
  const remembered=await request('/login','',{...account,remember:'on'})
  const {db}=store
  db.exec(`
    UPDATE content SET updated_by=1 WHERE id=1;
    INSERT INTO images(id,mime,bytes,uploaded_by) VALUES ('demo','image/png',X'01',1);
    PRAGMA foreign_keys=OFF;
    CREATE TABLE old_users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL COLLATE NOCASE,
      password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','editor')),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))) STRICT;
    INSERT INTO old_users SELECT * FROM users;
    DROP TABLE users;
    ALTER TABLE old_users RENAME TO users;
    PRAGMA user_version=4;
  `)
  const next=await restart()
  assert.equal(next.db.prepare('PRAGMA user_version').get().user_version,6)
  assert.equal(next.db.prepare('PRAGMA foreign_keys').get().foreign_keys,1)
  assert.deepEqual(next.db.prepare('PRAGMA foreign_key_check').all(),[])
  assert.ok((await request('',remembered.cookie)).csrf)
  assert.equal((await request('/account/register','',{...account,email:'new@example.test',confirmPassword:account.password})).status,303)
})

test('old default portraits migrate without replacing custom images',t=>{
  const dir=mkdtempSync(join(tmpdir(),'hcid-portraits-'))
  let store=openDatabase(dir)
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})})
  store.db.exec('PRAGMA user_version=5')
  const images=['images/people/people_temp.jpg','/images/people/people_temp.jpg','images/people/people_temp_m.jpg','media/photo']
  const ids=images.map(image=>store.db.prepare("INSERT INTO content(kind,fields,position) VALUES ('people',?,1)").run(JSON.stringify({image})).lastInsertRowid)
  store.close()
  store=openDatabase(dir)
  const result=ids.map(id=>JSON.parse(store.db.prepare('SELECT fields FROM content WHERE id=?').get(id).fields).image)
  assert.deepEqual(result,[undefined,undefined,images[2],images[3]])
})
