import { createServer } from 'node:http'
import { openDatabase } from './database.js'
import { createHandler } from './app.js'

const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 4200)
const db = openDatabase(process.env.HCID_DATA_DIR || './data')
const server = createServer(createHandler(db))
server.listen(port, host, () => console.log(`HCI+D http://${host}:${server.address().port}`))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.close()))
}
