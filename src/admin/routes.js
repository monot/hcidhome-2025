import { formatBibtex } from './bibtex.js'
import { memberKinds, saveMemberships, changeGroup, orderGroups } from './groups.js'
import { reorder } from './order.js'
import { readFileSync } from 'node:fs'
import { authentication, createUser, roles } from './auth.js'
import { sections, check, text, fieldsFrom, FormError } from './model.js'
import { screen, login, dashboard, accountLogin, accountHome, passwordForm, listing, edit, accounts, groupEditor } from './views.js'

const bibtexForm = readFileSync(new URL('./bibtex-form.js',import.meta.url))
const sorting = readFileSync(new URL('./sort.js', import.meta.url))
const css = readFileSync(new URL('./style.css',import.meta.url))
async function readForm(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= 11*1024*1024,'전송 가능한 크기를 초과했습니다.')
    chunks.push(chunk)
  }
  try {
    return await new Response(Buffer.concat(chunks),{headers:{'content-type':req.headers['content-type']}}).formData()
  } catch {
    throw new FormError('잘못된 입력 형식입니다.')
  }
}

async function save(store,kind,row,user,form) {
  const { db } = store
  const version = Number(text(form,'version'))
  const archive = form.has('archive')
  const {fields,uploads} = archive ? {uploads:[]} : await fieldsFrom(form,kind,db,row && JSON.parse(row.fields))
  store.transaction(()=>{
    for(const file of uploads) db.prepare('INSERT INTO images(id,mime,bytes,uploaded_by) VALUES (?,?,?,?)').run(file.id,file.mime,file.bytes,user.id)
    if(kind==='settings'){
      check(!archive)
      const {address,...layout}=fields
      const update=db.prepare('INSERT OR REPLACE INTO site_settings VALUES (?,?)')
      update.run('address',address)
      update.run('layout',JSON.stringify(layout))
      return
    }
    const position = row ? row.position : db.prepare('SELECT coalesce(max(position),0)+10 AS next FROM content WHERE kind=?').get(kind).next
    const visible=Number(form.has('visible') && !row?.archived)
    let result
    if(archive){
      check(row && kind!=='areas')
      result=db.prepare('UPDATE content SET archived=?,visible=0,updated_by=?,updated_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=? AND version=?').run(Number(text(form,'archive')==='1'),user.id,row.id,version)
    } else if(row) {
      result=db.prepare('UPDATE content SET fields=?,position=?,visible=?,updated_by=?,updated_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=? AND version=?').run(JSON.stringify(fields),position,visible,user.id,row.id,version)
    } else {
      result=db.prepare('INSERT INTO content(kind,fields,position,visible,updated_by) VALUES (?,?,?,?,?)').run(kind,JSON.stringify(fields),position,visible,user.id)
    }
    check(result.changes===1,'다른 창에서 수정했습니다. 최신 내용을 확인해 주세요.')
    if (!archive && kind==='people') saveMemberships(db,row?.id ?? result.lastInsertRowid,form)
  })
}

export function adminHandler(store) {
  const auth=authentication(store)
  const db=store.db
  return async function admin(req,res,send,path) {
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'")
    const html=(body,status=200)=>send(status,body,'text/html; charset=utf-8')
    function redirect(url) {
      res.setHeader('Location',url)
      send(303,'')
    }
    if (path==='/admin/style.css') return send(200,css,'text/css')
    if (path==='/admin/bibtex-form.js') return send(200,bibtexForm,'text/javascript; charset=utf-8')
    if (path==='/admin/sort.js') return send(200,sorting,'text/javascript; charset=utf-8')
    const post=req.method==='POST'
    if (!['GET','HEAD','POST'].includes(req.method)) return send(405,'Method not allowed')
    const secure=Boolean(req.socket.encrypted || req.headers['x-forwarded-proto']==='https')
    if(post && req.headers.origin!==(secure?'https://':'http://')+req.headers.host) return send(403,'Origin mismatch')
    const query=new URLSearchParams(req.url.split('?')[1])
    const user=auth.current(req)
    const personal=path==='/account' || path.startsWith('/account/')
    const base=personal?'/account':'/admin'
    const register=path==='/account/register'
    if(!personal && user && !['admin','editor'].includes(user.role)) return send(403,'Staff only')
    try {
      if(!user){
        const first=store.needsSetup()
        if(personal && first) return html(accountLogin(false,false,'첫 관리자 설정 후 이용할 수 있습니다.'),403)
        if(!post) return html(personal?accountLogin(register,query.has('changed')):login(first,path==='/admin/login' && query.has('changed')))
        if(!register && path!==base+(first?'/setup':'/login')) return send(403,'Login required')
        auth.throttle(req)
        const form=await readForm(req)
        if(first) await createUser(store,form,{first:true})
        if(register) {
          check(form.get('password')===form.get('confirmPassword'),'비밀번호가 일치하지 않습니다.')
          await createUser(store,form)
        }
        res.setHeader('Set-Cookie',await auth.login(form,secure,base))
        return redirect(base)
      }
      if (!post && path.startsWith('/admin/media/')) {
        const image = db.prepare('SELECT mime,bytes FROM images WHERE id=?').get(path.slice('/admin/media/'.length))
        return image ? send(200,image.bytes,image.mime) : send(404,'Not found')
      }
      const form=post?await readForm(req):null
      if(post && (text(form,'csrf')!==user.csrf || !auth.current(req))) return send(403,'Invalid request')
      if (path==='/admin/publications/bibtex' && post) {
        try {
          return send(200,JSON.stringify(formatBibtex(text(form,'bibtex'))),'application/json')
        } catch (error) {
          if (!(error instanceof FormError)) throw error
          return send(400,JSON.stringify({error:error.message}),'application/json')
        }
      }
      if(path===base+'/password'){
        if(!post) return html(passwordForm(user,base))
        auth.throttle(req)
        res.setHeader('Set-Cookie',await auth.changePassword(req,user,form,secure,base))
        return redirect(base+'/login?changed=1')
      }
      if(path===base+'/logout' && post){
        res.setHeader('Set-Cookie',auth.logout(user,secure,base))
        return redirect(base)
      }
      if(personal) return post?send(405,'Method not allowed'):html(accountHome(user))
      if(['/admin','/admin/','/admin/dashboard','/admin/login','/admin/setup'].includes(path)) return html(dashboard(db,user))
      if(['/admin/settings','/admin/accounts'].includes(path) && user.role!=='admin') return send(403,'Admin only')
      if(path==='/admin/accounts'){
        if(!post) return html(accounts(db,user,query.has('saved')))
        if(form.has('toggle')){
          const id=Number(text(form,'toggle'))
          check(id!==user.id)
          db.prepare('UPDATE users SET enabled=1-enabled WHERE id=?').run(id)
          auth.revoke(id)
        } else if(form.has('changeRole')){
          const id=Number(text(form,'changeRole'))
          const role=text(form,'role')
          check(Number.isSafeInteger(id) && id!==user.id && Object.hasOwn(roles,role))
          store.transaction(()=>{
            const result=db.prepare('UPDATE users SET role=? WHERE id=? AND role=? AND role<>?')
              .run(role,id,text(form,'previousRole'),role)
            check(result.changes===1,'계정의 현재 권한을 확인해 주세요.')
            auth.revoke(id)
          })
        } else await createUser(store,form,{adminId:user.id})
        return redirect(path+'?saved=1')
      }
      if (!post && ['/admin/profiles','/admin/alumni'].includes(path)) {
        return redirect('/admin/people?status='+(path==='/admin/profiles'?'featured':'alumni'))
      }
      const toggle=path.match(/^\/admin\/people\/(\d+)\/visibility$/)
      if (toggle && post) {
        const visible=text(form,'visible')
        check(visible==='1' || visible==='0')
        const saved=db.prepare(`UPDATE content SET visible=?,updated_by=?,updated_at=CURRENT_TIMESTAMP,version=version+1
          WHERE kind='people' AND id=? AND version=? AND archived=0 RETURNING id,version`)
          .get(Number(visible),user.id,toggle[1],Number(text(form,'version')))
        return saved ? send(200,JSON.stringify(saved),'application/json') : send(409,'List changed')
      }
      const groupPath = path.match(/^\/admin\/([a-z]+)\/groups(\/order)?$/)
      if (groupPath && memberKinds.has(groupPath[1])) {
        const kind = groupPath[1]
        if (groupPath[2]) {
          if (!post) return send(405,'Method not allowed')
          const versions = orderGroups(store,kind,form)
          return versions ? send(200,JSON.stringify(versions),'application/json') : send(409,'List changed')
        }
        if (!post) return html(groupEditor(db,user,kind,query.has('saved')))
        changeGroup(store,kind,form,user)
        return redirect(path+'?saved=1')
      }
      const orderPath = path.match(/^\/admin\/([a-z]+)\/order$/)
      if (orderPath && Object.hasOwn(sections, orderPath[1])) {
        if (!post) return send(405,'Method not allowed')
        const versions = reorder(store, orderPath[1], user, form)
        if (!versions) return send(409,'List changed')
        return send(200, JSON.stringify(versions), 'application/json')
      }
      const parts=path.match(/^\/admin\/([a-z]+)(?:\/(new|[0-9]+))?$/)
      if(!parts) return send(404,'Not found')
      const [,kind,id]=parts
      const settings=kind==='settings'
      if(settings?id:!Object.hasOwn(sections,kind)) return send(404,'Not found')
      if(!settings&&!id) return html(listing(db,user,kind,query))
      const row=id && id!=='new'?db.prepare('SELECT * FROM content WHERE id=? AND kind=?').get(id,kind):null
      if(id && id!=='new'&&!row) return send(404,'Not found')
      if(!post) return html(edit(store,user,kind,row,query))
      await save(store,kind,row,user,form)
      return redirect('/admin/'+kind+'?saved=1')
    } catch(error) {
      if(!(error instanceof FormError)) throw error
      if(user && path===base+'/password') return html(passwordForm(user,base,error.message),400)
      if(personal) return html(user?accountHome(user):accountLogin(register,false,error.message),400)
      html(screen(user,'입력을 확인해 주세요',`<p>${error.message}</p><p>브라우저의 뒤로 가기로 돌아가 수정해 주세요.</p><a href="/admin">관리 페이지</a>`),400)
    }
  }
}
