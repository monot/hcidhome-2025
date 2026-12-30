import { check, text } from './model.js'

export const memberKinds = new Set(['people'])

export function memberGroups(db, kind) {
  return db.prepare(`
    SELECT g.*,count(DISTINCT c.id) AS total, count(DISTINCT c.id) FILTER (WHERE c.archived=0) AS active
    FROM member_groups g LEFT JOIN member_assignments a ON a.group_id=g.id
    LEFT JOIN content c ON c.id=a.member_id
    WHERE g.kind=? GROUP BY g.id ORDER BY g.position,g.id
  `).all(kind)
}

export function changeGroup(store,kind,form,user) {
  store.transaction(()=>{
    const {db}=store
    const groups=memberGroups(db,kind)
    const action=text(form,'action')
    const group=groups.find(g=>g.id===Number(text(form,'id')))
    if (action!=='add') {
      check(group && group.version===Number(text(form,'version')),'목록이 변경되었습니다. 새로고침 후 다시 시도해 주세요.')
    }
    if (action==='remove') {
      check(!group.total,'보관함을 포함해 소속된 사람이 없는 그룹만 삭제할 수 있습니다.')
      db.prepare('DELETE FROM member_groups WHERE id=?').run(group.id)
      return
    }
    check(action==='add'||action==='rename')
    const name=text(form,'name').normalize('NFC')
    check(name && name.length<=80 && !/[\r\n]/.test(name),'그룹명은 1~80자로 입력해 주세요.')
    check(!groups.some(g=>(action==='add'||g.id!==group.id) && g.name.toLowerCase()===name.toLowerCase()),'같은 이름의 그룹이 있습니다.')
    if (action==='add') {
      db.prepare('INSERT INTO member_groups(kind,name,position) VALUES (?,?,?)')
        .run(kind,name,(groups.at(-1)?.position??0)+10)
    } else if(name!==group.name) {
      db.prepare('UPDATE member_groups SET name=?,version=version+1 WHERE id=?').run(name,group.id)
      db.prepare(`UPDATE content SET version=version+1,
        updated_at=CURRENT_TIMESTAMP,updated_by=? WHERE id IN (SELECT member_id FROM member_assignments WHERE group_id=?)`)
        .run(user.id,group.id)
    }
  })
}

export function orderGroups(store,kind,form) {
  return store.transaction(()=>{
    const groups=memberGroups(store.db,kind)
    const before=form.getAll('before')
    const ids=form.getAll('id').map(Number)
    if (before.length!==groups.length || ids.length!==groups.length || new Set(ids).size!==ids.length ||
        !groups.every((g,i)=>before[i]===g.id+':'+g.version && ids.includes(g.id))) return null
    const move=store.db.prepare('UPDATE member_groups SET position=?,version=version+1 WHERE id=?')
    ids.forEach((id,i)=>move.run((i+1)*10,id))
    return memberGroups(store.db,kind).map(g=>g.id+':'+g.version)
  })
}

export function saveMemberships(db,id,form) {
  const groups=memberGroups(db,'people')
  const choices=new Set(form.getAll('membership'))
  const selected=groups.flatMap(g=>[0,1].map(graduate=>({group:g.id,graduate,key:graduate+':'+g.id})))
    .filter(a=>choices.has(a.key))
  check(selected.length && selected.length===choices.size,'현 구성원 또는 졸업생 그룹을 하나 이상 선택해 주세요.')
  const existing=db.prepare('SELECT * FROM member_assignments WHERE member_id=?').all(id)
  for (const row of existing) {
    if (!choices.has(row.graduate+':'+row.group_id))
      db.prepare('DELETE FROM member_assignments WHERE member_id=? AND group_id=? AND graduate=?')
        .run(id,row.group_id,row.graduate)
  }
  const add=db.prepare(`INSERT INTO member_assignments(member_id,group_id,graduate,position)
    SELECT ?,?,?,coalesce(max(position),0)+10 FROM member_assignments WHERE group_id=? AND graduate=?
    ON CONFLICT(member_id,group_id,graduate) DO NOTHING`)
  for (const {group,graduate} of selected) add.run(id,group,graduate,group,graduate)
}
