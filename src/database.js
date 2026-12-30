import { migrateMembers } from './members.js'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { defaultAddress } from './site.js'
import { defaults, legacyPortrait } from './content.js'

export function openDatabase(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(directory, 'hcid.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const schema=readFileSync(new URL('./schema.sql',import.meta.url),'utf8')
  transaction(() => {
    db.exec(schema)
    db.prepare("INSERT OR IGNORE INTO site_settings VALUES ('address', ?)").run(defaultAddress.join('\n'))
    const fresh=db.prepare('PRAGMA user_version').get().user_version === 0
    if (fresh) {
      const insert = db.prepare('INSERT INTO content(kind,fields,position,seed_id) VALUES (?,?,?,?)')
      for (const r of defaults) insert.run(r.kind, JSON.stringify(r.fields), r.position, r.seed_id)
      db.exec('PRAGMA user_version=1')
    }
    if (db.prepare('PRAGMA user_version').get().user_version === 1) {
      db.exec(`
        INSERT INTO member_groups(kind,name,position,professor)
        SELECT kind, json_extract(fields,'$.group') AS label, min(position),
               kind='people' AND json_extract(fields,'$.group')='Professors'
        FROM content WHERE kind IN ('people','profiles','alumni')
        GROUP BY kind,label ORDER BY min(position),min(id);
        INSERT INTO member_groups(kind,name,position)
        SELECT 'profiles','Masters',coalesce(max(position),0)+10 FROM member_groups
        WHERE kind='profiles'
        HAVING count(CASE WHEN lower(name) LIKE 'master%' THEN 1 END)=0;
        PRAGMA user_version=2;
      `)
    }
    if (db.prepare('PRAGMA user_version').get().user_version === 2) {
      migrateMembers(db)
      db.exec('PRAGMA user_version=3')
    }
    if (db.prepare('PRAGMA user_version').get().user_version === 3) {
      db.exec(`
        INSERT INTO member_assignments(member_id,group_id,graduate,position)
        SELECT c.id,g.id,coalesce(json_extract(c.fields,'$.graduate')='1',0),c.position
        FROM content c LEFT JOIN member_groups g
          ON c.kind=g.kind AND g.name=json_extract(c.fields,'$.group')
        WHERE c.kind='people';
        UPDATE content SET visible=CASE WHEN json_extract(fields,'$.graduate')='1'
            THEN visible AND coalesce(json_extract(fields,'$.showPeople')='1',0) AND ${fresh?0:1}
            ELSE visible END,
          fields=json_remove(fields,'$.group','$.graduate','$.showPeople','$.peopleOnly'),
          version=version+1 WHERE kind='people';
        PRAGMA user_version=4;
      `)
    }
  })
  // Rebuild users to expand the role CHECK without cascading deletes to sessions.
  if (db.prepare('PRAGMA user_version').get().user_version === 4) {
    db.exec('PRAGMA foreign_keys=OFF')
    try {
      transaction(()=>{
        if (db.prepare('PRAGMA user_version').get().user_version !== 4) return
        db.exec('CREATE TEMP TABLE saved_users AS SELECT * FROM users; DROP TABLE users;')
        db.exec(schema)
        db.exec(`
          INSERT INTO users(id,email,password_hash,role,enabled)
            SELECT id,email,password_hash,role,enabled FROM saved_users;
          DROP TABLE saved_users;
          PRAGMA user_version=5;
        `)
        if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Invalid account references')
      })
    } finally {
      db.exec('PRAGMA foreign_keys=ON')
    }
  }
  if (db.prepare('PRAGMA user_version').get().user_version === 5) {
    transaction(()=>{
      // Use the shared default for profiles that explicitly stored the old placeholder.
      db.prepare(`UPDATE content SET fields=json_remove(fields,'$.image'), version=version+1
        WHERE kind='people' AND json_extract(fields,'$.image') IN (?,?)`).run(legacyPortrait,'/'+legacyPortrait)
      db.exec('PRAGMA user_version=6')
    })
  }
  const setupFile = join(directory,'initial-admin-setup.txt')
  const needsSetup = () => !db.prepare('SELECT 1 FROM users LIMIT 1').get()
  if (needsSetup() && !existsSync(setupFile)) {
    writeFileSync(setupFile, randomBytes(24).toString('base64url')+'\n', {flag:'wx',mode:0o600})
  }
  const address = db.prepare("SELECT value FROM site_settings WHERE key = 'address'")
  const content = db.prepare(`
    SELECT kind,fields,seed_id,professor FROM content_placements
    WHERE visible=1 AND archived=0 ORDER BY group_position,group_id,position,id
  `)
  const publicImage = db.prepare(`
    SELECT mime,bytes FROM images WHERE id=? AND (
      EXISTS (SELECT 1 FROM content WHERE visible=1 AND archived=0
        AND json_extract(fields,'$.image')='media/'||images.id)
      OR EXISTS (SELECT 1 FROM site_settings WHERE key='layout'
        AND 'media/'||images.id IN (json_extract(value,'$.hero'),json_extract(value,'$.logo')))
    )
  `)
  return {
    publicImage: id => publicImage.get(id),
    db, transaction, needsSetup, setupFile,
    address: () => address.get().value.split('\n'),
    settings: () => JSON.parse(db.prepare("SELECT value FROM site_settings WHERE key='layout'").get()?.value || '{}'),
    published: () => content.all().map(r=>({...r,fields:JSON.parse(r.fields)})),
    close: () => db.close()
  }
}
