const message = document.querySelector('#order-message')
const csrf = document.querySelector('input[name="csrf"]').value
let timer
let drag
let pending = false

function notify(text, error = false) {
  clearTimeout(timer)
  message.textContent = text
  message.classList.toggle('error', error)
  if (error) {
    const reload = document.createElement('a')
    reload.href = location.href
    reload.textContent = '새로고침'
    message.append(' ', reload)
  } else {
    timer = setTimeout(() => { message.textContent = '' }, 2200)
  }
}

async function save(group, before) {
  const after = [...group.children]
  if (before.every((row,i) => row === after[i])) return
  pending = true
  group.setAttribute('aria-busy', 'true')
  const form = new URLSearchParams({csrf})
  if (group.dataset.membership) form.set('membership',group.dataset.membership)
  for (const row of before) form.append('before', row.dataset.key)
  for (const row of after) form.append('id', row.dataset.key.split(':')[0])
  notify('저장 중…')
  try {
    const response = await fetch(location.pathname + '/order', {method:'POST', body:form})
    if (!response.ok) throw response.status
    const versions = await response.json()
    after.forEach((row,i) => {
      if (group.dataset.membership) syncMember(row.dataset.key,versions[i])
      else row.dataset.key = versions[i]
      const version = row.querySelector('input[name="version"]')
      if (version) version.value = versions[i].split(':')[1]
    })
    notify('표시 순서를 저장했습니다.')
  } catch (status) {
    group.replaceChildren(...before)
    notify(status === 409 ? '목록이 변경되었습니다. 최신 목록을 확인해 주세요.' :
      status === 403 ? '다시 로그인해 주세요.' : '저장 결과를 확인하지 못했습니다.', true)
  } finally {
    group.removeAttribute('aria-busy')
    pending = false
  }
}

function move() {
  const { group, row, y, offset } = drag
  const bounds = group.getBoundingClientRect()
  const top = Math.max(bounds.top, Math.min(y - offset, bounds.bottom - row.offsetHeight))
  // A drop on the middle of a handle should work in either direction.
  const center = y + (y < drag.startY ? -4 : 4)
  const next = [...group.children].find(other => {
    if (other === row) return false
    const box = other.getBoundingClientRect()
    return center < box.top + box.height / 2
  }) || null
  if (next !== row.nextElementSibling) group.insertBefore(row, next)
  row.style.transform = ''
  row.style.transform = 'translateY(' + (top - row.getBoundingClientRect().top) + 'px)'
}

function scrollAtEdge() {
  const box = drag.group.getBoundingClientRect()
  const y = drag.y
  if ((y < 64 && box.top < 0) || (y > innerHeight - 64 && box.bottom > innerHeight)) {
    window.scrollBy(0, y < 64 ? -12 : 12)
    move()
  }
  drag.frame = requestAnimationFrame(scrollAtEdge)
}

function finish(cancel) {
  const { group, row, before, frame, pointer } = drag
  drag = null
  cancelAnimationFrame(frame)
  if (group.hasPointerCapture(pointer)) group.releasePointerCapture(pointer)
  row.style.transform = ''
  row.classList.remove('dragging')
  group.classList.remove('moving')
  if (cancel) group.replaceChildren(...before)
  else save(group, before)
}

for (const group of document.querySelectorAll('.sortable')) {
  group.addEventListener('pointerdown', event => {
    const grip = event.target.closest('.grip')
    if (!grip || pending || drag || event.button !== 0 || !event.isPrimary) return
    const row = grip.closest('.row')
    group.setPointerCapture(event.pointerId)
    drag = {group, row, before:[...group.children], pointer:event.pointerId,
      startY:event.clientY, y:event.clientY, offset:event.clientY - row.getBoundingClientRect().top}
    group.classList.add('moving')
    row.classList.add('dragging')
    scrollAtEdge()
  })
  group.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return
    drag.y = event.clientY
    move()
  })
  group.addEventListener('pointerup', event => {
    if (drag?.pointer !== event.pointerId) return
    drag.y = event.clientY
    move()
    const box = group.getBoundingClientRect()
    finish(event.clientY < box.top || event.clientY > box.bottom ||
      event.clientX < box.left || event.clientX > box.right)
  })
  group.addEventListener('lostpointercapture', event => {
    if (drag?.pointer === event.pointerId) finish(true)
  })
  group.addEventListener('keydown', event => {
    if (!event.target.matches('.grip') || !['ArrowUp','ArrowDown'].includes(event.key)) return
    event.preventDefault()
    if (pending || drag) return
    const before = [...group.children]
    const row = event.target.closest('.row')
    const up = event.key === 'ArrowUp'
    const other = up ? row.previousElementSibling : row.nextElementSibling
    if (!other) return
    if (up) other.before(row)
    else other.after(row)
    event.target.focus({preventScroll:true})
    row.scrollIntoView({block:'nearest'})
    save(group, before)
  })
}
document.addEventListener('keydown', event => {
  if (drag && event.key === 'Escape') finish(true)
})
window.addEventListener('blur', () => { if (drag) finish(true) })

function syncMember(oldKey,newKey,checked) {
  for (const row of document.querySelectorAll('.members .row[data-key]')) {
    if (row.dataset.key!==oldKey) continue
    row.dataset.key=newKey
    if (checked!==undefined) row.querySelector('[data-visible]').checked=checked
  }
}

for (const box of document.querySelectorAll('[data-visible]')) {
  box.addEventListener('change', async () => {
    if (pending || drag) {
      box.checked = !box.checked
      return
    }
    const row = box.closest('.row')
    const [id, version] = row.dataset.key.split(':')
    const body = new URLSearchParams({csrf,version,visible:box.checked?'1':'0'})
    pending = true
    box.disabled = true
    try {
      const response = await fetch('/admin/people/'+id+'/visibility',{method:'POST',body})
      if (!response.ok) throw response.status
      const saved = await response.json()
      syncMember(row.dataset.key,id+':'+saved.version,box.checked)
      if (!box.checked && new URLSearchParams(location.search).get('status')==='featured') location.reload()
      notify('People 공개 설정을 저장했습니다.')
    } catch {
      box.checked = !box.checked
      notify('저장을 확인하지 못했습니다. 새로고침 후 다시 시도해 주세요.',true)
    } finally {
      pending = false
      box.disabled = false
    }
  })
}
