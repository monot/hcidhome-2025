// Only link the six known seed pairs. A name alone cannot identify a person.
const pairs = new Map([[32,38],[33,41],[34,39],[35,40],[36,42],[37,43]])
function groupName(name) {
  if (name === 'Ph.D. Students') return 'Ph.D.'
  if (name === 'Masters Students' || name === "Master's degree") return 'Masters'
  return name
}

export function migrateMembers(db) {
  const rows = db.prepare("SELECT * FROM content WHERE kind IN ('people','profiles','alumni')").all()
  for (const row of rows) row.f = JSON.parse(row.fields)
  const alumni = rows.filter(r=>r.kind==='alumni')
  const remove = db.prepare('DELETE FROM content WHERE id=?')
  const update = db.prepare("UPDATE content SET kind='people',fields=?,version=version+1 WHERE id=?")
  for (const p of rows.filter(r=>r.kind==='profiles')) {
    const target = pairs.has(p.seed_id) && alumni.find(r=>r.seed_id===pairs.get(p.seed_id))
    if (target && target.f.name===p.f.name && !target.archived && !p.archived &&
        target.visible===p.visible && groupName(target.f.group)===groupName(p.f.group) &&
        (!target.f.image || target.f.image===p.f.image)) {
      Object.assign(target.f,{profileRole:p.f.role,profileBio:p.f.bio,image:p.f.image,showPeople:'1'})
      remove.run(p.id)
    } else {
      // A standalone introduction must not make contact details public on Alumni.
      Object.assign(p.f,{peopleOnly:'1',showPeople:'1',profileRole:p.f.role,profileBio:p.f.bio,role:'',bio:''})
    }
  }
  for (const row of rows) {
    if (row.kind==='profiles' && !row.f.peopleOnly) continue
    row.f.group=groupName(row.f.group)
    if (row.kind!=='people') row.f.graduate='1'
    update.run(JSON.stringify(row.f),row.id)
  }

  const groups=db.prepare(`SELECT * FROM member_groups ORDER BY
    CASE WHEN kind='people' AND professor=1 THEN 0
         WHEN kind='alumni' THEN 1 WHEN kind='people' THEN 2 ELSE 3 END,position,id`).all()
  const names=new Map()
  for (const g of groups) {
    const name=groupName(g.name)
    names.set(name, g.professor || names.get(name) || 0)
  }
  db.exec('DELETE FROM member_groups')
  const insert=db.prepare("INSERT INTO member_groups(kind,name,position,professor) VALUES ('people',?,?,?)")
  let position=0
  for (const [name,professor] of names) insert.run(name,position+=10,professor)
}
