import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { readFileSync, rmSync } from 'node:fs'
import { check, text, validEmail } from './model.js'

const derive = promisify(scrypt)
const token = () => randomBytes(32).toString('hex')
const key = (password,salt) => derive(password,salt,64,{ N: 32768, r:8, p:3, maxmem:64*1024*1024 })

function validatePassword(password) {
  check(typeof password==='string' && password.length>=12 && password.length<=256,'비밀번호는 12~256자로 입력해 주세요.')
}

async function hashPassword(password) {
  const salt=token()
  return salt+':'+(await key(password,salt)).toString('hex')
}

async function matches(password,user) {
  const [salt,hash]=user?.password_hash.split(':') || [token(), '00'.repeat(64)]
  check(typeof password==='string' && password.length<=256)
  return timingSafeEqual(await key(password,salt),Buffer.from(hash,'hex')) && Boolean(user)
}

export const roles = {user:'사용자',editor:'편집자',admin:'관리자'}

export async function createUser(store,form,{first=false,adminId}={}) {
  const role=first?'admin':adminId?(text(form,'role')||'user'):'user'
  check(Object.hasOwn(roles,role))
  const email=text(form,'email').toLowerCase()
  const password=form.get('password')
  check(validEmail(email),'이메일 주소를 확인해 주세요.')
  validatePassword(password)
  if (first) check(store.needsSetup() && text(form,'code')===readFileSync(store.setupFile,'utf8').trim(),'초기 설정 코드를 확인해 주세요.')
  const hash=await hashPassword(password)
  store.transaction(()=>{
    if(first) check(store.needsSetup())
    else check(!store.needsSetup())
    if(adminId) check(store.db.prepare("SELECT 1 FROM users WHERE id=? AND enabled=1 AND role='admin'").get(adminId))
    check(!store.db.prepare('SELECT 1 FROM users WHERE email=?').get(email),'이미 등록한 이메일입니다.')
    store.db.prepare('INSERT INTO users(email,password_hash,role) VALUES (?,?,?)').run(email,hash,role)
  })
  if (first) rmSync(store.setupFile,{force:true})
}

export function authentication(store) {
  const sessions=new Map()
  const attempts=new Map()
  const digest = id => createHash('sha256').update(id).digest('hex')
  const cookie=(id,secure,path,lifetime=0)=>`hcid_session=${id}; HttpOnly; SameSite=Strict; Path=${path}; Max-Age=${lifetime}${secure?'; Secure':''}`
  function current(req) {
    const id=req.headers.cookie?.match(/(?:^|; *)hcid_session=([a-f0-9]{64})(?:;|$)/)?.[1]
    if (!id) return null
    const session=sessions.get(id) ?? store.db.prepare(
      'SELECT user_id AS user, csrf, expires_at AS expires FROM remembered_sessions WHERE token_hash=?'
    ).get(digest(id))
    if (!session || session.expires<=Date.now()) return null
    const user=store.db.prepare('SELECT id,email,role FROM users WHERE id=? AND enabled=1').get(session.user)
    return user && {...user,csrf:session.csrf,session:id}
  }
  return {
    current,
    throttle(req){
      const now=Date.now()
      for(const [key,entry] of attempts) if(entry.until<=now) attempts.delete(key)
      const ip=req.socket.remoteAddress || 'local'
      const entry=attempts.get(ip) || {until:now+60000,count:0}
      attempts.set(ip,entry)
      check(++entry.count<=10,'시도가 너무 많습니다. 1분 후 다시 시도해 주세요.')
    },
    async login(form,secure,path){
      const user=store.db.prepare('SELECT * FROM users WHERE email=? AND enabled=1').get(text(form,'email'))
      const valid=await matches(form.get('password'),user)
      // A password change may have completed while scrypt was running.
      check(valid && store.db.prepare('SELECT 1 FROM users WHERE id=? AND enabled=1 AND password_hash=? AND role=?')
        .get(user.id,user.password_hash,user.role),'이메일 또는 비밀번호를 확인해 주세요.')
      check(path!=='/admin' || user.role==='editor' || user.role==='admin','사용자 계정은 홈페이지의 My Account에서 로그인해 주세요.')
      for(const [id,s] of sessions) if(s.expires<=Date.now()) sessions.delete(id)
      const id=token()
      const remember=form.get('remember')==='on'
      const lifetime=remember ? 30*24*3600 : 8*3600
      const expires=Date.now()+lifetime*1000
      const csrf=token()
      store.db.prepare('DELETE FROM remembered_sessions WHERE expires_at<=?').run(Date.now())
      if (remember) {
        store.db.prepare('INSERT INTO remembered_sessions(token_hash,user_id,csrf,expires_at) VALUES (?,?,?,?)')
          .run(digest(id),user.id,csrf,expires)
      } else {
        sessions.set(id,{user:user.id,csrf,expires})
      }
      return cookie(id,secure,path,lifetime)
    },
    async changePassword(req,user,form,secure,path){
      const currentPassword=form.get('currentPassword')
      const password=form.get('newPassword')
      validatePassword(password)
      check(password===form.get('confirmPassword'),'새 비밀번호와 확인 입력이 일치하지 않습니다.')
      check(password!==currentPassword,'현재 비밀번호와 다른 비밀번호를 입력해 주세요.')
      const account=store.db.prepare('SELECT password_hash FROM users WHERE id=? AND enabled=1').get(user.id)
      check(await matches(currentPassword,account),'현재 비밀번호가 올바르지 않습니다.')
      const hash=await hashPassword(password)
      store.transaction(()=>{
        check(current(req)?.id===user.id,'다시 로그인해 주세요.')
        const result=store.db.prepare('UPDATE users SET password_hash=? WHERE id=? AND enabled=1 AND password_hash=?')
          .run(hash,user.id,account.password_hash)
        check(result.changes===1,'다시 로그인해 주세요.')
        this.revoke(user.id)
      })
      return cookie('',secure,path)
    },
    logout(user,secure,path){
      sessions.delete(user.session)
      store.db.prepare('DELETE FROM remembered_sessions WHERE token_hash=?').run(digest(user.session))
      return cookie('',secure,path)
    },
    revoke(userId){
      store.db.prepare('DELETE FROM remembered_sessions WHERE user_id=?').run(userId)
      for(const [id,s] of sessions) if(s.user===userId) sessions.delete(id)
    }
  }
}
