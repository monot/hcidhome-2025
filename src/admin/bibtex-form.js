const source = document.querySelector('#bibtex')
const form = source.form
const fill = document.querySelector('#bibtex-fill')
const undo = document.querySelector('#bibtex-undo')
const status = document.querySelector('#bibtex-status')
const keys = ['year','citation','url']
let previous

function apply(values) {
  for (const key of keys) form.elements[key].value = values[key]
}

undo.addEventListener('click', () => {
  apply(previous)
  undo.hidden = true
  status.textContent = '자동 채우기 전의 내용을 복원했습니다.'
})

fill.addEventListener('click', async () => {
  const body = new URLSearchParams({csrf:form.elements.csrf.value,bibtex:source.value})
  fill.disabled = true
  undo.disabled = true
  const save = form.querySelector('button[type="submit"],button:not([type])')
  save.disabled = true
  source.readOnly = true
  for (const key of keys) form.elements[key].readOnly = true
  status.textContent = '서지 정보를 변환하고 있습니다.'
  try {
    const res = await fetch('/admin/publications/bibtex',{method:'POST',body})
    if (res.status === 403) {
      status.textContent = '로그인 세션을 확인해 주세요.'
      return
    }
    const result = await res.json()
    if (!res.ok) {
      status.textContent = result.error
      return
    }
    previous = Object.fromEntries(keys.map(key=>[key,form.elements[key].value]))
    apply(result)
    undo.hidden = false
    status.textContent = (result.url ? '' : '링크를 찾지 못했습니다. ') + '아래 내용을 확인한 뒤 저장하세요.'
  } catch {
    status.textContent = '변환하지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.'
  } finally {
    fill.disabled = undo.disabled = save.disabled = source.readOnly = false
    for (const key of keys) form.elements[key].readOnly = false
  }
})
