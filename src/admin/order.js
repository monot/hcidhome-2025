// Use the same boundaries as the public renderer. Never move an item into a
// different year, membership group or research area by changing its rank.
const groupFields = {
  publications: 'year', research: 'area'
}

export function memberKey(f) {
  return (f.graduate ? 'alumni:' : 'current:') + f.group
}

export function grouped(kind, rows) {
  if (kind==='people') return [...Map.groupBy(rows,r=>memberKey(r.f))]
  const key = groupFields[kind]
  const groups = [...Map.groupBy(rows, row => key ? row.f[key] : '')]
  if (kind === 'publications') groups.sort(([a],[b]) => b.localeCompare(a))
  return groups
}

export function orderedRows(db, kind, archived = false) {
  return db.prepare('SELECT id,fields,position,version,visible,group_id FROM content_placements WHERE kind=? AND archived=? ORDER BY position,id')
    .all(kind, +archived).map(row => ({...row, f: JSON.parse(row.fields)}))
}

export function reorder(store, kind, user, form) {
  const before = form.getAll('before')
  const ids = form.getAll('id').map(Number)
  if (ids.length < 2 || ids.length !== before.length || new Set(ids).size !== ids.length) return null

  return store.transaction(() => {
    let rows = orderedRows(store.db, kind)
    if (kind==='people') {
      const membership=form.get('membership')
      rows=rows.filter(r=>r.f.graduate+':'+r.group_id===membership)
    }
    const group = grouped(kind, rows).find(([,items]) => items.some(item => item.id === ids[0]))?.[1]
    if (!group || group.length !== ids.length) return null
    const byId = new Map(group.map(row => [row.id, row]))
    if (!group.every((row,i) => before[i] === row.id + ':' + row.version && byId.has(ids[i]))) return null

    if (kind==='people') {
      const move=store.db.prepare('UPDATE member_assignments SET position=? WHERE member_id=? AND group_id=? AND graduate=?')
      const bump=store.db.prepare('UPDATE content SET version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
      return ids.map((id,i)=>{
        const row=byId.get(id)
        move.run((i+1)*10,id,row.group_id,row.f.graduate)
        bump.run(user.id,id)
        return id+':'+(row.version+1)
      })
    }

    // Older records can share a numeric position. Normalize ties while keeping
    // every other group's existing slots and relative order intact.
    if (rows.some((r,i) => i && r.position === rows[i-1].position)) {
      const normalize = store.db.prepare('UPDATE content SET position=? WHERE id=?')
      rows.forEach((row,i) => {
        row.position = (i + 1) * 10
        normalize.run(row.position, row.id)
      })
    }
    const update = store.db.prepare(`UPDATE content SET position=?, version=version+1,
      updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`)
    return ids.map((id,i) => {
      const row = byId.get(id)
      if (row.position !== group[i].position) {
        update.run(group[i].position, user.id, id)
        row.version++
      }
      return id + ':' + row.version
    })
  })
}
