import { legacyPortrait } from '../content.js'
import { assets } from '../assets.js'
import { randomUUID } from 'node:crypto'

export const sections = {
  people: ['전체 구성원','name memberships role bio email url image profileRole profileBio'],
  publications: ['논문','year citation url'],
  areas: ['연구 분야','title slug description'],
  research: ['주요 연구','area title authors description award url'],
  videos: ['연구 영상','venue authors url image'],
  topics: ['홈 · 연구 소개','title description icon'],
  recent: ['홈 · 최근 논문','venue title']
}
export const labels = {
  profileRole:'People 졸업생 소개용 소속·직위 (비우면 소개 및 소속 사용)',
  profileBio:'People 졸업생 소개용 학위·연도 (비우면 직위 또는 전공 사용)',
  name:'이름', role:'직위 또는 전공', bio:'소개 및 소속', email:'이메일', url:'링크 (https:// 또는 DOI)',
  image:'사진 또는 썸네일', title:'제목', year:'발행 연도', citation:'서지 정보 (저자, 제목, 학술지 등)',
  slug:'영문 식별자', description:'설명', area:'연구 분야', authors:'저자 및 출처', award:'수상 내역',
  venue:'학회 및 연도', icon:'Bootstrap 아이콘 이름 (예: bi-robot)', address:'푸터 주소', logo:'헤더 로고', hero:'홈 배경 사진',
  index:'Home 메뉴', people:'People 메뉴', research:'Research 메뉴', publications:'Publications 메뉴'
}
export const layoutKeys = ['address','logo','hero','index','people','research','publications']
export const longFields = ['bio','profileBio','description','citation','address']
export const imageFields = ['image','logo','hero']
export const required = ['name','title','year','citation','area','slug','venue','icon','address']
export class FormError extends Error {}
export function check(condition,message='입력값을 확인해 주세요.') {
  if (!condition) throw new FormError(message)
}
export function text(form,key) {
  const value = form.get(key) ?? ''
  check(typeof value === 'string')
  return value.replaceAll('\r\n','\n').trim()
}
export function validEmail(value) {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value) && value.length<=254
}
export const imagePaths = [...assets].filter(([,a])=>a.type.startsWith('image/')).map(([path])=>path.slice(1))

export async function fieldsFrom(form,kind,db,previous) {
  const fields = {}
  const uploads = []
  for (const key of kind==='settings' ? layoutKeys : sections[kind][1].split(' ')) {
    if (key==='memberships') continue
    let value = text(form,key)
    if (kind==='people' && key==='image' && [legacyPortrait,'/'+legacyPortrait].includes(value)) value=''
    if (imageFields.includes(key)) {
      const file = form.get(key+'File')
      if (file?.size) {
        check(file.size<=5*1024*1024,'이미지는 5MB 이하로 올려 주세요.')
        const bytes = Buffer.from(await file.arrayBuffer())
        const mime = bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a' ? 'image/png'
          : bytes.subarray(0,3).toString('hex')==='ffd8ff' ? 'image/jpeg' : null
        check(mime,'PNG나 JPEG 이미지를 선택해 주세요.')
        const id = randomUUID()
        uploads.push({id,mime,bytes})
        value = 'media/'+id
      } else if (value) {
        check(imagePaths.includes(value) || (value.startsWith('media/') && db.prepare('SELECT 1 FROM images WHERE id=?').get(value.slice(6))),'이미지 경로를 확인해 주세요.')
      }
    }
    if (required.includes(key) || (kind==='videos' && ['url','image'].includes(key))) check(value,labels[key]+' 항목이 필요합니다.')
    check(value.length <= (longFields.includes(key)?16000:1000),'입력 내용이 너무 깁니다.')
    if (key==='email' && value) check(validEmail(value),'이메일 주소를 확인해 주세요.')
    if (key==='url' && value) {
      if (/^10\.\d{4,9}\//.test(value)) value = 'https://doi.org/'+value
      check(URL.canParse(value) && /^https?:\/\//i.test(value),'링크 주소를 확인해 주세요.')
    }
    if (key==='year') check(/^\d{4}$/.test(value),'연도는 네 자리 숫자로 입력해 주세요.')
    if (key==='icon') check(/^bi-[a-z0-9-]+$/.test(value))
    if (key==='slug') {
      check(/^[a-z][a-z0-9-]*$/.test(value),'영문 소문자로 시작하는 식별자를 입력해 주세요.')
      check(!previous || previous.slug===value,'연구 분야 식별자는 변경할 수 없습니다.')
      if (!previous) check(!db.prepare("SELECT 1 FROM content WHERE kind='areas' AND json_extract(fields,'$.slug')=?").get(value),'이미 사용 중인 식별자입니다.')
    }
    if (key==='area') check(db.prepare("SELECT 1 FROM content WHERE kind='areas' AND json_extract(fields,'$.slug')=?").get(value))
    fields[key]=value
  }
  return {fields,uploads}
}
